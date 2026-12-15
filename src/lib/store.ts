import { AUTO_REPLY_MS, SIM_QUESTIONS, answerFor } from './replies';
import { useSyncExternalStore } from 'react';
import type {
  Attempt, AuditEntry, ChatMessage, Decision, EventType, Exam, ProctorEvent, Question, Role, RiskWeights, SnapshotSpec, User,
} from './types';
import { buildSeed, sameSet, sceneFor, shuffle, rng, DEMO, type SeedState } from '../data/seed';
import { DEFAULT_WEIGHTS, EVENT_META, riskLevel, riskScore } from './risk';

/* ------------------------------------------------------------------------ *
 * DEMO BACKEND
 * Everything below emulates what the Supabase SQL functions do in production
 * (see supabase/migrations/001_schema.sql). In Demo mode it runs in the
 * browser, which is NOT secure — it exists so the product can be explored
 * without a backend. Production never trusts these client-side checks.
 * ------------------------------------------------------------------------ */

export type Route =
  | { name: 'home' }
  | { name: 'login' }
  | { name: 'learner-home' }
  | { name: 'precheck'; attemptId: string }
  | { name: 'exam'; attemptId: string }
  | { name: 'learner-done'; attemptId: string }
  | { name: 'proctor-live' }
  | { name: 'proctor-monitor'; attemptId: string }
  | { name: 'proctor-queue' }
  | { name: 'proctor-review'; attemptId: string }
  | { name: 'admin'; tab: AdminTab };

export type AdminTab = 'overview' | 'exams' | 'questions' | 'learners' | 'proctors' | 'reports' | 'settings' | 'audit';

export interface Toast { id: string; tone: 'info' | 'success' | 'warning' | 'danger'; title: string; body?: string }

export interface State extends SeedState {
  weights: RiskWeights;
  currentUserId: string | null;
  route: Route;
  toasts: Toast[];
  savedAt: number;
  now: number;
}

const KEY = 'techademy-demo-v2'; // bump when the seed changes so saved demos pick it up
const TAB = Math.random().toString(36).slice(2);

function load(): State {
  const fresh = (): State => ({ ...buildSeed(), weights: DEFAULT_WEIGHTS, currentUserId: null, route: { name: 'home' }, toasts: [], savedAt: Date.now(), now: Date.now() });
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as State;
      // The live exam is seeded relative to "now"; a stale save (> 2 h) is reseeded.
      if (Date.now() - s.savedAt < 2 * 3600_000) {
        const session = sessionStorage.getItem(KEY + '-session');
        const sess = session ? JSON.parse(session) : null;
        return { ...s, toasts: [], now: Date.now(), currentUserId: sess?.uid ?? null, route: sess?.route ?? { name: 'home' } };
      }
    }
  } catch { /* storage unavailable: run in memory */ }
  return fresh();
}

let state: State = load();
const listeners = new Set<() => void>();
let saveTimer: number | undefined;

function persist() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    try {
      const { toasts: _t, currentUserId, route, ...rest } = state;
      localStorage.setItem(KEY, JSON.stringify({ ...rest, savedAt: Date.now(), currentUserId: null, route: { name: 'login' }, toasts: [] }));
      sessionStorage.setItem(KEY + '-session', JSON.stringify({ uid: currentUserId, route }));
      localStorage.setItem(KEY + '-ping', TAB + ':' + Date.now());
    } catch { /* ignore */ }
  }, 250);
}

function set(fn: (s: State) => Partial<State>) {
  state = { ...state, ...fn(state) };
  listeners.forEach((l) => l());
  persist();
}

export function getState() { return state; }
export function useStore(): State {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
}

