import { useEffect, useRef, useState } from 'react';

/* ------------------------------------------------------------------------ *
 * Real, in-browser proctoring sensors. Video and audio never leave the
 * device: only event metadata and small JPEG snapshots are produced.
 * ------------------------------------------------------------------------ */

export type DeviceState = 'idle' | 'requesting' | 'on' | 'blocked' | 'unavailable' | 'ended';

/** `attempt` re-requests the devices when it changes (e.g. the learner clicks "Turn camera on"). */
export function useMediaStream(want: { video: boolean; audio: boolean }, active: boolean, attempt = 0) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cam, setCam] = useState<DeviceState>('idle');
  const [mic, setMic] = useState<DeviceState>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let s: MediaStream | null = null;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCam('unavailable'); setMic('unavailable'); setError('This browser or page does not allow camera access.');
      return;
    }
    setStream(null);
    setCam(want.video ? 'requesting' : 'idle'); setMic(want.audio ? 'requesting' : 'idle');
    navigator.mediaDevices
      .getUserMedia({ video: want.video ? { width: 640, height: 480, facingMode: 'user' } : false, audio: want.audio ? { echoCancellation: true, noiseSuppression: false } : false })
      .then((ms) => {
        if (cancelled) { ms.getTracks().forEach((t) => t.stop()); return; }
        s = ms; setStream(ms);
        setError(null);
        ms.getVideoTracks().forEach((t) => { setCam('on'); t.addEventListener('ended', () => setCam('ended')); });
        ms.getAudioTracks().forEach((t) => { setMic('on'); t.addEventListener('ended', () => setMic('ended')); });
      })
      .catch((e: DOMException) => {
        if (cancelled) return;
        const blocked = e.name === 'NotAllowedError' || e.name === 'SecurityError';
        setCam(blocked ? 'blocked' : 'unavailable'); setMic(blocked ? 'blocked' : 'unavailable');
        setError(blocked ? 'Camera / microphone permission was denied or is not allowed on this page.' : 'No camera or microphone was found.');
      });
    return () => { cancelled = true; s?.getTracks().forEach((t) => t.stop()); };
  }, [active, want.video, want.audio, attempt]);

  return { stream, cam, mic, error };
}

/** Compressed snapshot (~10–25 KB JPEG at 320×240). */
export function snapshot(video: HTMLVideoElement | null, quality = 0.6): string | undefined {
  if (!video || video.readyState < 2) return undefined;
  const c = document.createElement('canvas');
  c.width = 320; c.height = 240;
  const ctx = c.getContext('2d');
  if (!ctx) return undefined;
  ctx.drawImage(video, 0, 0, 320, 240);
  return c.toDataURL('image/jpeg', quality);
}

export interface FaceReading { faces: number; yaw: number | null; ts: number }

/**
 * MediaPipe Face Detector (BlazeFace short range), loaded lazily. The hosted
 * portal serves the model and runtime itself (/mediapipe, copied at build
 * time); the single-file demo build loads them from the public CDNs.
 * Head direction is *estimated* from nose position between the eyes — good
 * enough to flag "looking away", not a gaze tracker.
 */
