import { Maximize, MonitorUp, MonitorX, RefreshCw, Repeat, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { BACKEND_MODE } from '../lib/backend';
import { liveSupported, useLiveView, type LiveView } from '../lib/liveVideo';
import type { Attempt } from '../lib/types';
import { CandidateFeed } from './proctor';
import { cx } from './ui';

/** Live video is possible for an open attempt of a real learner (in the demo: the learner signed in another tab). */
export const canWatch = (a: Attempt) => liveSupported() && (a.status === 'in_progress' || a.status === 'disconnected') && (BACKEND_MODE !== 'demo' || a.live);

function Video({ stream, muted = true, className, mirror }: { stream: MediaStream | null; muted?: boolean; className?: string; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (v.srcObject !== stream) v.srcObject = stream;
    if (stream) v.play().catch(() => {});
  }, [stream]);
  useEffect(() => { if (ref.current) ref.current.muted = muted; }, [muted]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={cx(className, mirror && 'scale-x-[-1]')} />;
}

function Badge({ view }: { view: LiveView }) {
  if (view.state === 'live') return <span className="flex items-center gap-1.5 rounded-md bg-red-600 px-2 py-1 text-[11.5px] font-semibold text-white" data-testid="live-badge"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />LIVE</span>;
  if (view.state === 'failed') return <span className="flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-[11.5px] font-medium text-amber-200 backdrop-blur"><RefreshCw size={11} />Live video not reachable · retrying · showing snapshots</span>;
  return <span className="flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-[11.5px] font-medium text-white backdrop-blur"><RefreshCw size={11} className="animate-spin" />Connecting to live video…</span>;
}

/** The proctor's full live view of one learner: the shared screen, the camera, and the microphone (muted until turned on). */
export function LiveWatch({ a, fallbackLabel }: { a: Attempt; fallbackLabel: string }) {
  const on = canWatch(a);
  const view = useLiveView(a.id, on, { quality: 'high', screen: true, audio: true });
  const [muted, setMuted] = useState(true);
  const [camBig, setCamBig] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const live = on && view.state === 'live';
  const hasScreen = live && !!view.screen && view.screenOn;
  const hasCam = live && !!view.camera && view.cameraOn;
  const big = camBig || !hasScreen ? 'camera' : 'screen';

  return (
    <div ref={box} className="relative aspect-video bg-navy-950" data-testid="live-watch">
      {/* main picture */}
      {!live || (big === 'camera' && !hasCam)
        ? <CandidateFeed a={a} className="h-full w-full" />
        : big === 'screen'
          ? <Video stream={view.screen} className="h-full w-full bg-black object-contain" />
          : <Video stream={view.camera} muted={muted} className="h-full w-full object-cover" mirror />}
      {/* the other picture, small */}
      {live && hasScreen && (
        <button onClick={() => setCamBig((x) => !x)} title="Swap camera and screen" className="absolute bottom-3 right-3 aspect-video w-[28%] overflow-hidden rounded-lg bg-black shadow-lift ring-2 ring-white/80">
          {big === 'screen'
            ? (hasCam ? <Video stream={view.camera} muted className="h-full w-full object-cover" mirror /> : <CandidateFeed a={a} className="h-full w-full" />)
            : <Video stream={view.screen} className="h-full w-full object-contain" />}
          <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 text-[10.5px] font-medium text-white">{big === 'screen' ? 'Camera' : 'Screen'}</span>
        </button>
      )}
      {/* camera audio is part of the camera stream; when the screen is big the camera tile is muted, so play the sound here */}
      {live && big === 'screen' && !muted && <Video stream={view.camera} muted={false} className="hidden" />}

      <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
        {on ? <Badge view={view} /> : <span className="flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-[11.5px] font-medium text-white backdrop-blur">{fallbackLabel}</span>}
        {live && !hasScreen && <span className="flex items-center gap-1.5 rounded-md bg-red-600/90 px-2 py-1 text-[11.5px] font-semibold text-white" data-testid="screen-missing"><MonitorX size={12} />Screen not shared</span>}
        {live && hasScreen && <span className="flex items-center gap-1.5 rounded-md bg-black/60 px-2 py-1 text-[11.5px] font-medium text-white backdrop-blur" data-testid="screen-live"><MonitorUp size={12} />{big === 'screen' ? 'Learner’s screen' : 'Camera'}</span>}
      </div>
      {live && (
        <div className="absolute right-3 top-3 flex gap-1.5">
          {hasScreen && <button onClick={() => setCamBig((x) => !x)} className="grid h-8 w-8 place-items-center rounded-md bg-black/60 text-white backdrop-blur hover:bg-black/80" title="Swap camera and screen" aria-label="Swap camera and screen"><Repeat size={15} /></button>}
          <button onClick={() => setMuted((m) => !m)} className="flex h-8 items-center gap-1.5 rounded-md bg-black/60 px-2 text-[12px] font-medium text-white backdrop-blur hover:bg-black/80" aria-label={muted ? 'Listen' : 'Mute'} id="live-audio">{muted ? <VolumeX size={15} /> : <Volume2 size={15} />}{muted ? 'Listen' : 'Mute'}</button>
          <button onClick={() => (document.fullscreenElement ? document.exitFullscreen() : box.current?.requestFullscreen())?.catch?.(() => {})} className="grid h-8 w-8 place-items-center rounded-md bg-black/60 text-white backdrop-blur hover:bg-black/80" title="Full screen" aria-label="Full screen"><Maximize size={15} /></button>
        </div>
      )}
    </div>
  );
}

/** A grid tile: the learner's camera live (small picture) while the tile is on screen, otherwise the latest snapshot. */
export function LiveTile({ a, enabled, className }: { a: Attempt; enabled: boolean; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '100px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const on = enabled && visible && canWatch(a);
  const view = useLiveView(a.id, on, { quality: 'low', screen: false, audio: false });
  const live = on && view.state === 'live' && !!view.camera && view.cameraOn;
  return (
    <div ref={ref} className="relative h-full w-full" data-live={live ? 'on' : 'off'}>
      {live ? <Video stream={view.camera} className={cx('object-cover', className)} mirror /> : <CandidateFeed a={a} className={className} />}
      {live && <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[10.5px] font-semibold text-white"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />Live video</span>}
    </div>
  );
}