/* ---- cross-tab sync: a learner tab and a proctor tab see each other ------ */
function mergeById<T extends { id: string }>(a: T[], b: T[]): T[] {
  const m = new Map(a.map((x) => [x.id, x]));
  b.forEach((x) => m.set(x.id, { ...m.get(x.id), ...x }));
  return [...m.values()];
}
try {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY + '-ping' || !e.newValue || e.newValue.startsWith(TAB)) return;
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const remote = JSON.parse(raw) as State;
    const attempts = { ...state.attempts };
    for (const [k, v] of Object.entries(remote.attempts)) {
      const mine = attempts[k];
      if (!mine || (v.lastActivityAt ?? 0) >= (mine.lastActivityAt ?? 0) || v.live) attempts[k] = v;
    }
    state = {
      ...state, attempts, exams: remote.exams, users: remote.users, questions: remote.questions, weights: remote.weights,
      events: mergeById(state.events, remote.events), messages: mergeById(state.messages, remote.messages), audit: mergeById(state.audit, remote.audit),
    };
    listeners.forEach((l) => l());
  });
} catch { /* ignore */ }

/* ------------------------------------------------------------------------ */
const uid = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const me = (s: State = state): User | undefined => s.users.find((u) => u.id === s.currentUserId);
export const examOf = (a: Attempt, s: State = state) => s.exams.find((e) => e.id === a.examId)!;
export const userOf = (a: Attempt, s: State = state) => s.users.find((u) => u.id === a.userId)!;
export const eventsOf = (attemptId: string, s: State = state) => s.events.filter((e) => e.attemptId === attemptId);
export const attemptRisk = (a: Attempt, s: State = state) => {
  const score = riskScore(eventsOf(a.id, s), s.weights);
  return { score, level: riskLevel(score, s.weights) };
};

/** Server-authoritative remaining time (production: computed in SQL from server timestamps). */
export function remainingSec(a: Attempt, exam: Exam, now = Date.now()) {
  if (!a.startedAt) return exam.durationMin * 60;
  const paused = a.pausedMs + (a.pausedAt ? now - a.pausedAt : 0);
  const used = (now - a.startedAt - paused) / 1000;
  return Math.max(0, Math.round(exam.durationMin * 60 + a.extraSec - used));
}

function audit(action: string, target: string, detail?: string): AuditEntry {
  const u = me();
  return { id: uid('au'), at: Date.now(), actor: u?.name ?? 'System', role: u?.role ?? 'system', action, target, detail };
}

export function toast(t: Omit<Toast, 'id'>) {
  const id = uid('t');
  set((s) => ({ toasts: [...s.toasts.slice(-3), { ...t, id }] }));
  window.setTimeout(() => set((s) => ({ toasts: s.toasts.filter((x) => x.id !== id) })), 4200);
}

function patchAttempt(id: string, p: Partial<Attempt> | ((a: Attempt) => Partial<Attempt>)) {
  set((s) => {
    const a = s.attempts[id];
    if (!a) return {};
    const patch = typeof p === 'function' ? p(a) : p;
    return { attempts: { ...s.attempts, [id]: { ...a, ...patch } } };
  });
}

function grade(a: Attempt, s: State) {
  let got = 0, total = 0;
  for (const q of a.questionOrder) {
    const m = s.questions.find((x) => x.id === q)?.marks ?? 1;
    total += m;
    if (sameSet(a.answers[q], s.answerKey[q])) got += m;
  }
  return total ? Math.round((got / total) * 100) : 0;
}

