import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertTriangle, BellRing, Bookmark, BookmarkCheck, Camera, CameraOff, CheckCircle2, ChevronLeft, ChevronRight, CircleDot, Clock, FlaskConical,
  Maximize, Megaphone, MessageSquare, Mic, MicOff, Minimize, MonitorUp, PauseCircle, PlayCircle, ScanFace, Send, Wifi, WifiOff,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { actions, examOf, getState, remainingSec, warningCountOf, useStore, userOf, toast } from '../../lib/store';
import { isAnswered, TYPE_LABEL } from '../../../shared/grading';
import CodingPane from './CodingPane';
import { answerLearnerMessage } from '../../lib/aiProctor';
import { AUTO_REPLY_MS } from '../../lib/replies';
import { chime, isEmbedded, snapshot, useFaceDetector, useMediaStream, useVoiceDetector } from '../../lib/proctoring';
import { BACKEND_MODE } from '../../lib/backend';
import { screenShare, useLiveBroadcast, useScreenShare } from '../../lib/liveVideo';
import { EVENT_META, isWarningType } from '../../lib/risk';
import type { EventType, Question } from '../../lib/types';
import { Button, Modal, Pill, cx, fmtShort, hms } from '../../components/ui';
import { SimFeed } from '../../components/SimFeed';
import { TechademyMark } from '../../components/Brand';

const POLITE: Partial<Record<EventType, string>> = {
  no_face: 'We can’t see your face. Please sit in front of the camera.',
  multiple_faces: 'More than one person appears to be in view. Please make sure you are alone.',
  looking_away: 'Please keep your eyes on the exam screen.',
  tab_switch: 'Leaving the exam window is logged. Please stay on this page.',
  fullscreen_exit: 'Please return to full screen to continue.',
  copy_paste: 'Copy, paste and right-click are disabled during the exam.',
  voice: 'Talking was detected. Please work silently.',
  camera_off: 'Your camera stopped. Please re-enable it.',
  screen_share_off: 'You stopped sharing your screen. Please share your entire screen again.',
  network_lost: 'Connection lost. Your answers are kept and will sync when you reconnect.',
};