export function useFaceDetector(video: HTMLVideoElement | null, enabled: boolean) {
  const [status, setStatus] = useState<'off' | 'loading' | 'running' | 'unavailable'>('off');
  const [reading, setReading] = useState<FaceReading | null>(null);
  const raf = useRef<number>();

  useEffect(() => {
    if (!enabled || !video) return;
    let stop = false;
    let detector: { detectForVideo: (v: HTMLVideoElement, t: number) => { detections: { keypoints?: { x: number; y: number }[] }[] }; close: () => void } | null = null;
    setStatus('loading');
    (async () => {
      try {
        const vision = await import('@mediapipe/tasks-vision');
        const local = import.meta.env.MODE !== 'single';
        const fileset = await vision.FilesetResolver.forVisionTasks(local ? '/mediapipe/wasm' : 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm');
        const model = local ? '/mediapipe/blaze_face_short_range.tflite' : 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';
        const make = (delegate: 'GPU' | 'CPU') => vision.FaceDetector.createFromOptions(fileset, { baseOptions: { modelAssetPath: model, delegate }, runningMode: 'VIDEO', minDetectionConfidence: 0.55 });
        // GPU where the browser offers it; CPU otherwise (still fast enough at 2-3 checks a second)
        detector = (await make('GPU').catch(() => make('CPU'))) as unknown as typeof detector;
        if (stop) return;
        setStatus('running');
        let last = 0;
        const loop = (t: number) => {
          if (stop || !detector) return;
          if (t - last > 400 && video.readyState >= 2) {
            last = t;
            const res = detector.detectForVideo(video, t);
            const d = res.detections;
            let yaw: number | null = null;
            const kp = d[0]?.keypoints;
            if (kp && kp.length >= 3) {
              // keypoints: 0 right eye, 1 left eye, 2 nose tip
              const mid = (kp[0].x + kp[1].x) / 2;
              const span = Math.abs(kp[1].x - kp[0].x) || 0.001;
              yaw = (kp[2].x - mid) / span; // ~0 facing camera, |x|>0.45 turned away
            }
            setReading({ faces: d.length, yaw, ts: Date.now() });
          }
          raf.current = requestAnimationFrame(loop);
        };
        raf.current = requestAnimationFrame(loop);
      } catch (e) {
        console.warn('[face detection] not available:', e);
        if (!stop) setStatus('unavailable');
      }
    })();
    return () => { stop = true; if (raf.current) cancelAnimationFrame(raf.current); try { detector?.close(); } catch { /* */ } };
  }, [video, enabled]);

  return { status, reading };
}

/**
 * Speech-like sound detector using the Web Audio API. It measures energy in
 * the 300–3400 Hz voice band only. Nothing is recorded or transmitted.
 */
export function useVoiceDetector(stream: MediaStream | null, threshold: number, onSustained: (sec: number) => void, muted = false) {
  const [level, setLevel] = useState(0);
  const cb = useRef(onSustained);
  cb.current = onSustained;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  useEffect(() => {
    if (!stream || !stream.getAudioTracks().length) return;
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const src = ctx.createMediaStreamSource(stream);
    const an = ctx.createAnalyser();
    an.fftSize = 1024;
    src.connect(an);
    const buf = new Uint8Array(an.frequencyBinCount);
    const hz = ctx.sampleRate / an.fftSize;
    const lo = Math.floor(300 / hz), hi = Math.ceil(3400 / hz);
    let since = 0;
    const id = window.setInterval(() => {
      an.getByteFrequencyData(buf);
      let sum = 0;
      for (let i = lo; i < hi; i++) sum += buf[i];
      const lvl = Math.min(100, Math.round((sum / (hi - lo)) * 0.9));
      setLevel(lvl);
      if (!mutedRef.current && lvl > threshold) {
        since = since || Date.now();
      } else if (since) {
        const sec = (Date.now() - since) / 1000;
        if (sec >= 5) cb.current(Math.round(sec));
        since = 0;
      }
    }, 200);
    return () => { window.clearInterval(id); ctx.close(); };
  }, [stream, threshold]);

  return level;
}

/** Short alert chime, played with each proctor message (Web Audio, no files). */
export function chime() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(880, ctx.currentTime);
    o.frequency.setValueAtTime(1175, ctx.currentTime + 0.12);
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
    o.connect(g).connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + 0.42);
    window.setTimeout(() => ctx.close(), 600);
  } catch { /* audio not allowed */ }
}

export function browserSupport() {
  const ua = navigator.userAgent;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua) && !('ontouchstart' in window) === false);
  const chromium = /Chrome\/|Edg\//.test(ua);
  return {
    mobile,
    chromium,
    fullscreen: !!document.documentElement.requestFullscreen,
    media: !!navigator.mediaDevices?.getUserMedia,
    online: navigator.onLine,
  };
}

/** True inside an embedded preview (an iframe), where the camera and full screen are usually refused. */
export function isEmbedded() {
  try { return window.self !== window.top; } catch { return true; }
}