/* ------------------------------- actions -------------------------------- */
export const actions = {
  navigate(route: Route) {
    set(() => ({ route }));
    try { window.scrollTo({ top: 0 }); } catch { /* */ }
  },

  /** Learner: email + exam code. Staff: company account (Google SSO in production). */
  login(role: Role, email: string, code?: string): string | null {
    const e = email.trim().toLowerCase();
    const u = state.users.find((x) => x.email.toLowerCase() === e && x.role === role);
    if (!u) return role === 'learner' ? 'No registered learner with that email.' : 'This account is not registered as ' + role + '.';
    if (role === 'learner' && code?.trim().toUpperCase() !== DEMO.examCode) return 'The exam code is not valid for this learner.';
    const route: Route = role === 'learner' ? { name: 'learner-home' } : role === 'proctor' ? { name: 'proctor-live' } : { name: 'admin', tab: 'overview' };
    set((s) => ({ currentUserId: u.id, route, audit: [...s.audit, { id: uid('au'), at: Date.now(), actor: u.name, role: u.role, action: 'auth.sign_in', target: u.email }] }));
    return null;
  },
  logout() { set(() => ({ currentUserId: null, route: { name: 'home' } })); },

  setIdentity(attemptId: string, status: Attempt['identity']['status'], capturedUrl: string | undefined, simulated: boolean) {
    patchAttempt(attemptId, { identity: { status, capturedUrl, simulated } });
    if (status === 'mismatch') actions.logEvent(attemptId, 'identity_mismatch', 0, simulated, capturedUrl);
  },

  /** Server: start_attempt(). Checks window, assigns a per-learner shuffled paper, stamps server time. */
  startAttempt(attemptId: string): string | null {
    const a = state.attempts[attemptId];
    const exam = examOf(a);
    if (exam.status !== 'live') return 'This exam is not open.';
    if (a.status === 'submitted' || a.status === 'terminated') return 'This attempt is already closed.';
    if (a.status === 'in_progress' || a.status === 'disconnected') {
      patchAttempt(attemptId, { status: 'in_progress', lastActivity: 'Reconnected', lastActivityAt: Date.now() });
      set((s) => ({ audit: [...s.audit, audit('attempt.resume', attemptId)] }));
      return null;
    }
    const order = exam.shuffle ? shuffle(exam.questionIds, rng(Date.now() % 1e6)) : exam.questionIds.slice();
    patchAttempt(attemptId, { status: 'in_progress', startedAt: Date.now(), questionOrder: order, currentIndex: 0, camera: 'on', mic: exam.rules.microphone ? 'on' : 'off', lastActivity: 'Started exam', lastActivityAt: Date.now() });
    set((s) => ({ audit: [...s.audit, audit('attempt.start', attemptId)] }));
    return null;
  },

  /** Server: save_answer(). Rejected after time is up. */
  saveAnswer(attemptId: string, qid: string, opts: string[]) {
    const a = state.attempts[attemptId];
    if (a.status !== 'in_progress' || a.pausedAt) return;
    if (remainingSec(a, examOf(a)) <= 0) return;
    const idx = a.questionOrder.indexOf(qid);
    patchAttempt(attemptId, (x) => ({ answers: { ...x.answers, [qid]: opts }, lastActivity: `Answering question ${idx + 1}`, lastActivityAt: Date.now() }));
  },
  setIndex(attemptId: string, i: number) {
    patchAttempt(attemptId, { currentIndex: i, lastActivity: `Viewing question ${i + 1}`, lastActivityAt: Date.now() });
  },
  toggleMark(attemptId: string, qid: string) {
    patchAttempt(attemptId, (a) => ({ marked: a.marked.includes(qid) ? a.marked.filter((x) => x !== qid) : [...a.marked, qid] }));
  },

  /** Server: submit_attempt(). Grades against the key the client never receives. */
  submitAttempt(attemptId: string, reason: 'learner' | 'timeout' | 'auto_rules' | 'proctor', detail?: string) {
    const a = state.attempts[attemptId];
    if (!a || a.status === 'submitted' || a.status === 'terminated') return;
    set((s) => {
      const score = grade(a, s);
      const terminated = reason === 'proctor';
      return {
        attempts: { ...s.attempts, [attemptId]: { ...a, status: terminated ? 'terminated' : 'submitted', submittedAt: Date.now(), score, pausedAt: undefined, terminationReason: detail, lastActivity: terminated ? 'Ended by proctor' : reason === 'timeout' ? 'Auto-submitted (time up)' : reason === 'auto_rules' ? 'Auto-submitted (rules)' : 'Exam submitted', lastActivityAt: Date.now() } },
        audit: [...s.audit, audit(terminated ? 'attempt.terminate' : 'attempt.submit', attemptId, detail ?? reason)],
      };
    });
  },

  /** Logs a proctoring event. `simulated` marks events produced by the demo simulator rather than a real detector. */
  logEvent(attemptId: string, type: EventType, durationSec: number, simulated: boolean, dataUrl?: string) {
    const a = state.attempts[attemptId];
    if (!a) return;
    const ev: ProctorEvent = {
      id: uid('ev'), attemptId, type, at: Date.now(), durationSec, severity: EVENT_META[type].severity, simulated, reviewed: false,
      snapshot: { scene: sceneFor(type), hue: a.hue, dataUrl },
    };
    const face: Attempt['face'] = type === 'multiple_faces' ? 'multiple' : type === 'no_face' ? 'none' : type === 'looking_away' ? 'away' : a.face;
    set((s) => ({ events: [...s.events, ev] }));
    patchAttempt(attemptId, { face, lastActivity: EVENT_META[type].label, lastActivityAt: Date.now(), ...(type === 'camera_off' ? { camera: 'off' } : {}), ...(type === 'mic_off' ? { mic: 'off' } : {}) });

    // exam rule: auto-submit after N tab switches
    const exam = examOf(a);
    if (type === 'tab_switch' && exam.rules.tabSwitchLimit > 0) {
      const n = eventsOf(attemptId).filter((e) => e.type === 'tab_switch').length;
      if (n >= exam.rules.tabSwitchLimit && a.status === 'in_progress') actions.submitAttempt(attemptId, 'auto_rules', `${n} tab switches (limit ${exam.rules.tabSwitchLimit})`);
    }
  },
  setDevice(attemptId: string, p: Partial<Pick<Attempt, 'camera' | 'mic' | 'face'>>) {
    const a = state.attempts[attemptId];
    if (!a) return;
    if (Object.entries(p).every(([k, v]) => (a as unknown as Record<string, unknown>)[k] === v)) return;
    patchAttempt(attemptId, p);
  },
  setLiveSnap(attemptId: string, dataUrl: string) {
    patchAttempt(attemptId, { liveSnap: dataUrl, liveSnapAt: Date.now() });
  },
  setConnection(attemptId: string, online: boolean) {
    const a = state.attempts[attemptId];
    if (!a || a.status === 'submitted' || a.status === 'terminated' || a.status === 'not_started') return;
    patchAttempt(attemptId, { status: online ? 'in_progress' : 'disconnected', lastActivity: online ? 'Reconnected' : 'Connection lost', lastActivityAt: Date.now() });
  },

  sendMessage(m: Omit<ChatMessage, 'id' | 'at' | 'readByLearner' | 'readByProctor'>) {
    const msg: ChatMessage = { ...m, id: uid('m'), at: Date.now(), readByLearner: m.from === 'learner', readByProctor: m.from !== 'learner' };
    set((s) => ({ messages: [...s.messages, msg], audit: m.from === 'learner' ? s.audit : [...s.audit, audit(m.kind === 'announcement' ? 'announcement.send' : m.kind === 'warning' ? 'warning.send' : 'message.send', m.attemptId ?? m.examId, m.text)] }));
    return msg.id;
  },
  /** Demo: an automatic proctor reply to one learner message. */
  autoReply({ to, fromName, text, ai }: { to: ChatMessage; fromName: string; text: string; ai: boolean }) {
    if (state.messages.some((x) => x.inReplyTo === to.id)) return;
    const msg: ChatMessage = { id: uid('m'), examId: to.examId, attemptId: to.attemptId, from: 'proctor', fromName, kind: 'message', text, at: Date.now(), readByLearner: false, readByProctor: true, auto: true, ai, inReplyTo: to.id };
    set((s) => ({ messages: [...s.messages, msg] }));
  },
  markRead(ids: string[], who: 'learner' | 'proctor') {
    const key = who === 'learner' ? 'readByLearner' : 'readByProctor';
    if (!state.messages.some((m) => ids.includes(m.id) && !m[key])) return;
    set((s) => ({ messages: s.messages.map((m) => (ids.includes(m.id) ? { ...m, [key]: true } : m)) }));
  },
  ack(id: string) { set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, acked: true, readByLearner: true } : m)) })); },

  reviewEvent(id: string, reviewed = true) {
    set((s) => ({ events: s.events.map((e) => (e.id === id ? { ...e, reviewed } : e)), audit: [...s.audit, audit('event.review', id)] }));
  },
  reviewAllFor(attemptId: string) {
    set((s) => ({ events: s.events.map((e) => (e.attemptId === attemptId ? { ...e, reviewed: true } : e)), audit: [...s.audit, audit('event.review_all', attemptId)] }));
  },
  flag(attemptId: string, flagged: boolean) {
    patchAttempt(attemptId, { flagged });
    set((s) => ({ audit: [...s.audit, audit(flagged ? 'attempt.flag' : 'attempt.unflag', attemptId)] }));
  },
  addNote(attemptId: string, text: string) {
    const u = me();
    patchAttempt(attemptId, (a) => ({ notes: [...a.notes, { by: u?.name ?? 'Proctor', at: Date.now(), text }] }));
    set((s) => ({ audit: [...s.audit, audit('note.add', attemptId)] }));
  },
  pause(attemptId: string, on: boolean) {
    patchAttempt(attemptId, (a) => on ? { pausedAt: Date.now(), lastActivity: 'Timer paused by proctor' } : { pausedAt: undefined, pausedMs: a.pausedMs + (a.pausedAt ? Date.now() - a.pausedAt : 0), lastActivity: 'Timer resumed' });
    set((s) => ({ audit: [...s.audit, audit(on ? 'attempt.pause' : 'attempt.resume_timer', attemptId)] }));
  },
  extraTime(attemptId: string, minutes: number) {
    patchAttempt(attemptId, (a) => ({ extraSec: a.extraSec + minutes * 60 }));
    set((s) => ({ audit: [...s.audit, audit('attempt.extra_time', attemptId, `+${minutes} min`)] }));
  },

  /** Every decision is stored with proctor identity + timestamp, and audited. */
  decide(attemptId: string, value: Decision, reason: string, note: string) {
    const u = me();
    patchAttempt(attemptId, { decision: { value, reason, note, by: u?.name ?? 'Proctor', at: Date.now() } });
    set((s) => ({ audit: [...s.audit, audit('decision.' + value, attemptId, reason)] }));
  },

  saveExam(e: Exam) {
    set((s) => ({ exams: s.exams.some((x) => x.id === e.id) ? s.exams.map((x) => (x.id === e.id ? e : x)) : [...s.exams, e], audit: [...s.audit, audit('exam.save', e.id, e.title)] }));
  },
  deleteExam(id: string) {
    set((s) => ({ exams: s.exams.filter((x) => x.id !== id), audit: [...s.audit, audit('exam.delete', id)] }));
  },
  releaseResults(examId: string, released: boolean) {
    set((s) => ({ exams: s.exams.map((x) => (x.id === examId ? { ...x, resultsReleased: released } : x)), audit: [...s.audit, audit(released ? 'results.release' : 'results.withdraw', examId)] }));
  },
  saveQuestion(q: Question, key: string[]) {
    set((s) => ({
      questions: s.questions.some((x) => x.id === q.id) ? s.questions.map((x) => (x.id === q.id ? q : x)) : [...s.questions, q],
      answerKey: { ...s.answerKey, [q.id]: key }, audit: [...s.audit, audit('question.save', q.id)],
    }));
  },
  addUser(u: User) {
    set((s) => ({ users: [...s.users, u], audit: [...s.audit, audit('user.create', u.email, u.role)] }));
  },
  setWeights(w: RiskWeights) { set((s) => ({ weights: w, audit: [...s.audit, audit('settings.weights', 'risk')] })); },
  resetDemo() {
    try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY + '-session'); } catch { /* */ }
    state = { ...buildSeed(), weights: DEFAULT_WEIGHTS, currentUserId: null, route: { name: 'home' }, toasts: [], savedAt: Date.now(), now: Date.now() };
    listeners.forEach((l) => l());
  },
};

