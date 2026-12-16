import { AnimatePresence, motion } from 'framer-motion';
import { Bell, BellOff, MessageSquare, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { actions, useStore } from '../lib/store';
import { EVENT_META } from '../lib/risk';
import type { Severity } from '../lib/types';
import { cx, fmtTime } from './ui';

/**
 * Proctor notifications: one card for EVERY new proctoring event and every
 * learner message, on every proctor page, with a sound. Nothing is throttled
 * or dropped; when many arrive at once the tray stacks them and counts the rest.
 */
interface Note { id: string; attemptId: string; title: string; who: string; at: number; severity: Severity | 'message'; simulated: boolean; live: boolean }

// Module scope so moving between proctor pages neither re-announces old items nor misses new ones.
let seen: Set<string> | null = null;
let soundOn = true;
let lastSound = 0;

function beep(sev: Note['severity']) {
  if (!soundOn || Date.now() - lastSound < 700) return; // one sound per burst; every card still appears
  lastSound = Date.now();
  try {
    const ctx = new AudioContext();
    const tones = sev === 'critical' ? [988, 740, 988] : sev === 'message' ? [660, 880] : [880, 1175];
    tones.forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.14;
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.14, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + 0.14);
    });
    window.setTimeout(() => ctx.close(), 800);
  } catch { /* audio blocked until the proctor interacts with the page */ }
}

function osNotify(n: Note) {
  // Desktop notification when the proctor is in another tab (works on the deployed portal; ignored in sandboxed previews).
  try {
    if (document.visibilityState === 'visible' || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    new Notification(`${n.title} · ${n.who}`, { tag: n.id, body: fmtTime(n.at) });
  } catch { /* not allowed */ }
}

const BAR: Record<Note['severity'], string> = { critical: 'bg-red-600', high: 'bg-orange-500', medium: 'bg-amber-400', low: 'bg-slate-400', message: 'bg-brand-600' };
const LIFE: Record<Note['severity'], number> = { critical: 15000, high: 10000, medium: 8000, low: 6000, message: 12000 };

export function ProctorNotifier() {
  const s = useStore();
  const [notes, setNotes] = useState<Note[]>([]);
  const [muted, setMuted] = useState(!soundOn);
  const timers = useRef(new Map<string, number>());

  useEffect(() => {
    if (!seen) seen = new Set([...s.events.map((e) => e.id), ...s.messages.map((m) => m.id)]);
    const fresh: Note[] = [];
    for (const e of s.events) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      const a = s.attempts[e.attemptId];
      const u = a && s.users.find((x) => x.id === a.userId);
      if (!a || !u) continue;
      fresh.push({ id: e.id, attemptId: a.id, title: EVENT_META[e.type].label, who: `${u.name} · ${u.candidateId}`, at: e.at, severity: e.severity, simulated: e.simulated, live: a.live });
    }
    for (const m of s.messages) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      if (m.from !== 'learner' || !m.attemptId) continue;
      fresh.push({ id: m.id, attemptId: m.attemptId, title: `Message: “${m.text.slice(0, 70)}${m.text.length > 70 ? '…' : ''}”`, who: m.fromName, at: m.at, severity: 'message', simulated: !s.attempts[m.attemptId]?.live, live: !!s.attempts[m.attemptId]?.live });
    }
    if (!fresh.length) return;
    const top = fresh.find((n) => n.severity === 'critical') ?? fresh.find((n) => n.severity === 'message') ?? fresh[0];
    beep(top.severity);
    fresh.forEach(osNotify);
    setNotes((cur) => [...fresh.reverse(), ...cur].slice(0, 60));
    fresh.forEach((n) => timers.current.set(n.id, window.setTimeout(() => dismiss(n.id), LIFE[n.severity])));
  }, [s.events, s.messages]); // eslint-disable-line

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const dismiss = (id: string) => { setNotes((cur) => cur.filter((n) => n.id !== id)); timers.current.delete(id); };
  const open = (n: Note) => {
    const a = s.attempts[n.attemptId];
    dismiss(n.id);
    if (a) actions.navigate({ name: a.status === 'submitted' || a.status === 'terminated' ? 'proctor-review' : 'proctor-monitor', attemptId: a.id });
  };
  const toggleSound = () => {
    soundOn = !soundOn; setMuted(!soundOn);
    try { if (soundOn && typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission(); } catch { /* */ }
  };


  return (
    <div className="pointer-events-none fixed right-4 top-[96px] z-[70] flex w-[min(360px,calc(100vw-32px))] flex-col items-end gap-2">
      <div className="pointer-events-auto flex items-center gap-1.5">
        {notes.length > 1 && <button onClick={() => setNotes([])} className="rounded-full bg-navy-900/90 px-2.5 py-1 text-[11.5px] font-medium text-white shadow hover:bg-navy-800">{notes.length > 3 ? `${notes.length - 3} more · ` : ''}Clear {notes.length}</button>}
        <button onClick={toggleSound} title={muted ? 'Turn alert sound on' : 'Mute alert sound'} aria-label={muted ? 'Turn alert sound on' : 'Mute alert sound'}
          className="grid h-7 w-7 place-items-center rounded-full bg-navy-900/90 text-white shadow hover:bg-navy-800">{muted ? <BellOff size={13} /> : <Bell size={13} />}</button>
      </div>
      <div className="flex w-full flex-col gap-2 p-1">
      <AnimatePresence initial={false}>
        {notes.slice(0, 3).map((n) => (
          <motion.div key={n.id} layout initial={{ opacity: 0, x: 60, scale: 0.96 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: 60 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className={cx('pointer-events-auto relative flex w-full shrink-0 overflow-hidden rounded-xl bg-white shadow-lift ring-1', n.severity === 'critical' ? 'ring-red-300' : 'ring-ink-200')}>
            <span className={cx('w-1.5 shrink-0', BAR[n.severity], n.severity === 'critical' && 'animate-pulse')} />
            <button onClick={() => open(n)} className="min-w-0 flex-1 px-3 py-2.5 text-left hover:bg-ink-50">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase-none text-ink-500">
                {n.severity === 'message' ? <><MessageSquare size={12} className="text-brand-600" />Learner message</> : <span className="capitalize">{n.severity} alert</span>}
                <span className="font-normal">· {fmtTime(n.at)}</span>
                {n.simulated ? <span className="rounded bg-violet-50 px-1 text-[10px] font-medium text-violet-700">Simulated</span> : n.live && <span className="rounded bg-emerald-50 px-1 text-[10px] font-semibold text-emerald-700">Live learner</span>}
              </p>
              <p className="mt-0.5 truncate text-[13.5px] font-semibold text-ink-900">{n.title}</p>
              <p className="truncate text-[12px] text-ink-500">{n.who} · <span className="font-medium text-brand-600">Open</span></p>
            </button>
            <button onClick={() => dismiss(n.id)} className="self-start p-2 text-ink-400 hover:text-ink-700" aria-label="Dismiss"><X size={14} /></button>
          </motion.div>
        ))}
      </AnimatePresence>
      </div>
    </div>
  );
}
