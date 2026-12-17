import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BACKEND_MODE } from './backend';
import * as Remote from './remote';

/* ------------------------------------------------------------------------ *
 * LIVE VIDEO
 * The learner's camera, microphone and screen go straight from their browser
 * to the proctor's browser (WebRTC, encrypted). Nothing is recorded or sent
 * through the portal's servers: the database only carries the short
 * connection messages (live_signals), which row level security limits to the
 * learner and the proctors of that exam. In the demo the messages go between
 * browser tabs.
 * ------------------------------------------------------------------------ */

type Kind = 'request' | 'offer' | 'answer' | 'close';
interface Signal { attemptId: string; session: string; kind: Kind; body?: string | null }

/** STUN finds a direct route. Add a TURN server (VITE_TURN_URLS, VITE_TURN_USERNAME, VITE_TURN_CREDENTIAL) for networks that block direct connections. */
function iceServers(): RTCIceServer[] {
  const env = import.meta.env as Record<string, string | undefined>;
  const list: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  const turn = env.VITE_TURN_URLS?.split(',').map((s) => s.trim()).filter(Boolean);
  if (turn?.length) list.push({ urls: turn, username: env.VITE_TURN_USERNAME, credential: env.VITE_TURN_CREDENTIAL });
  return list;
}
export const liveSupported = () => typeof RTCPeerConnection !== 'undefined';

/* ---------------------------- message transport ---------------------------- */
const DEMO = BACKEND_MODE === 'demo';
const BC = 'techademy-live';
let bcOut: BroadcastChannel | null = null;
async function send(s: Signal) {
  if (DEMO) {
    if (typeof BroadcastChannel === 'undefined') return;
    bcOut ??= new BroadcastChannel(BC);
    bcOut.postMessage(s);
    return;
  }
  const err = await Remote.liveSend(s.attemptId, s.session, s.kind, s.body ?? undefined);
  if (err) console.warn('[live]', err);
}
function listen(attemptId: string, cb: (s: Signal) => void): () => void {
  if (DEMO) {
    if (typeof BroadcastChannel === 'undefined') return () => {};
    const ch = new BroadcastChannel(BC);
    ch.onmessage = (e) => { const s = e.data as Signal; if (s?.attemptId === attemptId) cb(s); };
    return () => ch.close();
  }
  return Remote.liveListen(attemptId, (r) => cb({ attemptId: r.attempt_id, session: r.session, kind: r.kind, body: r.body }));
}

/** Waits until the browser has found its network routes (at most 3 s), so one message carries everything. */
function gathered(pc: RTCPeerConnection) {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise<void>((done) => {
    const t = window.setTimeout(done, 3000);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { window.clearTimeout(t); done(); } });
  });
}
const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');

/* ------------------------------ screen sharing ------------------------------ */
let screen: MediaStream | null = null;
const screenSubs = new Set<() => void>();
const setScreen = (s: MediaStream | null) => { screen = s; screenSubs.forEach((f) => f()); };
export const screenShare = {
  supported: () => !!navigator.mediaDevices?.getDisplayMedia,
  get: () => (screen && screen.getVideoTracks().some((t) => t.readyState === 'live') ? screen : null),
  /** Asks the learner to share their entire screen. */
  async start(): Promise<string | null> {
    if (!navigator.mediaDevices?.getDisplayMedia) return 'This browser cannot share the screen. Use Chrome, Edge or Firefox on a laptop or desktop.';
    try {
      const ms = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'monitor', frameRate: { ideal: 8, max: 15 } }, audio: false,
        // Chrome: offer the whole screen first, and not this tab
        ...({ monitorTypeSurfaces: 'include', selfBrowserSurface: 'exclude', surfaceSwitching: 'exclude' } as object),
      } as DisplayMediaStreamOptions);
      const track = ms.getVideoTracks()[0];
      const surface = (track?.getSettings() as { displaySurface?: string }).displaySurface;
      if (surface && surface !== 'monitor') {
        ms.getTracks().forEach((t) => t.stop());
        return 'Please choose “Entire screen”, not a window or a tab.';
      }
      track?.addEventListener('ended', () => { if (screen === ms) setScreen(null); });
      screen?.getTracks().forEach((t) => t.stop());
      setScreen(ms);
      return null;
    } catch (e) {
      const n = (e as DOMException).name;
      return n === 'NotAllowedError' ? 'Screen sharing was cancelled or is not allowed on this page.' : 'Your screen could not be shared.';
    }
  },
  stop() { screen?.getTracks().forEach((t) => t.stop()); setScreen(null); },
  subscribe(f: () => void) { screenSubs.add(f); return () => { screenSubs.delete(f); }; },
};
export function useScreenShare() {
  return useSyncExternalStore(screenShare.subscribe, screenShare.get, () => null);
}