/* ------------------------------------------------------------------------ *
 * SIMULATION ENGINE (demo mode only)
 * Drives the 48 simulated candidates so the live dashboard has realistic
 * movement. Every event it creates is stored with simulated=true and the UI
 * labels it "Simulated".
 * ------------------------------------------------------------------------ */
const R = Math.random;
const SIM_POOLS: Record<string, EventType[]> = {
  clean: ['looking_away', 'inactivity'],
  nervous: ['looking_away', 'no_face', 'fullscreen_exit', 'network_lost', 'voice', 'tab_switch'],
  suspect: ['tab_switch', 'multiple_faces', 'voice', 'no_face', 'looking_away', 'copy_paste', 'camera_off', 'mic_off'],
};
const RATE = { clean: 0.004, nervous: 0.016, suspect: 0.035 };

function simTick() {
  const s = state;
  const now = Date.now();
  const attempts = { ...s.attempts };
  const newEvents: ProctorEvent[] = [];
  let changed = false;
  for (const a of Object.values(s.attempts)) {
    if (a.live || a.examId !== 'EX-2412') continue;
    const prof = s.profiles[a.id] ?? 'clean';
    let next: Attempt = a;
    if (a.status === 'disconnected') {
      if (R() < 0.03) next = { ...a, status: 'in_progress', camera: 'on', lastActivity: 'Reconnected', lastActivityAt: now };
    } else if (a.status === 'in_progress' && !a.pausedAt) {
      const answered = Object.keys(a.answers).length;
      if (R() < 0.12 && answered < a.questionOrder.length) {
        const q = a.questionOrder[answered];
        const key = s.answerKey[q] ?? ['A'];
        const ans = R() < 0.7 ? key.slice() : ['A', 'B', 'C', 'D'].filter((x) => !key.includes(x)).slice(0, key.length);
        next = { ...a, answers: { ...a.answers, [q]: ans }, currentIndex: Math.min(answered + 1, a.questionOrder.length - 1), lastActivity: `Answering question ${answered + 2 > a.questionOrder.length ? a.questionOrder.length : answered + 2}`, lastActivityAt: now, face: 'ok' };
      } else if (answered >= a.questionOrder.length && R() < 0.05) {
        next = { ...a, status: 'submitted', submittedAt: now, score: grade(a, s), lastActivity: 'Exam submitted', lastActivityAt: now };
      } else if (a.face !== 'ok' && R() < 0.3) {
        next = { ...a, face: 'ok', camera: 'on', mic: 'on' };
      } else if (R() < 0.004) {
        next = { ...a, status: 'disconnected', lastActivity: 'Connection lost', lastActivityAt: now };
        newEvents.push(simEvent(a, 'network_lost', now));
      }
      if (next.status === 'in_progress' && R() < RATE[prof]) {
        const t = SIM_POOLS[prof][Math.floor(R() * SIM_POOLS[prof].length)];
        newEvents.push(simEvent(a, t, now));
        next = { ...next, face: t === 'multiple_faces' ? 'multiple' : t === 'no_face' ? 'none' : t === 'looking_away' ? 'away' : next.face, camera: t === 'camera_off' ? 'off' : next.camera, mic: t === 'mic_off' ? 'off' : next.mic, lastActivity: EVENT_META[t].label, lastActivityAt: now };
      }
    }
    if (next !== a) { attempts[a.id] = next; changed = true; }
  }
  // occasionally a simulated learner asks the proctor something
  if (R() < 0.01) {
    const pool = Object.values(attempts).filter((a) => !a.live && a.status === 'in_progress' && a.examId === 'EX-2412');
    const a = pool[Math.floor(R() * pool.length)];
    if (a) {
      const texts = SIM_QUESTIONS;
      const u = s.users.find((x) => x.id === a.userId)!;
      set((st) => ({ messages: [...st.messages, { id: uid('m'), examId: a.examId, attemptId: a.id, from: 'learner', fromName: u.name, kind: 'message', text: texts[Math.floor(R() * texts.length)], at: now, readByLearner: true, readByProctor: false }] }));
    }
  }
  // demo proctor: answers EVERY learner message nobody has replied to, unless a signed-in proctor has opened it.
  // (A real learner's own tab answers within seconds, with Claude where available; this is the fallback.)
  const replies: ChatMessage[] = [];
  const autoAnswered = new Set(s.messages.filter((m) => m.inReplyTo).map((m) => m.inReplyTo));
  const humanReplyAt = new Map<string, number>(); // latest reply typed by a person, per attempt
  for (const m of s.messages) if (m.attemptId && m.from === 'proctor' && !m.auto && m.kind !== 'announcement') humanReplyAt.set(m.attemptId, Math.max(humanReplyAt.get(m.attemptId) ?? 0, m.at));
  for (const m of s.messages) {
    if (m.from !== 'learner' || !m.attemptId || m.readByProctor || autoAnswered.has(m.id)) continue;
    if ((humanReplyAt.get(m.attemptId) ?? 0) > m.at) continue;
    const a = s.attempts[m.attemptId];
    if (!a || a.status !== 'in_progress') continue;
    if (now - m.at < (a.live ? AUTO_REPLY_MS.live : AUTO_REPLY_MS.simulated)) continue;
    const exam = s.exams.find((e) => e.id === a.examId);
    const proctor = s.users.find((u) => u.id === exam?.proctorIds[0]);
    replies.push({ id: uid('m'), examId: a.examId, attemptId: a.id, from: 'proctor', fromName: proctor?.name ?? 'Proctor', kind: 'message', text: answerFor(m.text), at: now + replies.length, readByLearner: false, readByProctor: true, auto: true, inReplyTo: m.id });
  }
  if (replies.length) set((st) => ({ messages: [...st.messages, ...replies] }));
  if (changed || newEvents.length) set((st) => ({ attempts: { ...st.attempts, ...pickChanged(attempts, st.attempts, s.attempts) }, events: [...st.events, ...newEvents] }));
}