export default function Exam({ attemptId }: { attemptId: string }) {
  const s = useStore();
  const a = s.attempts[attemptId];
  const exam = examOf(a, s);
  const user = userOf(a, s);
  const qmap = useMemo(() => Object.fromEntries(s.questions.map((q) => [q.id, q])), [s.questions]);
  const order = a.questionOrder;
  const idx = Math.min(a.currentIndex, order.length - 1);
  const q: Question = qmap[order[idx]];
  const remaining = remainingSec(a, exam, s.now);
  const [tick, setTick] = useState(Date.now());
  const liveRemaining = remainingSec(a, exam, tick);

  const [confirm, setConfirm] = useState(false);
  const [fs, setFs] = useState(!!document.fullscreenElement);
  const beenFs = useRef(!!document.fullscreenElement); // was the exam ever in full screen
  if (fs) beenFs.current = true;
  const [online, setOnline] = useState(navigator.onLine);
  const [warning, setWarning] = useState<{ text: string; type: EventType; title?: string; strong?: boolean } | null>(null);
  // a strict warning: red, in the middle of the screen, until the learner presses "I understand"
  const [strict, setStrict] = useState<StrictWarning | null>(null);
  const [confirmAck, setConfirmAck] = useState(false);
  const tabLimit = exam.rules.tabSwitchLimit;
  const tabCount = warningCountOf(attemptId, s);
  const [savedAt, setSavedAt] = useState<number>(Date.now());
  const [chatOpen, setChatOpen] = useState(true);
  const [simFace, setSimFace] = useState<'normal' | 'two' | 'empty' | 'away' | 'talking'>('normal');

  /* -------------------------- sensors -------------------------- */
  const [camRetry, setCamRetry] = useState(0);
  const embedded = useMemo(isEmbedded, []);
  const media = useMediaStream({ video: exam.rules.webcam, audio: exam.rules.microphone }, true, camRetry);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (videoRef.current && media.stream) { videoRef.current.srcObject = media.stream; videoRef.current.play().catch(() => {}); setVideoEl(videoRef.current); }
  }, [media.stream]);
  // Simulated camera only inside the embedded demo preview; on the real portal the exam locks until the camera is on.
  // Derived in the same render (not set by an effect) so a blocked camera is never first reported as 'camera off'.
  const simCam = BACKEND_MODE === 'demo' && embedded && (media.cam === 'blocked' || media.cam === 'unavailable');
  // with the simulated camera, the face status follows the demo detector buttons
  useEffect(() => {
    if (!simCam) return;
    actions.setDevice(attemptId, { face: simFace === 'two' ? 'multiple' : simFace === 'empty' ? 'none' : simFace === 'away' ? 'away' : 'ok' });
  }, [simCam, simFace, attemptId]);
  const face = useFaceDetector(videoEl, !!media.stream);

  const active = a.status === 'in_progress' && !a.pausedAt;
  const activeRef = useRef(active);
  activeRef.current = active;

  // live view: the proctor watches the camera, microphone and the shared screen while the exam is open
  const shared = useScreenShare();
  const needScreen = exam.rules.screenShare !== false;
  const demoEmbed = BACKEND_MODE === 'demo' && embedded; // the demo preview cannot share the screen
  useLiveBroadcast(attemptId, media.stream, shared, a.status === 'in_progress');
  const [screenErr, setScreenErr] = useState<string | null>(null);
  const shareAgain = async () => { setScreenErr(await screenShare.start()); };

  const lastWarn = useRef<Record<string, number>>({});
  const nextRef = useRef<() => void>(() => {});
  const log = useCallback((type: EventType, dur = 0, simulated = false) => {
    if (!activeRef.current) return;
    const shot = snapshot(videoRef.current);
    const done = actions.logEvent(attemptId, type, dur, simulated, shot);
    const now = Date.now();
    if (isWarningType(type)) {
      // Every rule break is a warning, counted together; the learner sees how many are left before the exam closes.
      const limit = examOf(getState().attempts[attemptId]).rules.tabSwitchLimit;
      const mine = getState().events.filter((e) => e.attemptId === attemptId);
      const counted = !!mine[mine.length - 1]?.warning;
      if (counted) { setWarning(null); setStrict(strictWarning(type, warningCountOf(attemptId), limit)); chime(); }
      void done.then((r) => { if (r.warning) setStrict(strictWarning(type, r.warnings, r.limit)); });
      return;
    }
    if (!lastWarn.current[type] || now - lastWarn.current[type] > 8000) {
      lastWarn.current[type] = now;
      setWarning({ text: POLITE[type] ?? EVENT_META[type].label, type });
      chime();
    }
  }, [attemptId]);

  // Stopping the screen share is logged, and the exam locks until it is shared again
  const hadScreen = useRef(!!shared);
  useEffect(() => {
    if (shared) { hadScreen.current = true; return; }
    if (hadScreen.current && needScreen) { hadScreen.current = false; log('screen_share_off'); }
  }, [shared, needScreen, log]);

  // Face episodes → events (sustained thresholds avoid flicker false positives)
  const episode = useRef<{ kind: 'none' | 'multi' | 'away' | null; since: number; logged: boolean }>({ kind: null, since: 0, logged: false });
  useEffect(() => {
    const r = face.reading;
    if (!r) return;
    const kind = r.faces === 0 ? 'none' : r.faces > 1 ? 'multi' : r.yaw !== null && Math.abs(r.yaw) > 0.45 ? 'away' : null;
    actions.setDevice(attemptId, { face: kind === 'none' ? 'none' : kind === 'multi' ? 'multiple' : kind === 'away' ? 'away' : 'ok' });
    const ep = episode.current;
    if (kind !== ep.kind) {
      if (ep.kind && ep.logged === false) {
        const dur = (Date.now() - ep.since) / 1000;
        const need = ep.kind === 'none' ? 3 : ep.kind === 'multi' ? 1.5 : exam.rules.lookAwaySeconds;
        if (dur >= need) log(ep.kind === 'none' ? 'no_face' : ep.kind === 'multi' ? 'multiple_faces' : 'looking_away', Math.round(dur));
      }
      episode.current = { kind, since: Date.now(), logged: false };
    } else if (kind && !ep.logged) {
      const dur = (Date.now() - ep.since) / 1000;
      const need = kind === 'none' ? 3 : kind === 'multi' ? 1.5 : exam.rules.lookAwaySeconds;
      if (dur >= need) { ep.logged = true; log(kind === 'none' ? 'no_face' : kind === 'multi' ? 'multiple_faces' : 'looking_away', Math.round(dur)); }
    }
  }, [face.reading, attemptId, exam.rules.lookAwaySeconds, log]);

  // Camera / mic tracks ending
  useEffect(() => {
    if (exam.rules.webcam && !simCam && (media.cam === 'ended' || media.cam === 'blocked' || media.cam === 'unavailable')) log('camera_off');
    if (exam.rules.microphone && !simCam && (media.mic === 'ended' || media.mic === 'blocked')) log('mic_off');
  }, [media.cam, media.mic, simCam, exam.rules.webcam, exam.rules.microphone, log]);
  useEffect(() => {
    actions.setDevice(attemptId, { camera: media.cam === 'on' || simCam ? 'on' : media.cam === 'blocked' ? 'blocked' : 'off', mic: !exam.rules.microphone ? 'off' : media.mic === 'on' || simCam ? 'on' : media.mic === 'blocked' ? 'blocked' : 'off' });
  }, [media.cam, media.mic, simCam, attemptId, exam.rules.microphone]);

  // Voice (level only, nothing recorded). Muted briefly while our own chime plays.
  const micLevel = useVoiceDetector(media.stream, exam.rules.noiseThreshold, (sec) => log('voice', sec), !!warning);

  // Browser events
  useEffect(() => {
    let blurTimer: number | undefined;
    const vis = () => { if (document.visibilityState === 'hidden') { window.clearTimeout(blurTimer); log('tab_switch'); } };
    const blur = () => { blurTimer = window.setTimeout(() => { if (document.visibilityState === 'visible' && !document.hasFocus()) log('tab_switch'); }, 600); };
    const kb = (navigator as unknown as { keyboard?: { lock?: (k: string[]) => Promise<void>; unlock?: () => void } }).keyboard;
    const lockEsc = () => { if (document.fullscreenElement) kb?.lock?.(['Escape']).catch(() => {}); };
    lockEsc();
    const fsc = () => { const on = !!document.fullscreenElement; setFs(on); if (on) { lockEsc(); setWarning((w) => (w?.type === 'fullscreen_exit' ? null : w)); } if (!on && exam.rules.fullscreen) log('fullscreen_exit'); };
    const off = () => { setOnline(false); actions.setConnection(attemptId, false); log('network_lost'); };
    const on = () => { setOnline(true); actions.setConnection(attemptId, true); toast({ tone: 'success', title: 'Back online', body: 'Your answers are synced.' }); };
    const block = (e: Event) => { e.preventDefault(); log('copy_paste'); };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('blur', blur);
    document.addEventListener('fullscreenchange', fsc);
    window.addEventListener('offline', off);
    window.addEventListener('online', on);
    ['copy', 'cut', 'paste', 'contextmenu'].forEach((t) => document.addEventListener(t, block));
    // Exam keyboard lockdown: the mouse answers questions. Only Enter works, except inside the
    // "Ask the proctor" box, where typing is allowed. Shortcuts for clipboard, print, save,
    // view-source and developer tools stay blocked everywhere and are logged.
    let keyNoticeAt = 0;
    const keys = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      const t = e.target as HTMLElement | null;
      const typing = !!t?.closest?.('[data-allow-typing]'); // an answer box or the code editor
      const clip = mod && (['c', 'v', 'x'].includes(k) || (k === 'a' && !typing));
      const other = (mod && ['p', 's', 'u', 'f', 'r'].includes(k)) || k === 'f12' || k === 'f5' || (mod && e.shiftKey && ['i', 'j', 'c'].includes(k)) || k === 'printscreen';
      if (clip || other) { e.preventDefault(); e.stopPropagation(); log('copy_paste'); return; }
      if (t?.closest?.('[data-chat-compose]') || typing) return; // typing a message to the proctor, an answer or code
      if (k === 'enter') {
        if (t?.closest?.('button, [role=dialog]')) return; // Enter presses the focused button
        e.preventDefault();
        if (activeRef.current) nextRef.current();
        return;
      }
      e.preventDefault(); e.stopPropagation();
      if (Date.now() - keyNoticeAt > 4000 && !['shift', 'control', 'alt', 'meta'].includes(k)) {
        keyNoticeAt = Date.now();
        toast({ tone: 'info', title: 'Keyboard is disabled here', body: 'Use the mouse to choose answers. Enter moves to the next question. You can type in answer boxes, the code editor and “Ask the proctor”.' });
      }
    };
    const leave = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('keydown', keys, true);
    window.addEventListener('beforeunload', leave);
    return () => {
      window.removeEventListener('keydown', keys, true); window.removeEventListener('beforeunload', leave); kb?.unlock?.();
      document.removeEventListener('visibilitychange', vis); window.removeEventListener('blur', blur); document.removeEventListener('fullscreenchange', fsc);
      window.removeEventListener('offline', off); window.removeEventListener('online', on); ['copy', 'cut', 'paste', 'contextmenu'].forEach((t) => document.removeEventListener(t, block));
    };
  }, [attemptId, exam.rules.fullscreen, log]);

  // Snapshots: near-live tile for the proctor grid (every 20 s) — real camera only
  useEffect(() => {
    if (!media.stream) return;
    const take = () => { const sh = snapshot(videoRef.current, 0.5); if (sh) actions.setLiveSnap(attemptId, sh); };
    const first = window.setTimeout(take, 3000); // the proctor's tile shows the learner within seconds of starting
    const id = window.setInterval(take, 20000);
    return () => { window.clearTimeout(first); window.clearInterval(id); };
  }, [media.stream, attemptId]);

  // "Still here" every 15 s, so the proctor sees at once when a learner drops off
  useEffect(() => {
    actions.heartbeat(attemptId);
    const id = window.setInterval(() => { if (navigator.onLine) actions.heartbeat(attemptId); }, 15000);
    return () => window.clearInterval(id);
  }, [attemptId]);

  // Timer + auto-submit + 30 s autosave heartbeat
  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (a.status === 'in_progress' && liveRemaining <= 0) { actions.submitAttempt(attemptId, 'timeout'); }
  }, [liveRemaining, a.status, attemptId]);
  useEffect(() => {
    const id = window.setInterval(() => { if (activeRef.current) setSavedAt(Date.now()); }, 30000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (a.status === 'submitted' || a.status === 'terminated') {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      hadScreen.current = false; screenShare.stop(); // the exam is over: stop sharing the screen
      actions.navigate({ name: 'learner-done', attemptId });
    }
  }, [a.status, attemptId]);

  /* ---------------------- proctor messages ---------------------- */
  const msgs = s.messages.filter((m) => m.examId === exam.id && (m.attemptId === attemptId || !m.attemptId) && m.at >= (a.startedAt ?? 0) - 3600_000);
  const pendingAck = msgs.find((m) => m.from === 'proctor' && m.needsAck && !m.acked && m.attemptId === attemptId);
  const unread = msgs.filter((m) => !m.readByLearner && m.from !== 'learner').length;
  const seen = useRef(new Set<string>(msgs.map((m) => m.id)));
  useEffect(() => {
    for (const m of msgs) {
      if (seen.current.has(m.id)) continue;
      seen.current.add(m.id);
      if (m.from === 'proctor') {
        chime();
        if (!m.needsAck) toast({ tone: m.kind === 'warning' ? 'warning' : 'info', title: m.kind === 'announcement' ? 'Announcement from proctor' : 'Message from proctor', body: m.text });
      }
    }
  }, [msgs]);

  /* ------------------------- answers --------------------------- */
  const sel = a.answers[q.id] ?? [];
  const single = q.type === 'single' || q.type === 'truefalse';
  const choice = single || q.type === 'multi';
  const choose = (opt: string) => {
    if (!active) return;
    let next: string[];
    if (single) next = [opt];
    else next = sel.includes(opt) ? sel.filter((x) => x !== opt) : [...sel, opt].slice(-(q.selectCount ?? 2));
    actions.saveAnswer(attemptId, q.id, next.sort());
    setSavedAt(Date.now());
  };
  const go = (i: number) => actions.setIndex(attemptId, Math.max(0, Math.min(order.length - 1, i)));
  const done = (id: string) => isAnswered(qmap[id]?.type ?? 'single', a.answers[id]);

  /* -------- sections: the MCQs first, then the coding questions -------- */
  const isCode = (id: string) => qmap[id]?.type === 'coding';
  const mcqIdx = order.map((_, i) => i).filter((i) => !isCode(order[i]));
  const codeIdx = order.map((_, i) => i).filter((i) => isCode(order[i]));
  const sectioned = mcqIdx.length > 0 && codeIdx.length > 0;
  const inCoding = isCode(order[idx]);
  const secList = sectioned ? (inCoding ? codeIdx : mcqIdx) : order.map((_, i) => i);
  const pos = Math.max(0, secList.indexOf(idx));
  const nextIdx = secList[pos + 1] as number | undefined;
  const prevIdx = secList[pos - 1] as number | undefined;
  // remember where the learner was in each section, so switching back returns to the same question
  const lastIn = useRef<{ mcq?: number; code?: number }>({});
  useEffect(() => { lastIn.current[inCoding ? 'code' : 'mcq'] = idx; }, [idx, inCoding]);
  const openSection = (coding: boolean) => {
    if (coding === inCoding) return;
    const list = coding ? codeIdx : mcqIdx;
    const back = lastIn.current[coding ? 'code' : 'mcq'];
    go(back != null && list.includes(back) ? back : list.find((i) => !done(order[i])) ?? list[0]);
  };
  const mcqDone = mcqIdx.filter((i) => done(order[i])).length;
  const codeDone = codeIdx.filter((i) => done(order[i])).length;
  const toCoding = sectioned && !inCoding && nextIdx === undefined;
  nextRef.current = () => (nextIdx !== undefined ? go(nextIdx) : toCoding ? openSection(true) : setConfirm(true));
  const saveText = (v: string[]) => { actions.saveAnswer(attemptId, q.id, v); setSavedAt(Date.now()); };
  const answeredCount = order.filter(done).length;
  const markedCount = a.marked.length;

  const toggleFs = async () => {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await document.documentElement.requestFullscreen(); }
    catch { toast({ tone: 'warning', title: 'Full screen is not allowed here', body: 'Open the portal on its own URL to use full screen.' }); }
  };

  const camLocked = exam.rules.webcam && !simCam && media.cam !== 'on';
  // full screen is enforced wherever the browser allows it (also inside the embedded preview)
  const fsAllowed = !!document.fullscreenEnabled && !!document.documentElement.requestFullscreen;
  const screenLocked = needScreen && !shared && !demoEmbed && !camLocked;
  const fsLocked = exam.rules.fullscreen && !fs && fsAllowed && !camLocked && !screenLocked;
  const timerTone = liveRemaining <= 300 ? 'bg-red-600 text-white' : liveRemaining <= 600 ? 'bg-amber-400 text-navy-950' : 'bg-white/10 text-white';
  const camState = simCam ? 'sim' : media.cam;
  const scene = simCam ? simFace : 'normal';
  const faceLabel = a.face === 'ok' ? 'Face detected' : a.face === 'none' ? 'No face detected' : a.face === 'multiple' ? 'Multiple faces' : a.face === 'away' ? 'Looking away' : 'Starting…';

  return (
    <div className="flex h-screen min-h-[600px] flex-col bg-[#eef1f5]">
      {/* ===== header ===== */}
      <header className="z-20 bg-navy-900 text-white">
        <div className="flex h-14 items-center gap-3 px-3 sm:px-5">
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#0b0d1c] ring-1 ring-white/10"><TechademyMark size={24} /></div>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-[14px] font-semibold">{exam.title}</p>
            <p className="truncate text-[11.5px] text-slate-400">{user.name} · ID {user.candidateId} · Attempt {a.attemptNo}</p>
          </div>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <StatusChip ok={camState === 'on' || camState === 'sim'} icon={camState === 'on' || camState === 'sim' ? <Camera size={14} /> : <CameraOff size={14} />} label={camState === 'sim' ? 'Camera (sim)' : camState === 'on' ? 'Camera' : 'Camera off'} />
            {exam.rules.microphone && <StatusChip ok={media.mic === 'on' || simCam} icon={media.mic === 'on' || simCam ? <Mic size={14} /> : <MicOff size={14} />} label="Mic" />}
            {needScreen && !demoEmbed && <StatusChip ok={!!shared} icon={<MonitorUp size={14} />} label={shared ? 'Screen shared' : 'Screen not shared'} />}
            <StatusChip ok={online} icon={online ? <Wifi size={14} /> : <WifiOff size={14} />} label={online ? 'Online' : 'Offline'} />
            {tabLimit > 0 && <span data-testid="warning-count" title="Every rule break (other faces, leaving the window, talking…) is a warning. At the limit the exam closes automatically." className={cx('hidden h-8 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium md:flex', tabCount === 0 ? 'bg-white/10 text-slate-300' : tabCount >= tabLimit - 1 ? 'bg-red-500/25 text-red-200' : 'bg-amber-400/20 text-amber-200')}>Warnings {tabCount}/{tabLimit}</span>}
            <button onClick={toggleFs} className="hidden h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[12.5px] font-medium text-slate-200 ring-1 ring-white/15 hover:bg-white/10 sm:flex">{fs ? <Minimize size={14} /> : <Maximize size={14} />}{fs ? 'Exit full screen' : 'Full screen'}</button>
            <div className={cx('flex h-9 items-center gap-2 rounded-lg px-3 font-mono text-[17px] font-semibold tabular-nums transition-colors', timerTone)} aria-live="polite" title="Time remaining">
              <Clock size={16} />{hms(liveRemaining)}
            </div>
          </div>
        </div>
        <div className="h-1 bg-white/5"><motion.div className="h-full bg-brand-500" animate={{ width: `${(answeredCount / order.length) * 100}%` }} /></div>
      </header>

      {!fs && exam.rules.fullscreen && active && !fsAllowed && (
        <div className="flex items-center justify-center gap-3 bg-amber-50 px-4 py-2 text-[13px] text-amber-800 ring-1 ring-amber-200">
          <AlertTriangle size={15} />This browser cannot show the exam in full screen. Please keep this window maximised.
        </div>
      )}

      {/* ===== body ===== */}
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3 sm:p-5 lg:flex-row lg:overflow-hidden">
        {/* question */}
        <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl bg-white shadow-card ring-1 ring-ink-200/80">
          {sectioned && (
            <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 bg-ink-50 px-3 py-2.5 sm:px-4" data-testid="section-bar">
              <div role="tablist" aria-label="Exam sections" className="flex gap-1.5">
                <SectionTab id="section-mcq" n={1} label="MCQs" done={mcqDone} total={mcqIdx.length} on={!inCoding} onClick={() => openSection(false)} />
                <SectionTab id="section-coding" n={2} label="Coding" done={codeDone} total={codeIdx.length} on={inCoding} onClick={() => openSection(true)} />
              </div>
              <label className={cx('ml-auto flex cursor-pointer select-none items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-medium ring-1 transition', inCoding ? 'bg-navy-900 text-white ring-navy-900' : 'bg-white text-ink-800 ring-ink-200 hover:ring-ink-300')}>
                <input id="coding-switch" type="checkbox" className="h-4 w-4 accent-brand-600" checked={inCoding} onChange={(e) => openSection(e.target.checked)} />
                {inCoding ? 'Coding section · untick to go back to MCQs' : `Go to coding (${codeIdx.length} question${codeIdx.length === 1 ? '' : 's'})`}
              </label>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-5 py-3.5">
            <h2 className="text-[15px] font-semibold text-ink-900" data-testid="q-heading">{sectioned && inCoding ? 'Coding question' : 'Question'} {pos + 1} <span className="font-normal text-ink-400">of {secList.length}</span></h2>
            <Pill tone="blue">{q.domain}</Pill>
            <Pill tone={q.type === 'coding' ? 'violet' : 'slate'}>{TYPE_LABEL[q.type]}</Pill>
            <Pill>{q.marks} marks</Pill>
            {q.type === 'multi' && <Pill tone="amber">Select {q.selectCount ?? 2}</Pill>}
            <span className="ml-auto flex items-center gap-1.5 text-xs text-ink-500"><CheckCircle2 size={13} className="text-emerald-600" />All answers saved · {fmtShort(savedAt)}</span>
          </div>

          <AnimatePresence mode="wait">
            {q.type === 'coding' ? (
            <motion.div key={q.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 scrollbar-thin xl:flex-row xl:overflow-hidden">
              {/* coding platform: the question on white, the editor on black */}
              <div className="min-h-0 shrink-0 overflow-y-auto rounded-xl bg-white p-4 ring-1 ring-ink-200 scrollbar-thin xl:w-[40%]" data-testid="coding-question">
                <p className="select-none whitespace-pre-line text-[15px] leading-relaxed text-ink-900">{q.text}</p>
                {q.code && <CodeBlock lang={q.code.lang} body={q.code.body} />}
                {(q.coding?.samples ?? []).map((t, i) => (
                  <div key={i} className="mt-4">
                    <p className="text-[12.5px] font-semibold text-ink-700">Sample {i + 1}</p>
                    <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
                      <div><p className="text-[11px] uppercase tracking-wide text-ink-500">Input</p><pre className="mt-0.5 select-none overflow-x-auto whitespace-pre-wrap rounded-lg bg-ink-50 px-3 py-2 font-mono text-[13px] text-ink-900 ring-1 ring-ink-200">{t.input || ' '}</pre></div>
                      <div><p className="text-[11px] uppercase tracking-wide text-ink-500">Output</p><pre className="mt-0.5 select-none overflow-x-auto whitespace-pre-wrap rounded-lg bg-ink-50 px-3 py-2 font-mono text-[13px] text-ink-900 ring-1 ring-ink-200">{t.output || ' '}</pre></div>
                    </div>
                  </div>
                ))}
                <p className="mt-4 rounded-lg bg-ink-50 px-3 py-2 text-[12.5px] text-ink-600 ring-1 ring-ink-100">Read from standard input and print to standard output. <b>Run</b> checks the samples; after you submit, hidden tests decide the marks (partial marks for each test passed).</p>
              </div>
              <CodingPane key={q.id} attemptId={attemptId} q={q} saved={a.answers[q.id]} active={active} onSave={(lang, code) => saveText([lang, code])} />
            </motion.div>
            ) : (
            <motion.div key={q.id} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.16 }} className="min-h-0 flex-1 overflow-y-auto px-5 py-5 scrollbar-thin sm:px-7">
              <p className="max-w-3xl select-none whitespace-pre-line text-[16px] leading-relaxed text-ink-900">{q.text}</p>
              {q.code && <CodeBlock lang={q.code.lang} body={q.code.body} />}
              {!choice && <TextAnswer key={q.id} q={q} value={sel[0] ?? ''} active={active} onSave={(v) => saveText(v.trim() ? [v] : [])} />}
              {choice && <>
              <p className="mt-6 text-[13px] font-medium text-ink-500">{q.type === 'truefalse' ? 'Choose True or False.' : single ? 'Choose one answer.' : `Choose ${q.selectCount ?? 2} answers.`}</p>
              <div className="mt-2.5 max-w-3xl space-y-2.5" role={single ? 'radiogroup' : 'group'}>
                {q.options.map((o) => {
                  const on = sel.includes(o.id);
                  return (
                    <button key={o.id} id={`opt-${o.id}`} onClick={() => choose(o.id)} role={single ? 'radio' : 'checkbox'} aria-checked={on} disabled={!active}
                      className={cx('group flex w-full items-start gap-3.5 rounded-xl px-4 py-3.5 text-left ring-1 transition-all', on ? 'bg-brand-50 ring-2 ring-brand-500' : 'bg-white ring-ink-200 hover:bg-ink-50 hover:ring-ink-300')}>
                      <span className={cx('mt-0.5 grid h-5 w-5 shrink-0 place-items-center border-2 transition', single ? 'rounded-full' : 'rounded-[5px]', on ? 'border-brand-600 bg-brand-600 text-white' : 'border-ink-300 bg-white group-hover:border-ink-400')}>
                        {on && (single ? <span className="h-2 w-2 rounded-full bg-white" /> : <svg width="11" height="11" viewBox="0 0 12 12"><path d="m2 6 3 3 5-6" stroke="currentColor" strokeWidth="2.2" fill="none" strokeLinecap="round" /></svg>)}
                      </span>
                      <span className="flex-1 select-none text-[15px] leading-snug text-ink-800">{q.type !== 'truefalse' && <b className="mr-2 font-semibold text-ink-500">{o.id}.</b>}{o.text}</span>
                    </button>
                  );
                })}
              </div>
              </>}
            </motion.div>
            )}
          </AnimatePresence>

          <div className="flex flex-wrap items-center gap-2 border-t border-ink-100 bg-ink-50/50 px-4 py-3 sm:px-5">
            <Button variant="secondary" onClick={() => actions.toggleMark(attemptId, q.id)} className={cx(a.marked.includes(q.id) && 'bg-amber-50 text-amber-800 ring-amber-300 hover:bg-amber-100')}>
              {a.marked.includes(q.id) ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}{a.marked.includes(q.id) ? 'Marked for review' : 'Mark for review'}
            </Button>
            <div className="ml-auto flex gap-2">
              {prevIdx === undefined && sectioned && inCoding
                ? <Button id="back-to-mcq" variant="secondary" onClick={() => openSection(false)}><ChevronLeft size={16} />Back to MCQs</Button>
                : <Button variant="secondary" onClick={() => prevIdx !== undefined && go(prevIdx)} disabled={prevIdx === undefined}><ChevronLeft size={16} />Previous</Button>}
              {nextIdx !== undefined
                ? <Button onClick={() => go(nextIdx)}>Save & next<ChevronRight size={16} /></Button>
                : toCoding
                  ? <Button id="go-coding" onClick={() => openSection(true)}>Save & go to coding<ChevronRight size={16} /></Button>
                  : <Button variant="success" onClick={() => setConfirm(true)}>Review & submit</Button>}
              {(nextIdx !== undefined || toCoding) && <Button variant="danger" className="hidden sm:inline-flex" onClick={() => setConfirm(true)}>Submit exam</Button>}
            </div>
          </div>
        </section>

        {/* sidebar */}
        <aside className="flex w-full shrink-0 flex-col gap-4 lg:w-[320px] lg:overflow-y-auto scrollbar-thin [&>*]:shrink-0 pb-48 lg:pb-0">
          {/* webcam: always on screen. Pinned at the top of the sidebar on desktop, floating bottom-right on smaller screens */}
          <div className="fixed bottom-4 right-4 z-40 w-56 overflow-hidden rounded-xl bg-white shadow-lift ring-2 ring-navy-900/80 sm:w-64 lg:sticky lg:bottom-auto lg:right-auto lg:top-0 lg:z-20 lg:w-auto lg:shadow-card lg:ring-1 lg:ring-ink-200/80">
            <div className="relative aspect-video bg-navy-950">
              {media.stream ? <video ref={videoRef} muted playsInline className="h-full w-full scale-x-[-1] object-cover" /> : simCam ? <SimFeed snap={{ scene, hue: a.hue }} className="h-full w-full" /> : <div className="grid h-full place-items-center text-slate-500"><CameraOff /></div>}
              <div className="absolute left-2 top-2 flex items-center gap-1.5 rounded-md bg-black/55 px-2 py-1 text-[11px] font-medium text-white backdrop-blur"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />LIVE · your proctor can watch</div>
              {simCam && <span className="absolute right-2 top-2"><Pill tone="violet">Simulated</Pill></span>}
            </div>
            <ul className="hidden space-y-1.5 px-3.5 py-2.5 text-[13px] lg:block">
              <MonRow icon={<Camera size={14} />} label="Camera monitoring" value={camState === 'on' ? 'Active' : camState === 'sim' ? 'Simulated' : 'Unavailable'} ok={camState === 'on' || camState === 'sim'} />
              <MonRow icon={<ScanFace size={14} />} label="Face detection" value={face.status === 'running' ? faceLabel : simCam ? `${faceLabel} (sim)` : face.status === 'loading' ? 'Loading model…' : 'Unavailable'} ok={a.face === 'ok'} warn={a.face !== 'ok' && a.face !== 'unknown'} />
              {exam.rules.microphone && (
                <li className="flex items-center gap-2 text-ink-600"><Mic size={14} className="text-ink-400" /><span className="flex-1">Sound level</span>
                  <span className="flex h-2 w-20 overflow-hidden rounded-full bg-ink-100"><span className={cx('h-full transition-all', micLevel > exam.rules.noiseThreshold ? 'bg-amber-500' : 'bg-emerald-500')} style={{ width: `${media.stream ? micLevel : 6}%` }} /></span>
                </li>
              )}
            </ul>
          </div>

          {/* palette */}
          <div className="rounded-xl bg-white p-3.5 shadow-card ring-1 ring-ink-200/80">
            <div className="flex items-center justify-between"><h3 className="text-[13px] font-semibold text-ink-900">Question navigator</h3><span className="text-xs text-ink-500">{answeredCount}/{order.length} answered</span></div>
            {(sectioned ? [['MCQs', mcqIdx, ''], ['Coding', codeIdx, 'C']] as const : [['', secList, ''] as const]).map(([title, list, prefix]) => (
              <div key={title || 'all'}>
                {title && <p className="mt-3 text-[11.5px] font-semibold uppercase tracking-wide text-ink-500">{title}</p>}
                <div className={cx('grid grid-cols-6 gap-1.5 sm:grid-cols-10 lg:grid-cols-6', title ? 'mt-1.5' : 'mt-3')}>
                  {list.map((i, n) => {
                    const id = order[i];
                    const ans = done(id), mk = a.marked.includes(id), cur = i === idx;
                    return (
                      <button key={id} onClick={() => go(i)} aria-label={`${prefix ? 'Coding question' : 'Question'} ${n + 1}${ans ? ', answered' : ''}${mk ? ', marked' : ''}`}
                        className={cx('relative h-8 rounded-md text-[13px] font-semibold transition', ans ? 'bg-brand-600 text-white hover:bg-brand-700' : 'bg-ink-100 text-ink-600 hover:bg-ink-200', cur && 'ring-2 ring-navy-900 ring-offset-1')}>
                        {prefix}{n + 1}
                        {mk && <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-white bg-amber-400" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-ink-500">
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-brand-600" />Answered</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-ink-200" />Not answered</span>
              <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-amber-400" />Marked ({markedCount})</span>
            </div>
          </div>

          {/* chat */}
          <LearnerChat attemptId={attemptId} examId={exam.id} name={user.name} open={chatOpen} setOpen={setChatOpen} unread={unread} context={() => ({ question: `question ${idx + 1} of ${order.length}`, remaining: hms(liveRemaining) })} />

          {BACKEND_MODE === 'demo' && simCam && <DemoDetector onScene={setSimFace} log={log} />}
        </aside>
      </div>

      {/* polite warning */}
      <AnimatePresence>
        {warning && (
          <motion.div initial={{ opacity: 0, y: -14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -14 }} className="fixed left-1/2 top-20 z-50 w-[min(520px,calc(100vw-24px))] -translate-x-1/2">
            <div role="alert" className={cx('flex items-start gap-3 rounded-xl bg-white p-4 shadow-lift', warning.strong ? 'ring-2 ring-red-400' : 'ring-1 ring-amber-300')}>
              <div className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-full', warning.strong ? 'bg-red-100 text-red-600' : 'bg-amber-100 text-amber-600')}><AlertTriangle size={18} /></div>
              <div className="flex-1"><p className="text-sm font-semibold text-ink-900">{warning.title ?? 'Proctoring notice'}</p><p className="mt-0.5 text-[13.5px] text-ink-600">{warning.text}</p></div>
              <Button size="sm" variant="secondary" onClick={() => setWarning(null)}>OK</Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <AutoDismiss value={warning && !warning.strong ? warning : null} clear={() => setWarning(null)} />

      {/* strict warning: every rule break, counted towards the limit */}
      <AnimatePresence>
        {strict && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[60] grid place-items-center bg-red-950/70 p-4 backdrop-blur-sm" data-testid="strict-warning">
            <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} role="alertdialog" aria-labelledby="strict-title" className="w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl ring-4 ring-red-600">
              <div className="flex items-center gap-3 bg-red-600 px-5 py-4 text-white">
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/20"><AlertTriangle size={24} /></div>
                <div>
                  <p className="text-[12px] font-semibold uppercase tracking-wider text-red-100">{strict.closed ? 'Exam closed' : strict.final ? 'Final warning' : `Warning ${strict.count}${strict.limit > 0 ? ` of ${strict.limit}` : ''}`}</p>
                  <p id="strict-title" className="text-xl font-bold">{strict.title}</p>
                </div>
              </div>
              <div className="p-5">
                <p className="text-[16px] font-medium leading-relaxed text-ink-900">{strict.text}</p>
                {strict.limit > 0 && (
                  <div className="mt-4 flex items-center gap-1.5" aria-label={`${strict.count} of ${strict.limit} warnings`}>
                    {Array.from({ length: strict.limit }, (_, i) => <span key={i} className={cx('h-2.5 flex-1 rounded-full', i < strict.count ? 'bg-red-600' : 'bg-ink-200')} />)}
                  </div>
                )}
                <p className={cx('mt-3 text-[14px] font-semibold', strict.final || strict.closed ? 'text-red-700' : 'text-ink-700')}>{strict.note}</p>
                <p className="mt-1 text-[12.5px] text-ink-500">Your proctor has been notified and this is recorded with a snapshot.</p>
                <Button id="warn-ack" size="lg" variant="danger" className="mt-5 w-full" onClick={() => setStrict(null)}>I understand</Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* proctor message requiring acknowledgement */}
      <Modal open={!!pendingAck} onClose={() => {}} title={<span className="flex items-center gap-2"><BellRing size={18} className="text-amber-500" />{pendingAck?.kind === 'warning' ? 'Warning from your proctor' : 'Message from your proctor'}</span>}
        footer={<Button onClick={() => pendingAck && actions.ack(pendingAck.id)}>I understand</Button>}>
        <p className="text-[15px] leading-relaxed text-ink-800">{pendingAck?.text}</p>
        <p className="mt-3 text-xs text-ink-500">Sent by {pendingAck?.fromName} at {pendingAck && fmtShort(pendingAck.at)}. Your acknowledgement is recorded.</p>
      </Modal>

      {/* exam gates: the exam cannot be used without the camera or outside full screen. The timer keeps running. */}
      {active && online && screenLocked && (
        <div className="fixed inset-0 z-[45] grid place-items-center bg-navy-950/85 p-4 backdrop-blur-md" data-testid="screen-gate">
          <motion.div initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-2xl">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-red-50 text-red-600"><MonitorUp size={28} /></div>
            <p className="mt-3 text-lg font-semibold text-ink-900">Share your entire screen</p>
            <p className="mt-1 text-sm text-ink-500">Your proctor watches your screen live during this exam. The exam is locked until your screen is shared again. Stopping the share has been logged, and your timer is still running.</p>
            <p className="mt-3 rounded-lg bg-ink-50 px-3 py-2 text-left text-[12.5px] text-ink-600">In the window that opens, choose <b>Entire screen</b>, select your screen and press <b>Share</b>.</p>
            {screenErr && <p className="mt-2 text-[13px] font-medium text-red-600">{screenErr}</p>}
            <Button id="share-screen-again" size="lg" className="mt-5 w-full" onClick={() => void shareAgain()}><MonitorUp size={16} />Share screen</Button>
            <p className="mt-3 font-mono text-[13px] text-ink-500">Time remaining {hms(liveRemaining)}</p>
          </motion.div>
        </div>
      )}
      {active && online && (camLocked || fsLocked) && (
        <div className="fixed inset-0 z-[45] grid place-items-center bg-navy-950/85 p-4 backdrop-blur-md">
          <motion.div initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-2xl">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-red-50 text-red-600">{camLocked ? <CameraOff size={28} /> : <Maximize size={28} />}</div>
            <p className="mt-3 text-lg font-semibold text-ink-900">{camLocked ? 'Your camera is off' : beenFs.current ? 'Return to full screen' : 'Enter full screen to begin'}</p>
            <p className="mt-1 text-sm text-ink-500">
              {camLocked
                ? media.cam === 'requesting' ? 'Waiting for camera permission…' : 'This exam requires your camera. The exam is locked until it is back on, your proctor has been notified, and your timer is still running.'
                : beenFs.current ? 'This exam must be taken in full screen. Leaving full screen has been logged and your proctor has been notified. Your timer is still running.' : 'This exam is taken in full screen. Your browser did not switch automatically, so press the button below. Your timer is running.'}
            </p>
            {camLocked && media.cam !== 'requesting' && <p className="mt-3 rounded-lg bg-ink-50 px-3 py-2 text-left text-[12.5px] text-ink-600">If your browser blocked the camera, click the camera icon in the address bar, choose <b>Allow</b>, then press the button below. Close any other app that is using the camera.</p>}
            <Button size="lg" className="mt-5 w-full" disabled={camLocked && media.cam === 'requesting'} onClick={camLocked ? () => setCamRetry((n) => n + 1) : toggleFs}>
              {camLocked ? <><Camera size={16} />Turn camera on</> : <><Maximize size={16} />{beenFs.current ? 'Return to full screen' : 'Enter full screen'}</>}
            </Button>
            <p className="mt-3 font-mono text-[13px] text-ink-500">Time remaining {hms(liveRemaining)}</p>
          </motion.div>
        </div>
      )}

      {/* paused / offline overlays */}
      {a.resumePending && online && <ResumeGate attemptId={attemptId} index={idx} total={order.length} left={liveRemaining} answered={answeredCount} />}
      {((a.pausedAt && !a.resumePending) || !online) && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-navy-950/70 p-4 backdrop-blur-sm">
          <div className="max-w-sm rounded-2xl bg-white p-6 text-center shadow-2xl">
            {a.pausedAt ? <PauseCircle className="mx-auto text-brand-600" size={36} /> : <WifiOff className="mx-auto text-red-500" size={36} />}
            <p className="mt-3 text-lg font-semibold text-ink-900">{a.pausedAt ? 'Your timer is paused' : 'Connection lost'}</p>
            <p className="mt-1 text-sm text-ink-500">{a.pausedAt ? 'Your proctor paused the exam to resolve a technical issue. Please wait; time is not counting down.' : 'Your answers are kept and your remaining time is saved on the server. The exam resumes when you are back online.'}</p>
          </div>
        </div>
      )}

      <Modal open={confirm} onClose={() => { setConfirm(false); setConfirmAck(false); }} title="Review before you submit"
        footer={<><Button variant="secondary" onClick={() => { setConfirm(false); setConfirmAck(false); }}>Keep working</Button><Button id="confirm-submit" variant="danger" disabled={!confirmAck} onClick={() => { setConfirm(false); setConfirmAck(false); actions.submitAttempt(attemptId, 'learner'); }}>Submit final answers</Button></>}>
        <div className="grid grid-cols-3 gap-3 text-center">
          <Stat n={answeredCount} l="Answered" c="text-brand-700" />
          <Stat n={order.length - answeredCount} l="Unanswered" c={order.length - answeredCount ? 'text-red-600' : 'text-ink-900'} />
          <Stat n={markedCount} l="Marked for review" c="text-amber-600" />
        </div>
        {order.some((id) => !done(id)) && (
          <div className="mt-4">
            <p className="text-[13px] font-medium text-ink-700">Not answered: click a number to go back to it</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">{order.map((id, i) => !done(id) && <button key={id} onClick={() => { setConfirm(false); setConfirmAck(false); go(i); }} className="h-7 min-w-7 rounded-md bg-red-50 px-1.5 text-[12.5px] font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-100">{i + 1}</button>)}</div>
          </div>
        )}
        {markedCount > 0 && (
          <div className="mt-3">
            <p className="text-[13px] font-medium text-ink-700">Marked for review</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">{order.map((id, i) => a.marked.includes(id) && <button key={id} onClick={() => { setConfirm(false); setConfirmAck(false); go(i); }} className="h-7 min-w-7 rounded-md bg-amber-50 px-1.5 text-[12.5px] font-semibold text-amber-800 ring-1 ring-amber-200 hover:bg-amber-100">{i + 1}</button>)}</div>
          </div>
        )}
        <p className="mt-4">Time remaining: <b className="font-mono">{hms(remaining)}</b>. If you do not submit, your answers are submitted automatically when time runs out.</p>
        <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-lg bg-ink-50 p-3 ring-1 ring-ink-200">
          <input id="confirm-ack" type="checkbox" checked={confirmAck} onChange={(e) => setConfirmAck(e.target.checked)} className="mt-0.5 h-5 w-5 rounded border-ink-300 text-red-600 focus:ring-red-500" />
          <span className="text-[14px] text-ink-700">I have finished. I understand that I <b>cannot change my answers</b> after submitting.</span>
        </label>
      </Modal>
    </div>
  );
}

/** Typed answers: fill in the blank, numeric, descriptive. Saved 700 ms after the learner stops typing, and on leaving the question. */
function TextAnswer({ q, value, active, onSave }: { q: Question; value: string; active: boolean; onSave: (v: string) => void }) {
  const [v, setV] = useState(value);
  const timer = useRef<number>();
  const last = useRef(value);
  const save = (x: string) => { window.clearTimeout(timer.current); if (x !== last.current) { last.current = x; onSave(x); } };
  const saveRef = useRef(save);
  saveRef.current = save;
  const vRef = useRef(v);
  vRef.current = v;
  useEffect(() => () => saveRef.current(vRef.current), []);
  const change = (x: string) => { setV(x); window.clearTimeout(timer.current); timer.current = window.setTimeout(() => save(x), 700); };
  const words = v.trim() ? v.trim().split(/\s+/).length : 0;
  const badNumber = q.type === 'numeric' && v.trim() !== '' && !/^-?\d+(\.\d+)?$/.test(v.trim());
  const base = 'w-full rounded-xl bg-white px-4 text-[15px] text-ink-900 outline-none ring-1 ring-ink-300 transition focus:ring-2 focus:ring-brand-500 disabled:bg-ink-50';
  return (
    <div className="mt-6 max-w-3xl" data-allow-typing>
      <p className="mb-2 text-[13px] font-medium text-ink-500">{q.type === 'fill' ? 'Type the missing word or phrase.' : q.type === 'numeric' ? 'Type a number (for example 42 or -3.5).' : 'Write your answer. Your proctor marks it.'}</p>
      {q.type === 'descriptive' ? (
        <>
          <textarea id="answer-text" value={v} onChange={(e) => change(e.target.value)} onBlur={() => save(v)} disabled={!active} rows={12} spellCheck
            placeholder="Write your answer here…" className={base + ' resize-y py-3 leading-relaxed'} />
          <p className={cx('mt-1.5 text-right text-[12.5px]', q.wordLimit && words > q.wordLimit ? 'font-semibold text-red-600' : 'text-ink-500')}>{words} word{words === 1 ? '' : 's'}{q.wordLimit ? ` of ${q.wordLimit}` : ''}</p>
        </>
      ) : (
        <>
          <input id="answer-text" value={v} onChange={(e) => change(e.target.value)} onBlur={() => save(v)} disabled={!active} maxLength={q.type === 'numeric' ? 40 : 300}
            inputMode={q.type === 'numeric' ? 'decimal' : 'text'} autoComplete="off" spellCheck={false} placeholder={q.type === 'numeric' ? 'Your number' : 'Your answer'}
            className={cx(base, 'h-12', q.type === 'numeric' && 'max-w-xs font-mono', badNumber && 'ring-2 ring-red-400')} />
          {badNumber && <p className="mt-1.5 text-[12.5px] font-medium text-red-600">Enter digits only, with an optional minus sign and decimal point.</p>}
        </>
      )}
    </div>
  );
}

/** After a proctor allows a resume: the time is frozen until the learner presses Resume. */
function ResumeGate({ attemptId, index, total, left, answered }: { attemptId: string; index: number; total: number; left: number; answered: number }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen(); } catch { /* the full-screen gate asks again */ }
    const err = await actions.resumeAttempt(attemptId);
    setBusy(false);
    if (err) toast({ tone: 'danger', title: 'Could not resume', body: err });
  };
  return (
    <div className="fixed inset-0 z-[46] grid place-items-center bg-navy-950/85 p-4 backdrop-blur-md">
      <motion.div initial={{ scale: 0.96, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="w-full max-w-md rounded-2xl bg-white p-6 text-center shadow-2xl" data-testid="resume-gate">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-50 text-emerald-600"><PlayCircle size={30} /></div>
        <p className="mt-3 text-lg font-semibold text-ink-900">Your proctor allowed you to continue</p>
        <p className="mt-1 text-sm text-ink-500">You carry on from question {index + 1} of {total}, with your {answered} saved answer{answered === 1 ? '' : 's'}. The timer is stopped until you press Resume.</p>
        <p className="mt-3 font-mono text-[15px] font-semibold text-ink-800">Time left {hms(left)}</p>
        <Button id="resume-exam" size="lg" className="mt-5 w-full" disabled={busy} onClick={go}><PlayCircle size={17} />{busy ? 'Resuming…' : 'Resume exam'}</Button>
        <p className="mt-3 text-[12px] text-ink-500">The exam opens in full screen with your camera on, as before.</p>
      </motion.div>
    </div>
  );
}

interface StrictWarning { type: EventType; title: string; text: string; count: number; limit: number; final: boolean; closed: boolean; note: string }
const STRICT: Partial<Record<EventType, [string, string]>> = {
  multiple_faces: ['Multiple faces detected', 'Only you should be visible on camera. Nobody else may be in the room or in view of the camera.'],
  no_face: ['Your face is not visible', 'Sit in front of the camera. Your face must be clearly visible for the whole exam.'],
  looking_away: ['You looked away from the screen', 'Keep your eyes on the exam screen at all times.'],
  tab_switch: ['You left the exam window', 'Switching to another tab, window or app is not allowed. Stay on this page.'],
  fullscreen_exit: ['You left full screen', 'The exam must stay in full screen for the whole time.'],
  voice: ['Talking detected', 'Work in silence. Talking or reading aloud is not allowed.'],
  copy_paste: ['Copy, paste and shortcuts are not allowed', 'Copying, pasting, right-click and keyboard shortcuts are blocked during the exam.'],
  camera_off: ['Your camera turned off', 'Turn your camera back on. It must stay on for the whole exam.'],
  mic_off: ['Your microphone turned off', 'Turn your microphone back on. It must stay on for the whole exam.'],
  screen_share_off: ['You stopped sharing your screen', 'Share your entire screen again. It must stay shared for the whole exam.'],
};
/** The strict warning for a rule break: what happened, how many warnings so far, and what happens at the limit. */
function strictWarning(type: EventType, n: number, limit: number): StrictWarning {
  const [title, text] = STRICT[type] ?? [EVENT_META[type].label, 'This is not allowed during the exam.'];
  const left = limit - n;
  const closed = limit > 0 && left <= 0, final = limit > 0 && left === 1;
  const note = limit <= 0 ? 'Every warning is recorded for your proctor.'
    : closed ? `You reached ${limit} warnings, so your exam has been closed and your answers submitted.`
      : final ? 'One more warning of any kind and your exam closes automatically.'
        : `After ${limit} warnings of any kind your exam closes automatically. ${left} left.`;
  return { type, title, text, count: Math.max(0, n), limit, final, closed, note };
}

function AutoDismiss({ value, clear }: { value: unknown; clear: () => void }) {
  useEffect(() => { if (!value) return; const t = window.setTimeout(clear, 6000); return () => window.clearTimeout(t); }, [value, clear]);
  return null;
}

function Stat({ n, l, c }: { n: number; l: string; c: string }) {
  return <div className="rounded-xl bg-ink-50 p-3 ring-1 ring-ink-100"><p className={cx('text-2xl font-semibold', c)}>{n}</p><p className="text-xs text-ink-500">{l}</p></div>;
}

function StatusChip({ ok, icon, label }: { ok: boolean; icon: JSX.Element; label: string }) {
  return (
    <span className={cx('hidden h-8 items-center gap-1.5 rounded-md px-2 text-[12px] font-medium md:flex', ok ? 'bg-emerald-500/15 text-emerald-300' : 'bg-red-500/20 text-red-300')}>
      {icon}{label}
    </span>
  );
}

function MonRow({ icon, label, value, ok, warn }: { icon: JSX.Element; label: string; value: string; ok: boolean; warn?: boolean }) {
  return (
    <li className="flex items-center gap-2 text-ink-600">
      <span className="text-ink-400">{icon}</span><span className="flex-1">{label}</span>
      <span className={cx('flex items-center gap-1 text-[12px] font-medium', ok ? 'text-emerald-600' : warn ? 'text-amber-600' : 'text-red-600')}><CircleDot size={11} />{value}</span>
    </li>
  );
}

function CodeBlock({ lang, body }: { lang: string; body: string }) {
  const lines = body.split('\n');
  const hl = (l: string) => l
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/("(?:[^"\\]|\\.)*")(\s*:)?/g, (_m, s1, colon) => colon ? `<span class="text-sky-300">${s1}</span>${colon}` : `<span class="text-emerald-300">${s1}</span>`)
    .replace(/\b(def|return|import|from|true|false|null|None)\b/g, '<span class="text-fuchsia-300">$1</span>')
    .replace(/(#.*)$/g, '<span class="text-slate-500">$1</span>');
  return (
    <div className="mt-5 max-w-3xl overflow-hidden rounded-xl bg-[#0f1729] ring-1 ring-navy-700">
      <div className="flex items-center gap-2 border-b border-white/5 px-4 py-2 text-[11.5px] text-slate-400">
        <span className="flex gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-slate-600" /><span className="h-2.5 w-2.5 rounded-full bg-slate-600" /><span className="h-2.5 w-2.5 rounded-full bg-slate-600" /></span>
        <span className="ml-2 font-mono">{lang === 'python' ? 'snippet.py' : lang === 'json' ? 'snippet.json' : `snippet · ${lang}`}</span><span className="ml-auto">read-only</span>
      </div>
      <pre className="overflow-x-auto py-3 font-mono text-[13px] leading-6 text-slate-200 scrollbar-thin scrollbar-dark select-none">
        {lines.map((l, i) => (
          <div key={i} className="flex px-4 hover:bg-white/[.03]"><span className="mr-4 w-6 shrink-0 select-none text-right text-slate-600">{i + 1}</span><span dangerouslySetInnerHTML={{ __html: hl(l) || ' ' }} /></div>
        ))}
      </pre>
    </div>
  );
}

function LearnerChat({ attemptId, examId, name, open, setOpen, unread, context }: { attemptId: string; examId: string; name: string; open: boolean; setOpen: (b: boolean) => void; unread: number; context: () => { question?: string; remaining?: string } }) {
  const s = useStore();
  const [text, setText] = useState('');
  const list = s.messages.filter((m) => m.examId === examId && (m.attemptId === attemptId || !m.attemptId)).sort((x, y) => x.at - y.at);
  const box = useRef<HTMLDivElement>(null);
  // demo: the proctor is about to answer a message (a signed-in proctor opening it turns this off)
  const answered = new Set(list.map((m) => m.inReplyTo).filter(Boolean));
  const lastHuman = Math.max(0, ...list.filter((m) => m.from === 'proctor' && !m.auto && m.attemptId === attemptId).map((m) => m.at));
  const typing = BACKEND_MODE === 'demo' && list.some((m) => m.from === 'learner' && m.attemptId === attemptId && !m.readByProctor && !answered.has(m.id) && m.at > lastHuman && s.now - m.at > 1200 && s.now - m.at < 60_000);
  useEffect(() => { if (typing && box.current) box.current.scrollTop = box.current.scrollHeight; }, [typing]);
  // scroll the thread itself; scrollIntoView would also scroll the sidebar and hide the camera panel
  useEffect(() => { if (open) { actions.markRead(list.filter((m) => !m.readByLearner).map((m) => m.id), 'learner'); if (box.current) box.current.scrollTop = box.current.scrollHeight; } }, [open, list.length]); // eslint-disable-line
  const send = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const id = actions.sendMessage({ examId, attemptId, from: 'learner', fromName: name, kind: 'message', text: text.trim() });
    setText('');
    if (BACKEND_MODE === 'demo') void answerLearnerMessage(id, context()); // demo proctor (AI where available)
    // Portal: proctors answer. If none has opened the message within 30 s, a standard answer is sent, labelled "auto-reply".
    else void actions.serverId(id).then((real) => real && window.setTimeout(() => void answerLearnerMessage(real, context()), AUTO_REPLY_MS.live));
  };
  return (
    <div className="flex min-h-[220px] flex-1 flex-col overflow-hidden rounded-xl bg-white shadow-card ring-1 ring-ink-200/80 lg:!shrink">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 px-3.5 py-3 text-left hover:bg-ink-50">
        <MessageSquare size={16} className="text-brand-600" /><span className="flex-1 text-[13px] font-semibold text-ink-900">Ask the proctor</span>
        {unread > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-red-600 px-1.5 text-[11px] font-bold text-white">{unread}</span>}
        <ChevronRight size={16} className={cx('text-ink-400 transition', open && 'rotate-90')} />
      </button>
      {open ? (
          <div className="flex min-h-0 flex-1 flex-col border-t border-ink-100">
            <div ref={box} className="max-h-60 min-h-0 flex-1 space-y-2 overflow-y-auto p-3 scrollbar-thin lg:max-h-none">
              {list.length === 0 && <p className="py-4 text-center text-xs text-ink-500">Questions and technical problems go here. You stay in full screen.</p>}
              {list.map((m) => (
                <div key={m.id} className={cx('flex', m.from === 'learner' ? 'justify-end' : 'justify-start')}>
                  <div className={cx('max-w-[85%] rounded-xl px-3 py-2 text-[13px]', m.from === 'learner' ? 'bg-brand-600 text-white' : m.kind === 'announcement' ? 'bg-sky-50 text-sky-900 ring-1 ring-sky-200' : m.kind === 'warning' ? 'bg-amber-50 text-amber-900 ring-1 ring-amber-200' : 'bg-ink-100 text-ink-800')}>
                    {m.from !== 'learner' && <p className="mb-0.5 flex items-center gap-1 text-[11px] font-semibold opacity-75">{m.kind === 'announcement' && <Megaphone size={11} />}{m.kind === 'announcement' ? 'Announcement' : m.kind === 'warning' ? 'Warning' : m.fromName || 'Proctor'} · {fmtShort(m.at)}{m.auto && <span className="ml-1 rounded bg-violet-100 px-1 text-[10px] font-medium text-violet-700" title={m.ai ? 'Written by Claude under proctoring rules' : 'Standard answer sent automatically because no proctor replied yet'}>{m.ai ? 'AI auto-reply' : 'auto-reply'}</span>}</p>}
                    {m.text}
                  </div>
                </div>
              ))}
              {typing && (
                <div className="flex justify-start" aria-live="polite">
                  <div className="flex items-center gap-1.5 rounded-xl bg-ink-100 px-3 py-2 text-[12px] text-ink-600">
                    Proctor is typing
                    <span className="flex gap-0.5">{[0, 1, 2].map((i) => <span key={i} className="h-1 w-1 animate-bounce rounded-full bg-ink-500" style={{ animationDelay: `${i * 150}ms` }} />)}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
      ) : <div className="flex-1" />}
      {/* the compose box is always visible while writing the exam */}
      <form onSubmit={send} data-chat-compose className="flex gap-2 border-t border-ink-100 p-2">
        <input id="learner-chat" value={text} onChange={(e) => setText(e.target.value)} placeholder="Message the proctor…" className="h-9 flex-1 rounded-lg bg-ink-50 px-3 text-[14px] outline-none ring-1 ring-ink-200 focus:ring-2 focus:ring-brand-500" />
        <Button size="sm" className="h-9 w-9 px-0" aria-label="Send"><Send size={15} /></Button>
      </form>
      <p className="px-3 pb-2 text-[11px] text-ink-400">Private to your proctor · logged with the exam</p>
    </div>
  );
}

/** One section of the paper (MCQs or Coding): its progress, and a tick once every question in it is answered. */
function SectionTab({ id, n, label, done, total, on, onClick }: { id: string; n: number; label: string; done: number; total: number; on: boolean; onClick: () => void }) {
  const complete = total > 0 && done === total;
  return (
    <button id={id} role="tab" aria-selected={on} onClick={onClick}
      className={cx('flex items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-semibold ring-1 transition', on ? 'bg-white text-ink-900 shadow-sm ring-brand-500' : 'bg-transparent text-ink-600 ring-transparent hover:bg-white hover:ring-ink-200')}>
      <span className={cx('grid h-4 w-4 place-items-center rounded-[4px] border-2', complete ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-ink-300 bg-white')} aria-hidden>
        {complete && <svg width="10" height="10" viewBox="0 0 12 12"><path d="m2 6 3 3 5-6" stroke="currentColor" strokeWidth="2.4" fill="none" strokeLinecap="round" /></svg>}
      </span>
      <span className="hidden text-ink-400 sm:inline">Section {n} ·</span>{label}
      <span className={cx('rounded-full px-1.5 text-[11.5px] tabular-nums', on ? 'bg-brand-50 text-brand-700' : 'bg-ink-100 text-ink-500')}>{done}/{total}</span>
    </button>
  );
}

/** Demo-only: lets a presenter trigger what the face/audio detectors would report. Clearly labelled. */
function DemoDetector({ onScene, log }: { onScene: (s: 'normal' | 'two' | 'empty' | 'away' | 'talking') => void; log: (t: EventType, d?: number, sim?: boolean) => void }) {
  const fire = (scene: 'two' | 'empty' | 'away' | 'talking', t: EventType, d: number) => {
    onScene(scene);
    log(t, d, true);
    window.setTimeout(() => onScene('normal'), 4000);
  };
  return (
    <div className="rounded-xl bg-violet-50 p-3.5 ring-1 ring-violet-200">
      <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-violet-900"><FlaskConical size={14} />Demo: simulate detector output</p>
      <p className="mt-1 text-[11.5px] text-violet-700">The camera is unavailable here, so these buttons stand in for the face and audio detectors. Events are stored as simulated.</p>
      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        {([['No face', 'empty', 'no_face', 8], ['Two faces', 'two', 'multiple_faces', 3], ['Look away', 'away', 'looking_away', 9], ['Voice', 'talking', 'voice', 6]] as const).map(([l, sc, t, d]) => (
          <button key={l} onClick={() => fire(sc, t, d)} className="rounded-md bg-white px-2 py-1.5 text-[12px] font-medium text-violet-800 ring-1 ring-violet-200 hover:bg-violet-100">{l}</button>
        ))}
      </div>
    </div>
  );
}