/* --------------------------- learner: send video --------------------------- */
interface Peer { pc: RTCPeerConnection; cam: RTCRtpSender; mic?: RTCRtpSender; scr?: RTCRtpSender; dc: RTCDataChannel; at: number }
/** what the learner is sending right now, told to the viewer over the connection */
const status = (c: MediaStream | null, s: MediaStream | null) => JSON.stringify({ camera: !!c?.getVideoTracks().some((t) => t.readyState === 'live'), screen: !!s?.getVideoTracks().some((t) => t.readyState === 'live') });
const MAX_VIEWERS = 6;

/** While the exam is open, answers each proctor who asks to watch with the learner's camera, microphone and screen. */
export function useLiveBroadcast(attemptId: string, camera: MediaStream | null, scr: MediaStream | null, on: boolean) {
  const media = useRef({ camera, scr });
  media.current = { camera, scr };
  const peers = useRef(new Map<string, Peer>());

  // keep every open connection on the current tracks (a camera restart or a new screen share needs no reconnect)
  useEffect(() => {
    for (const p of peers.current.values()) {
      void p.cam.replaceTrack(camera?.getVideoTracks()[0] ?? null).catch(() => {});
      if (p.mic) void p.mic.replaceTrack(camera?.getAudioTracks()[0] ?? null).catch(() => {});
      if (p.scr) void p.scr.replaceTrack(scr?.getVideoTracks()[0] ?? null).catch(() => {});
      if (p.dc.readyState === 'open') p.dc.send(status(camera, scr));
    }
  }, [camera, scr]);

  useEffect(() => {
    if (!on || !liveSupported()) return;
    const map = peers.current;
    const drop = (session: string, tell: boolean) => {
      const p = map.get(session);
      if (!p) return;
      map.delete(session); p.pc.close();
      if (tell) void send({ attemptId, session, kind: 'close' });
    };
    const offer = async (session: string, want: { quality?: 'low' | 'high'; screen?: boolean; audio?: boolean }) => {
      drop(session, false);
      if (map.size >= MAX_VIEWERS) { const oldest = [...map.entries()].sort((x, y) => x[1].at - y[1].at)[0]; if (oldest) drop(oldest[0], true); }
      const { camera: c, scr: s } = media.current;
      const pc = new RTCPeerConnection({ iceServers: iceServers() });
      const cam = pc.addTransceiver(c?.getVideoTracks()[0] ?? 'video', { direction: 'sendonly' }).sender;
      const mic = want.audio ? pc.addTransceiver(c?.getAudioTracks()[0] ?? 'audio', { direction: 'sendonly' }).sender : undefined;
      const sc = want.screen ? pc.addTransceiver(s?.getVideoTracks()[0] ?? 'video', { direction: 'sendonly' }).sender : undefined;
      const dc = pc.createDataChannel('status');
      dc.onopen = () => dc.send(status(media.current.camera, media.current.scr));
      const peer: Peer = { pc, cam, mic, scr: sc, dc, at: Date.now() };
      map.set(session, peer);
      pc.addEventListener('connectionstatechange', () => { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') { if (map.get(session) === peer) map.delete(session); } });
      // a viewer who never answers (closed the page) is dropped
      window.setTimeout(() => { if (map.get(session) === peer && pc.connectionState !== 'connected') drop(session, false); }, 25_000);
      await pc.setLocalDescription(await pc.createOffer());
      // a small picture for the live grid, a sharper one for the proctor's full view
      const low = want.quality === 'low';
      const limit = async (sender: RTCRtpSender | undefined, maxBitrate: number, scale: number, fps: number) => {
        if (!sender) return;
        const p = sender.getParameters();
        if (!p.encodings?.length) p.encodings = [{}];
        p.encodings[0] = { ...p.encodings[0], maxBitrate, scaleResolutionDownBy: scale, maxFramerate: fps };
        await sender.setParameters(p).catch(() => {});
      };
      await limit(cam, low ? 120_000 : 700_000, low ? 2 : 1, low ? 10 : 24);
      await limit(sc, low ? 250_000 : 1_500_000, low ? 2 : 1, low ? 4 : 10);
      await gathered(pc);
      if (map.get(session) !== peer) return;
      const mids = Object.fromEntries(pc.getTransceivers().map((t) => [t.mid, t.sender === cam ? 'camera' : t.sender === mic ? 'mic' : 'screen']));
      await send({ attemptId, session, kind: 'offer', body: JSON.stringify({ sdp: pc.localDescription?.sdp, mids }) });
    };
    const stop = listen(attemptId, (sig) => {
      if (sig.kind === 'request') {
        let want = {};
        try { want = JSON.parse(sig.body ?? '{}'); } catch { /* defaults */ }
        void offer(sig.session, want).catch((e) => console.warn('[live] offer', e));
      } else if (sig.kind === 'answer') {
        const p = map.get(sig.session);
        if (p && p.pc.signalingState === 'have-local-offer') {
          try { void p.pc.setRemoteDescription({ type: 'answer', sdp: JSON.parse(sig.body ?? '{}').sdp }).catch(() => drop(sig.session, false)); } catch { drop(sig.session, false); }
        }
      } else if (sig.kind === 'close') {
        drop(sig.session, false);
      }
    });
    return () => { stop(); for (const s of [...map.keys()]) drop(s, true); };
  }, [attemptId, on]);
}

/* --------------------------- proctor: watch video --------------------------- */
export type LiveState = 'off' | 'connecting' | 'live' | 'failed';
export interface LiveView { state: LiveState; camera: MediaStream | null; screen: MediaStream | null; screenOn: boolean; cameraOn: boolean }
const OFF: LiveView = { state: 'off', camera: null, screen: null, screenOn: false, cameraOn: false };

/** Connects to one learner and keeps trying while `on`. `quality: 'low'` for the grid, `'high'` for the full view. */
export function useLiveView(attemptId: string | null, on: boolean, opts: { quality: 'low' | 'high'; screen: boolean; audio: boolean }): LiveView {
  const [view, setView] = useState<LiveView>(OFF);
  const { quality, screen: wantScreen, audio } = opts;
  useEffect(() => {
    if (!attemptId || !on || !liveSupported()) { setView(OFF); return; }
    let alive = true, pc: RTCPeerConnection | null = null, session = '', retry: number | undefined, watchdog: number | undefined;
    let stopListen: () => void = () => {};
    const close = (tell: boolean) => {
      window.clearTimeout(watchdog);
      if (pc) { pc.close(); pc = null; }
      if (tell && session) void send({ attemptId, session, kind: 'close' });
    };
    const again = (ms: number) => { window.clearTimeout(retry); retry = window.setTimeout(() => { if (alive) start(); }, ms); };
    const start = () => {
      close(true);
      session = newId();
      const mine = session;
      setView((v) => ({ ...v, state: v.state === 'live' ? 'connecting' : v.state === 'failed' ? 'failed' : 'connecting' }));
      // the learner may be offline or not on the exam page yet: try again after a while
      watchdog = window.setTimeout(() => { if (alive && session === mine && pc?.connectionState !== 'connected') { setView((v) => ({ ...v, state: 'failed' })); again(6000); } }, 15_000);
      void send({ attemptId, session: mine, kind: 'request', body: JSON.stringify({ quality, screen: wantScreen, audio }) });
    };
    const onOffer = async (body: string) => {
      const { sdp, mids } = JSON.parse(body) as { sdp: string; mids: Record<string, string> };
      const p = new RTCPeerConnection({ iceServers: iceServers() });
      pc = p;
      const streams: { camera: MediaStream | null; screen: MediaStream | null } = { camera: null, screen: null };
      const mic: MediaStreamTrack[] = [];
      let told: { camera?: boolean; screen?: boolean } = {};
      const publish = () => {
        if (!alive || pc !== p) return;
        const cam = streams.camera?.getVideoTracks()[0], scr = streams.screen?.getVideoTracks()[0];
        setView((v) => ({ ...v, camera: streams.camera, screen: streams.screen, cameraOn: !!cam && !cam.muted && told.camera !== false, screenOn: !!scr && !scr.muted && told.screen !== false }));
      };
      p.addEventListener('datachannel', (e) => { e.channel.onmessage = (m) => { try { told = JSON.parse(m.data); } catch { /* ignore */ } publish(); }; });
      p.addEventListener('track', (e) => {
        const role = mids[e.transceiver.mid ?? ''] ?? 'camera';
        if (role === 'mic') { mic.push(e.track); streams.camera?.addTrack(e.track); }
        else if (role === 'screen') streams.screen = new MediaStream([e.track]);
        else { streams.camera = new MediaStream([e.track, ...mic]); }
        e.track.addEventListener('mute', publish); e.track.addEventListener('unmute', publish);
        publish();
      });
      p.addEventListener('connectionstatechange', () => {
        if (pc !== p || !alive) return;
        if (p.connectionState === 'connected') { window.clearTimeout(watchdog); setView((v) => ({ ...v, state: 'live' })); publish(); }
        else if (p.connectionState === 'failed') { setView((v) => ({ ...v, state: 'failed' })); again(4000); }
        else if (p.connectionState === 'disconnected') { window.clearTimeout(watchdog); watchdog = window.setTimeout(() => { if (pc === p && p.connectionState !== 'connected') { setView((v) => ({ ...v, state: 'connecting' })); again(0); } }, 5000); }
      });
      await p.setRemoteDescription({ type: 'offer', sdp });
      await p.setLocalDescription(await p.createAnswer());
      await gathered(p);
      if (pc !== p) return;
      await send({ attemptId, session, kind: 'answer', body: JSON.stringify({ sdp: p.localDescription?.sdp }) });
    };
    stopListen = listen(attemptId, (sig) => {
      if (sig.session !== session) return;
      if (sig.kind === 'offer' && sig.body && !pc) void onOffer(sig.body).catch(() => { setView((v) => ({ ...v, state: 'failed' })); again(5000); });
      else if (sig.kind === 'close') { close(false); setView((v) => ({ ...v, state: 'connecting' })); again(3000); }
    });
    // the learner's page reconnects to a new request at once
    start();
    return () => { alive = false; window.clearTimeout(retry); stopListen(); close(true); setView(OFF); };
  }, [attemptId, on, quality, wantScreen, audio]);
  return view;
}