function pickChanged(next: Record<string, Attempt>, current: Record<string, Attempt>, base: Record<string, Attempt>) {
  const out: Record<string, Attempt> = {};
  for (const k of Object.keys(next)) if (next[k] !== base[k] && current[k] === base[k]) out[k] = next[k];
  return out;
}

function simEvent(a: Attempt, type: EventType, at: number): ProctorEvent {
  const dur = type === 'no_face' ? 4 + Math.floor(R() * 20) : type === 'looking_away' ? 6 + Math.floor(R() * 12) : type === 'voice' ? 5 + Math.floor(R() * 10) : type === 'network_lost' ? 10 + Math.floor(R() * 30) : type === 'camera_off' ? 10 + Math.floor(R() * 20) : 0;
  const snap: SnapshotSpec = { scene: sceneFor(type), hue: a.hue };
  return { id: uid('ev'), attemptId: a.id, type, at, durationSec: dur, severity: EVENT_META[type].severity, simulated: true, reviewed: false, snapshot: snap };
}

// Only one tab drives the simulation (a simple lease in localStorage).
function isLeader() {
  try {
    const raw = localStorage.getItem(KEY + '-leader');
    const [id, ts] = (raw ?? '').split(':');
    if (!raw || id === TAB || Date.now() - Number(ts) > 6000) {
      localStorage.setItem(KEY + '-leader', TAB + ':' + Date.now());
      return true;
    }
    return false;
  } catch { return true; }
}

window.setInterval(() => {
  if (isLeader()) simTick();
  set(() => ({ now: Date.now() }));
}, 2500);
