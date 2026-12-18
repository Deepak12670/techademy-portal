import { AUTO_REPLY_MS, SIM_QUESTIONS, answerFor } from './replies';
import { useSyncExternalStore } from 'react';
import type {
  AnswerMark, Attempt, AuditEntry, ChatMessage, Decision, EventType, Exam, ExamPlan, KeyExtra, ProctorEvent, Question, Role, RiskWeights, SnapshotSpec, User,
} from './types';
import { codingLast, codingMarks, isAnswered, objectiveCorrect, outputsMatch } from '../../shared/grading';
import { browserCanRun, runInBrowser } from './runner';
import { SOLUTIONS, buildSeed, sameSet, sceneFor, shuffle, rng, type SeedState } from '../data/seed';
import { DEFAULT_WEIGHTS, EVENT_META, isWarningType, riskLevel, riskScore } from './risk';
import { BACKEND_MODE } from './backend';
import * as Remote from './remote';

/* ------------------------------------------------------------------------ *
 * APP STATE
 * Two backends behind one set of actions:
 *  - supabase (VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY set): data lives in
 *    Supabase. Actions update the screen at once and call the database, whose
 *    functions and row level security decide what really happens
 *    (supabase/migrations). Realtime keeps every laptop in step.
 *  - demo (no env vars): an in-browser emulation of the same functions with
 *    48 simulated candidates, for the stand-alone preview. NOT secure, and
 *    labelled as a demo throughout the UI.
 * ------------------------------------------------------------------------ */
export const REMOTE = BACKEND_MODE === 'supabase';

export type BatchTab = 'exams' | 'plan' | 'rules' | 'upload' | 'questions';
export type Route =
  | { name: 'home' }
  | { name: 'login' }
  | { name: 'change-password' }
  | { name: 'learner-home' }
  | { name: 'precheck'; attemptId: string }
  | { name: 'exam'; attemptId: string }
  | { name: 'learner-done'; attemptId: string }
  | { name: 'proctor-live' }
  | { name: 'proctor-monitor'; attemptId: string }
  | { name: 'proctor-queue' }
  | { name: 'proctor-review'; attemptId: string }
  | { name: 'proctor-questions' }
  | { name: 'proctor-batches' }
  | { name: 'proctor-batch'; batch: string; tab?: BatchTab; examId?: string }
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
  /** demo only: passwords of demo accounts (Supabase Auth holds real ones) */
  demoPasswords: Record<string, string>;
  /** supabase mode: first load after sign-in still running */
  loading?: boolean;
  /** demo only: when each shared collection / attempt last changed in this tab, so tabs keep the newest copy */
  revs?: Record<string, number>;
}

/** Demo accounts all start with this password. */
export const DEMO_PASSWORD = 'Demo@2026';

const KEY = 'techademy-demo-v6'; // bump when the seed changes so saved demos pick it up
const TAB = Math.random().toString(36).slice(2);

const emptyState = (): State => ({
  users: [], questions: [], answerKey: {}, keyExtra: {}, exams: [], attempts: {}, events: [], messages: [], audit: [], profiles: {}, liveExamStartedAt: 0,
  weights: DEFAULT_WEIGHTS, currentUserId: null, route: { name: 'home' }, toasts: [], savedAt: Date.now(), now: Date.now(), demoPasswords: {},
});

function load(): State {
  const fresh = (): State => ({ ...buildSeed(), weights: DEFAULT_WEIGHTS, currentUserId: null, route: { name: 'home' }, toasts: [], savedAt: Date.now(), now: Date.now(), demoPasswords: {} });
  if (REMOTE) {
    // nothing is kept in the browser; the session (Supabase Auth) is restored below
    let route: Route = { name: 'home' };
    try { route = JSON.parse(sessionStorage.getItem(KEY + '-route') ?? 'null') ?? route; } catch { /* */ }
    return { ...emptyState(), route: route.name === 'home' ? route : { name: 'login' }, loading: route.name !== 'home' };
  }
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as State;
      // The live exam is seeded relative to "now"; a stale save (> 2 h) is reseeded.
      if (Date.now() - s.savedAt < 2 * 3600_000) {
        const session = sessionStorage.getItem(KEY + '-session');
        const sess = session ? JSON.parse(session) : null;
        return { ...s, demoPasswords: s.demoPasswords ?? {}, toasts: [], now: Date.now(), currentUserId: sess?.uid ?? null, route: sess?.route ?? { name: 'home' } };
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
    if (REMOTE) { try { sessionStorage.setItem(KEY + '-route', JSON.stringify(state.route)); } catch { /* */ } return; }
    try {
      const { toasts: _t, currentUserId, route, ...rest } = state;
      localStorage.setItem(KEY, JSON.stringify({ ...rest, savedAt: Date.now(), currentUserId: null, route: { name: 'login' }, toasts: [] }));
      sessionStorage.setItem(KEY + '-session', JSON.stringify({ uid: currentUserId, route }));
      localStorage.setItem(KEY + '-ping', TAB + ':' + Date.now());
    } catch { /* ignore */ }
  }, 250);
}

const SYNCED = ['exams', 'users', 'questions', 'answerKey', 'keyExtra', 'weights', 'demoPasswords'] as const;
function set(fn: (s: State) => Partial<State>) {
  const prev = state;
  const p = fn(state);
  state = { ...state, ...p };
  if (!REMOTE) {
    // stamp what changed, for the cross-tab merge below
    const now = Date.now();
    let revs = state.revs;
    for (const k of SYNCED) if (k in p && p[k] !== prev[k]) revs = { ...revs, [k]: now };
    if (p.attempts && p.attempts !== prev.attempts) for (const [id, a] of Object.entries(p.attempts)) if (a !== prev.attempts[id]) revs = { ...revs, ['a:' + id]: now };
    if (revs !== state.revs) state.revs = revs;
  }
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
if (!REMOTE) try {
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY + '-ping' || !e.newValue || e.newValue.startsWith(TAB)) return;
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const remote = JSON.parse(raw) as State;
    const mineRev = state.revs ?? {}, theirRev = remote.revs ?? {};
    const newer = (k: string) => (theirRev[k] ?? 0) >= (mineRev[k] ?? 0);
    const revs = { ...mineRev };
    const attempts = { ...state.attempts };
    for (const [k, v] of Object.entries(remote.attempts)) {
      if (!attempts[k] || newer('a:' + k)) { attempts[k] = v; if (theirRev['a:' + k]) revs['a:' + k] = theirRev['a:' + k]; }
    }
    const shared: Partial<State> = {};
    for (const k of SYNCED) if (newer(k)) { (shared as Record<string, unknown>)[k] = remote[k]; if (theirRev[k]) revs[k] = theirRev[k]; }
    state = {
      ...state, ...shared, attempts, revs,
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

/**
 * Demo grading (the portal grades in SQL with the same rules): objective questions are marked here;
 * descriptive and coding answers use their stored marks, and leave the score provisional until marked.
 */
function grade(a: Attempt, s: State): { score: number; pending: boolean; marks: Record<string, AnswerMark> } {
  let got = 0, total = 0, pending = false;
  const marks: Record<string, AnswerMark> = { ...(a.marks ?? {}) };
  for (const qid of a.questionOrder) {
    const q = s.questions.find((x) => x.id === qid);
    const m = q?.marks ?? 1;
    total += m;
    const sel = a.answers[qid];
    const ok = q ? objectiveCorrect(q, s.answerKey[qid], sel) : sameSet(sel, s.answerKey[qid]);
    if (ok === null) {
      if (isAnswered(q!.type, sel)) { const aw = marks[qid]?.awarded; if (aw == null) pending = true; else got += Math.min(aw, m); }
    } else if (sel) { marks[qid] = { ...marks[qid], awarded: ok ? m : 0 }; if (ok) got += m; }
  }
  return { score: total ? Math.round((got / total) * 100) : 0, pending, marks };
}
/** Warnings so far (every kind of rule break counts), less those a proctor forgave when allowing a resume. */
export const warningCountOf = (attemptId: string, s: State = state) => eventsOf(attemptId, s).filter((e) => e.warning).length - (s.attempts[attemptId]?.tabOffset ?? 0);

/** One run of a program against one input (and, for tests, the expected output). */
export interface TestResult { input: string; expected: string | null; stdout: string; stderr: string; status: string; statusText?: string; timeMs?: number; passed: boolean | null }
export interface CodeRun { engine?: 'judge0' | 'browser'; results?: TestResult[]; error?: string }
/** Is a code runner (Judge0) configured on the server? Learned from the first run. */
let runner: 'unknown' | 'judge0' | 'none' = REMOTE ? 'unknown' : 'none';
export const codeRunner = () => runner;
/** Does the attempt have a coding answer to run against the hidden tests? */
/** "24 MCQs + 2 coding" when the questions are visible, else "26 questions". */
export function paperSummary(ids: string[], s: State = state) {
  const qs = ids.map((id) => s.questions.find((q) => q.id === id));
  if (qs.some((q) => !q)) return `${ids.length} questions`;
  const code = qs.filter((q) => q!.type === 'coding').length;
  return code ? `${ids.length - code} MCQs + ${code} coding` : `${ids.length} questions`;
}
export const hasCoding = (a: Attempt, s: State = state) => a.questionOrder.some((id) => s.questions.find((q) => q.id === id)?.type === 'coding' && !!a.answers[id]?.[1]?.trim());

async function runLocally(language: string, code: string, tests: { input: string; output: string | null }[]): Promise<CodeRun> {
  const results: TestResult[] = [];
  for (const t of tests) {
    const r = await runInBrowser(language, code, t.input);
    if (r.status === 'unavailable') return { error: r.stderr };
    results.push({ input: t.input, expected: t.output, stdout: r.stdout, stderr: r.stderr, status: r.status, timeMs: r.timeMs, passed: t.output == null ? null : r.status === 'ok' && outputsMatch(r.stdout, t.output) });
    if (r.status === 'timeout') break;
  }
  return { engine: 'browser', results };
}

/* ------------------------------- actions -------------------------------- */
export const actions = {
  navigate(route: Route) {
    set(() => ({ route }));
    try { window.scrollTo({ top: 0 }); } catch { /* */ }
  },

  /** Email + password for every role. The account's role decides where it lands. */
  async login(email: string, password: string): Promise<string | null> {
    if (REMOTE) {
      const r = await Remote.signIn(email, password);
      if (r.error || !r.user) return r.error ?? 'Sign-in failed.';
      await enter(r.user);
      return null;
    }
    const e = email.trim().toLowerCase();
    const u = state.users.find((x) => x.email.toLowerCase() === e);
    if (!u || (state.demoPasswords[u.id] ?? DEMO_PASSWORD) !== password) return 'Email or password is incorrect.';
    set((s) => ({ currentUserId: u.id, route: u.mustChangePassword ? { name: 'change-password' } : homeOf(u.role), audit: [...s.audit, { id: uid('au'), at: Date.now(), actor: u.name, role: u.role, action: 'auth.sign_in', target: u.email }] }));
    return null;
  },
  /** First sign-in (or any time): the user replaces the password the admin set. */
  async changePassword(current: string, next: string): Promise<string | null> {
    const u = me();
    if (!u) return 'Not signed in.';
    if (REMOTE) {
      const check = await Remote.signIn(u.email, current);
      if (check.error) return 'Your current password is incorrect.';
      const err = await Remote.changePassword(next);
      if (err) return err;
    } else {
      if ((state.demoPasswords[u.id] ?? DEMO_PASSWORD) !== current) return 'Your current password is incorrect.';
      set((s) => ({ demoPasswords: { ...s.demoPasswords, [u.id]: next }, audit: [...s.audit, audit('auth.password_change', u.email)] }));
    }
    set((s) => ({ users: s.users.map((x) => (x.id === u.id ? { ...x, mustChangePassword: false } : x)), route: homeOf(u.role) }));
    return null;
  },
  logout() {
    if (REMOTE) void Remote.signOut();
    set(() => ({ currentUserId: null, route: { name: 'home' }, ...(REMOTE ? emptyState() : {}) }));
  },

  setIdentity(attemptId: string, status: Attempt['identity']['status'], capturedUrl: string | undefined, simulated: boolean) {
    patchAttempt(attemptId, { identity: { status, capturedUrl, simulated } });
    if (REMOTE) { void Remote.remote.identity(attemptId, status, capturedUrl); return; }
    if (status === 'mismatch') actions.logEvent(attemptId, 'identity_mismatch', 0, simulated, capturedUrl);
  },
  /** Proctor confirms or rejects the photo taken at check-in. */
  verifyIdentity(attemptId: string, ok: boolean) {
    patchAttempt(attemptId, (a) => ({ identity: { ...a.identity, status: ok ? 'verified' : 'mismatch' } }));
    if (REMOTE) { void Remote.remote.proctorAction(attemptId, ok ? 'identity_verified' : 'identity_mismatch'); return; }
    set((s) => ({ audit: [...s.audit, audit(ok ? 'identity.verified' : 'identity.mismatch', attemptId)] }));
    if (!ok) actions.logEvent(attemptId, 'identity_mismatch', 0, false, state.attempts[attemptId]?.identity.capturedUrl);
  },
  /** Consent is stored per attempt (who, when, which text, browser); the exam cannot start without it. */
  async recordConsent(attemptId: string, version: string, statement: string, ai: boolean): Promise<void> {
    if (REMOTE) { await Remote.remote.recordConsent(attemptId, version, statement, ai); return; }
    set((s) => ({ audit: [...s.audit, audit('consent.accept', attemptId, version + (ai ? ' +ai' : ''))] }));
  },

  /** Server: start_attempt(). Checks window, assigns a per-learner shuffled paper, stamps server time. */
  async startAttempt(attemptId: string): Promise<string | null> {
    const a = state.attempts[attemptId];
    const exam = examOf(a);
    if (a.status === 'not_started') { const slot = slotProblem(exam, a.userId); if (slot) return slot; }
    if (REMOTE) return Remote.remote.startAttempt(attemptId);
    if (exam.status !== 'live') return 'This exam is not open.';
    if (a.status === 'submitted' || a.status === 'terminated') return 'This attempt is already closed.';
    if (a.status === 'in_progress' || a.status === 'disconnected') {
      patchAttempt(attemptId, { status: 'in_progress', lastActivity: 'Reconnected', lastActivityAt: Date.now() });
      set((s) => ({ audit: [...s.audit, audit('attempt.resume', attemptId)] }));
      return null;
    }
    // MCQs first (shuffled when the exam shuffles), then the coding questions
    const order = codingLast(exam.shuffle ? shuffle(exam.questionIds, rng(Date.now() % 1e6)) : exam.questionIds.slice(), (id) => state.questions.find((q) => q.id === id)?.type === 'coding');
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
    patchAttempt(attemptId, (x) => ({ answers: { ...x.answers, [qid]: opts }, marks: x.marks?.[qid] ? Object.fromEntries(Object.entries(x.marks).filter(([k]) => k !== qid)) : x.marks, lastActivity: `Answering question ${idx + 1}`, lastActivityAt: Date.now() }));
    if (REMOTE) void Remote.remote.saveAnswer(attemptId, qid, opts);
  },
  setIndex(attemptId: string, i: number) {
    patchAttempt(attemptId, { currentIndex: i, lastActivity: `Viewing question ${i + 1}`, lastActivityAt: Date.now() });
    if (REMOTE) Remote.remote.attemptState(attemptId, { current_index: i, last_activity: `Viewing question ${i + 1}` });
  },
  toggleMark(attemptId: string, qid: string) {
    patchAttempt(attemptId, (a) => ({ marked: a.marked.includes(qid) ? a.marked.filter((x) => x !== qid) : [...a.marked, qid] }));
    if (REMOTE) Remote.remote.attemptState(attemptId, { marked: state.attempts[attemptId].marked });
  },
  /** Learner's browser: "still here" every 15 s, so proctors see who has dropped off. */
  heartbeat(attemptId: string) {
    if (REMOTE) Remote.remote.attemptState(attemptId, { online: navigator.onLine });
  },

  /** Server: submit_attempt(). Grades against the key the client never receives. */
  submitAttempt(attemptId: string, reason: 'learner' | 'timeout' | 'auto_rules' | 'proctor', detail?: string) {
    const a = state.attempts[attemptId];
    if (!a || a.status === 'submitted' || a.status === 'terminated') return;
    if (REMOTE) {
      // the database grades and closes the attempt; the screen moves on at once
      patchAttempt(attemptId, { status: reason === 'proctor' ? 'terminated' : 'submitted', submitReason: reason, submittedAt: Date.now(), lastActivity: 'Exam submitted', lastActivityAt: Date.now() });
      if (reason === 'proctor') void Remote.remote.proctorAction(attemptId, 'terminate', undefined, detail);
      else if (reason === 'learner' || reason === 'timeout') void Remote.remote.submit(attemptId, reason).then(() => { if (hasCoding(a)) void actions.gradeCoding(attemptId); });
      return;
    }
    set((s) => {
      const g = grade(a, s);
      const terminated = reason === 'proctor';
      return {
        attempts: { ...s.attempts, [attemptId]: { ...a, status: terminated ? 'terminated' : 'submitted', submitReason: reason, submittedAt: Date.now(), score: g.score, gradingPending: g.pending, marks: g.marks, resumePending: false, pausedMs: a.pausedMs + (a.pausedAt ? Date.now() - a.pausedAt : 0), pausedAt: undefined, terminationReason: detail, lastActivity: terminated ? 'Ended by proctor' : reason === 'timeout' ? 'Auto-submitted (time up)' : reason === 'auto_rules' ? 'Auto-submitted (rules)' : 'Exam submitted', lastActivityAt: Date.now() } },
        audit: [...s.audit, audit(terminated ? 'attempt.terminate' : 'attempt.submit', attemptId, detail ?? reason)],
      };
    });
    void actions.gradeCoding(attemptId);
  },

  /**
   * Logs a proctoring event. `simulated` marks events produced by the demo simulator rather than a real detector.
   * Resolves with the tab-switch count so far (for the learner's warning) and whether the rules submitted the exam.
   */
  async logEvent(attemptId: string, type: EventType, durationSec: number, simulated: boolean, dataUrl?: string): Promise<{ warning: boolean; warnings: number; limit: number; autoSubmitted: boolean }> {
    const a = state.attempts[attemptId];
    if (!a) return { warning: false, warnings: 0, limit: 0, autoSubmitted: false };
    // a warning: a rule break while the exam runs, and not the same kind in the last 10 s (the database decides the same way)
    const now = Date.now();
    const warning = isWarningType(type) && (a.status === 'in_progress' || a.status === 'disconnected') && !a.pausedAt
      && (type === 'tab_switch' || !eventsOf(attemptId).some((e) => e.type === type && e.warning && e.at > now - 10_000));
    if (REMOTE) {
      const local: ProctorEvent = { id: uid('ev'), attemptId, type, at: now, durationSec, severity: EVENT_META[type].severity, simulated: false, reviewed: false, warning, snapshot: { scene: sceneFor(type), hue: a.hue, dataUrl } };
      set((s) => ({ events: [...s.events, local] }));
      const r = await Remote.remote.logEvent(attemptId, type, durationSec, dataUrl);
      if (r?.auto_submitted) patchAttempt(attemptId, { status: 'submitted', submitReason: 'auto_rules', submittedAt: Date.now(), lastActivity: 'Auto-submitted (rules)' });
      if (r && (r.warning ?? warning) !== warning) set((s) => ({ events: s.events.map((e) => (e.id === local.id ? { ...e, warning: !!r.warning } : e)) }));
      return { warning: r ? !!(r.warning ?? warning) : warning, warnings: r?.warnings ?? r?.tab_switches ?? warningCountOf(attemptId), limit: r?.limit ?? examOf(a).rules.tabSwitchLimit, autoSubmitted: !!r?.auto_submitted };
    }
    const ev: ProctorEvent = {
      id: uid('ev'), attemptId, type, at: now, durationSec, severity: EVENT_META[type].severity, simulated, reviewed: false, warning,
      snapshot: { scene: sceneFor(type), hue: a.hue, dataUrl },
    };
    const face: Attempt['face'] = type === 'multiple_faces' ? 'multiple' : type === 'no_face' ? 'none' : type === 'looking_away' ? 'away' : a.face;
    set((s) => ({ events: [...s.events, ev] }));
    patchAttempt(attemptId, { face, lastActivity: EVENT_META[type].label, lastActivityAt: Date.now(), ...(type === 'camera_off' ? { camera: 'off' } : {}), ...(type === 'mic_off' ? { mic: 'off' } : {}) });

    // exam rule: the exam closes at the warning limit
    const exam = examOf(a);
    const n = warningCountOf(attemptId);
    let autoSubmitted = false;
    if (warning && exam.rules.tabSwitchLimit > 0 && n >= exam.rules.tabSwitchLimit && a.status === 'in_progress') {
      actions.submitAttempt(attemptId, 'auto_rules', `${n} warnings (limit ${exam.rules.tabSwitchLimit})`); autoSubmitted = true;
    }
    return { warning, warnings: n, limit: exam.rules.tabSwitchLimit, autoSubmitted };
  },
  setDevice(attemptId: string, p: Partial<Pick<Attempt, 'camera' | 'mic' | 'face'>>) {
    const a = state.attempts[attemptId];
    if (!a) return;
    if (Object.entries(p).every(([k, v]) => (a as unknown as Record<string, unknown>)[k] === v)) return;
    patchAttempt(attemptId, p);
    if (REMOTE) Remote.remote.attemptState(attemptId, p);
  },
  setLiveSnap(attemptId: string, dataUrl: string) {
    patchAttempt(attemptId, { liveSnap: dataUrl, liveSnapAt: Date.now() });
    if (REMOTE) { const a = state.attempts[attemptId]; void Remote.remote.liveSnap(attemptId, dataUrl, examOf(a).rules.snapshotSeconds || 150); }
  },
  setConnection(attemptId: string, online: boolean) {
    const a = state.attempts[attemptId];
    if (!a || a.status === 'submitted' || a.status === 'terminated' || a.status === 'not_started') return;
    patchAttempt(attemptId, { status: online ? 'in_progress' : 'disconnected', lastActivity: online ? 'Reconnected' : 'Connection lost', lastActivityAt: Date.now() });
    if (REMOTE && online) Remote.remote.attemptState(attemptId, { online: true, last_activity: 'Reconnected' });
  },

  sendMessage(m: Omit<ChatMessage, 'id' | 'at' | 'readByLearner' | 'readByProctor'>) {
    const msg: ChatMessage = { ...m, id: uid('m'), at: Date.now(), readByLearner: m.from === 'learner', readByProctor: m.from !== 'learner' };
    if (REMOTE) {
      // shown at once; replaced by the stored row (with its real id) when the list reloads
      set((s) => ({ messages: [...s.messages, msg] }));
      if (m.from === 'proctor') msg.fromName = me()?.name ?? m.fromName; // stored under the signed-in proctor's own name
      const done = Remote.remote.sendMessage(msg).then((id) => { if (id) set((s) => ({ messages: s.messages.map((x) => (x.id === msg.id ? { ...x, id } : x)) })); return id; });
      pendingIds.set(msg.id, done);
      return msg.id;
    }
    set((s) => ({ messages: [...s.messages, msg], audit: m.from === 'learner' ? s.audit : [...s.audit, audit(m.kind === 'announcement' ? 'announcement.send' : m.kind === 'warning' ? 'warning.send' : 'message.send', m.attemptId ?? m.examId, m.text)] }));
    return msg.id;
  },
  /** The stored id of a message sent from this browser (Supabase mode); the same id in demo mode. */
  serverId(id: string): Promise<string | undefined> { return pendingIds.get(id) ?? Promise.resolve(id); },
  /** An automatic proctor reply to one learner message, labelled as such. */
  autoReply({ to, fromName, text, ai }: { to: ChatMessage; fromName: string; text: string; ai: boolean }) {
    if (state.messages.some((x) => x.inReplyTo === to.id)) return;
    if (REMOTE) { void (pendingIds.get(to.id) ?? Promise.resolve(to.id)).then((id) => id && Remote.remote.autoReply(id, text, ai)); return; }
    const msg: ChatMessage = { id: uid('m'), examId: to.examId, attemptId: to.attemptId, from: 'proctor', fromName, kind: 'message', text, at: Date.now(), readByLearner: false, readByProctor: true, auto: true, ai, inReplyTo: to.id };
    set((s) => ({ messages: [...s.messages, msg] }));
  },
  markRead(ids: string[], who: 'learner' | 'proctor') {
    const key = who === 'learner' ? 'readByLearner' : 'readByProctor';
    if (!state.messages.some((m) => ids.includes(m.id) && !m[key])) return;
    set((s) => ({ messages: s.messages.map((m) => (ids.includes(m.id) ? { ...m, [key]: true } : m)) }));
    if (REMOTE) void Remote.remote.markRead(ids.filter((i) => !i.startsWith('m-')), who);
  },
  ack(id: string) {
    set((s) => ({ messages: s.messages.map((m) => (m.id === id ? { ...m, acked: true, readByLearner: true } : m)) }));
    if (REMOTE) void Remote.remote.ack(id);
  },

  reviewEvent(id: string, reviewed = true) {
    if (REMOTE) void Remote.remote.reviewEvents([id], reviewed);
    set((s) => ({ events: s.events.map((e) => (e.id === id ? { ...e, reviewed } : e)), audit: [...s.audit, audit('event.review', id)] }));
  },
  reviewAllFor(attemptId: string) {
    if (REMOTE) void Remote.remote.reviewEvents(state.events.filter((e) => e.attemptId === attemptId && !e.reviewed).map((e) => e.id), true);
    set((s) => ({ events: s.events.map((e) => (e.attemptId === attemptId ? { ...e, reviewed: true } : e)), audit: [...s.audit, audit('event.review_all', attemptId)] }));
  },
  flag(attemptId: string, flagged: boolean) {
    patchAttempt(attemptId, { flagged });
    if (REMOTE) { void Remote.remote.proctorAction(attemptId, flagged ? 'flag' : 'unflag'); return; }
    set((s) => ({ audit: [...s.audit, audit(flagged ? 'attempt.flag' : 'attempt.unflag', attemptId)] }));
  },
  addNote(attemptId: string, text: string) {
    const u = me();
    patchAttempt(attemptId, (a) => ({ notes: [...a.notes, { by: u?.name ?? 'Proctor', at: Date.now(), text }] }));
    if (REMOTE) { void Remote.remote.addNote(attemptId, text); return; }
    set((s) => ({ audit: [...s.audit, audit('note.add', attemptId)] }));
  },
  pause(attemptId: string, on: boolean) {
    if (state.attempts[attemptId]?.resumePending) return;
    if (REMOTE) void Remote.remote.proctorAction(attemptId, on ? 'pause' : 'resume');
    patchAttempt(attemptId, (a) => on ? { pausedAt: Date.now(), lastActivity: 'Timer paused by proctor' } : { pausedAt: undefined, pausedMs: a.pausedMs + (a.pausedAt ? Date.now() - a.pausedAt : 0), lastActivity: 'Timer resumed' });
    set((s) => ({ audit: [...s.audit, audit(on ? 'attempt.pause' : 'attempt.resume_timer', attemptId)] }));
  },
  extraTime(attemptId: string, minutes: number) {
    patchAttempt(attemptId, (a) => ({ extraSec: a.extraSec + minutes * 60 }));
    if (REMOTE) { void Remote.remote.proctorAction(attemptId, 'extra_time', minutes); return; }
    set((s) => ({ audit: [...s.audit, audit('attempt.extra_time', attemptId, `+${minutes} min`)] }));
  },

  /** Every decision is stored with proctor identity + timestamp, and audited. */
  decide(attemptId: string, value: Decision, reason: string, note: string) {
    const u = me();
    patchAttempt(attemptId, { decision: { value, reason, note, by: u?.name ?? 'Proctor', at: Date.now() } });
    if (REMOTE) { void Remote.remote.decide(attemptId, value, reason, note); return; }
    set((s) => ({ audit: [...s.audit, audit('decision.' + value, attemptId, reason)] }));
  },

  saveExam(e: Exam) {
    if (REMOTE) void Remote.remote.saveExam(e);
    set((s) => ({ exams: s.exams.some((x) => x.id === e.id) ? s.exams.map((x) => (x.id === e.id ? e : x)) : [...s.exams, e], audit: [...s.audit, audit('exam.save', e.id, e.title)] }));
  },
  /** Plan an exam for a batch from an existing one (live, closed or another proctor's): a new draft with the
   *  same questions, length, rules and pass mark, assigned to the proctor. Resolves with its id, or an error. */
  async copyExam(sourceId: string, batch: string): Promise<{ id?: string; error?: string }> {
    const s = state, u = me(s), src = s.exams.find((x) => x.id === sourceId);
    if (!u || (u.role !== 'proctor' && u.role !== 'admin')) return { error: 'Only proctors and admins can plan exams.' };
    if (!src) return { error: 'Choose an exam.' };
    if (!batch.trim()) return { error: 'Choose a batch.' };
    if (REMOTE) return Remote.remote.copyExam(sourceId, batch.trim());
    const n = Math.max(2400, ...s.exams.map((x) => +(/^EX-(\d+)$/.exec(x.id)?.[1] ?? 0))) + 1;
    const week = new Date(Date.now() + 7 * 86400000);
    const ymd = `${week.getFullYear()}-${String(week.getMonth() + 1).padStart(2, '0')}-${String(week.getDate()).padStart(2, '0')}`;
    const e: Exam = {
      ...src, id: `EX-${n}`, batch: batch.trim(), date: src.date > ymd ? src.date : ymd, status: 'draft', resultsReleased: false, slots: [],
      rules: { ...src.rules }, questionIds: [...src.questionIds], proctorIds: u.role === 'admin' ? [...src.proctorIds] : [u.id],
    };
    set((st) => ({ exams: [...st.exams, e], audit: [...st.audit, audit('exam.copy', e.id, `from ${sourceId} for ${e.batch}`)] }));
    return { id: e.id };
  },
  /** A proctor plans one of their exams for a batch: day, window or slots, length, pass mark, rules.
   *  Only before the exam goes live. Resolves with an error message, or null. */
  async planExam(examId: string, plan: ExamPlan): Promise<string | null> {
    const s = state, u = me(s), e = s.exams.find((x) => x.id === examId);
    if (!e) return 'Choose an exam.';
    if (!u || !(u.role === 'admin' || e.proctorIds.includes(u.id))) return 'You can only plan exams you proctor.';
    if (e.status !== 'draft' && e.status !== 'scheduled') return 'This exam is already live or closed, so it cannot change.';
    const next = applyPlan(e, { timeZone: localZone(), ...plan });
    const err = planProblem(e, next, s.users);
    if (err) return err;
    if (REMOTE) { const r = await Remote.remote.planExam(examId, { ...plan, timeZone: next.timeZone }); if (r) return r; }
    set((st) => ({ exams: st.exams.map((x) => (x.id === examId ? next : x)), audit: [...st.audit, audit('exam.plan', examId, `${next.batch} · ${next.date} ${next.windowStart}–${next.windowEnd}${next.slots?.length ? ` · ${next.slots.length} slots` : ''}`)] }));
    return null;
  },
  deleteExam(id: string) {
    if (REMOTE) void Remote.remote.deleteExam(id);
    set((s) => ({ exams: s.exams.filter((x) => x.id !== id), audit: [...s.audit, audit('exam.delete', id)] }));
  },
  releaseResults(examId: string, released: boolean) {
    if (REMOTE) void Remote.remote.releaseResults(examId, released);
    set((s) => ({ exams: s.exams.map((x) => (x.id === examId ? { ...x, resultsReleased: released } : x)), audit: [...s.audit, audit(released ? 'results.release' : 'results.withdraw', examId)] }));
  },
  /** Saves questions of any format with their key (and hidden tests / model answer). Resolves with an error message, or null. */
  async saveQuestions(list: { question: Question; key: string[]; extra?: KeyExtra }[]): Promise<string | null> {
    const u = me();
    const items = list.map((x) => ({ ...x, question: { ...x.question, createdBy: x.question.createdBy ?? u?.id } }));
    if (REMOTE) { const err = await Remote.remote.saveQuestions(items); if (err) return err; }
    set((s) => {
      const byId = new Map(s.questions.map((q) => [q.id, q]));
      items.forEach((x) => byId.set(x.question.id, x.question));
      return {
        questions: [...byId.values()],
        answerKey: { ...s.answerKey, ...Object.fromEntries(items.map((x) => [x.question.id, x.key])) },
        keyExtra: { ...s.keyExtra, ...Object.fromEntries(items.map((x) => [x.question.id, x.extra ?? {}])) },
        audit: [...s.audit, audit(items.length === 1 ? 'question.save' : 'question.import', items.length === 1 ? items[0].question.id : `${items.length} questions`)],
      };
    });
    return null;
  },
  saveQuestion(q: Question, key: string[], extra?: KeyExtra) { return actions.saveQuestions([{ question: q, key, extra }]); },
  async deleteQuestion(id: string): Promise<string | null> {
    if (state.exams.some((e) => e.questionIds.includes(id))) return 'This question is used in an exam. Remove it from the exam first.';
    if (REMOTE) { const err = await Remote.remote.deleteQuestion(id); if (err) return err; }
    set((s) => ({ questions: s.questions.filter((q) => q.id !== id), audit: [...s.audit, audit('question.delete', id)] }));
    return null;
  },
  /** Proctors add questions to an exam they proctor (before it goes live); admins to any exam. */
  async addQuestionsToExam(examId: string, ids: string[]): Promise<string | null> {
    const e = state.exams.find((x) => x.id === examId);
    if (!e) return 'No such exam.';
    if (e.status !== 'draft' && e.status !== 'scheduled') return 'Questions can only be added before the exam goes live.';
    if (REMOTE) { const err = await Remote.remote.addQuestionsToExam(examId, ids); if (err) return err; }
    set((s) => ({ exams: s.exams.map((x) => (x.id === examId ? { ...x, questionIds: [...x.questionIds, ...ids.filter((i) => !x.questionIds.includes(i))] } : x)), audit: [...s.audit, audit('exam.add_questions', examId, `${ids.length} question(s)`)] }));
    return null;
  },

  /**
   * Runs code: during the exam against the question's sample tests (or the learner's own input); for staff
   * against given tests. Uses the code runner (Judge0) when the server has one; otherwise JavaScript and
   * Python run in this browser, and other languages cannot run.
   */
  async runCode(o: { attemptId?: string; question?: Question; language: string; code: string; stdin?: string; tests?: { input: string; output: string }[] }): Promise<CodeRun> {
    if (REMOTE && runner !== 'none') {
      const r = await Remote.remote.callApi('/api/code/run', { attemptId: o.attemptId, questionId: o.question?.id, language: o.language, code: o.code, stdin: o.stdin, tests: o.tests });
      if (r.status === 501) runner = 'none';
      else if (r.status === 200) { runner = 'judge0'; return { engine: 'judge0', results: (r.data as { results: TestResult[] }).results }; }
      else return { error: (r.data as { error?: string })?.error ?? `The code runner answered ${r.status}.` };
    }
    if (!browserCanRun(o.language)) return { error: 'This portal has no code runner set up, so only JavaScript and Python can run here (in your browser). Your code in this language is still saved, and your proctor marks it.' };
    const tests = o.stdin != null ? [{ input: o.stdin, output: null }] : (o.tests ?? o.question?.coding?.samples ?? []);
    return runLocally(o.language, o.code, tests.length ? tests : [{ input: '', output: null }]);
  },

  /** After submit: run each coding answer against the hidden tests and store the marks (share of tests passed). */
  async gradeCoding(attemptId: string, force = false): Promise<string | null> {
    if (REMOTE) {
      const r = await Remote.remote.callApi('/api/code/grade', { attemptId, force });
      if (r.status === 501) { runner = 'none'; return 'No code runner is set up, so coding answers are marked by a proctor.'; }
      Remote.refreshTable('attempts');
      return r.status === 200 ? null : ((r.data as { error?: string })?.error ?? 'Grading failed.');
    }
    const a = state.attempts[attemptId];
    if (!a || (a.status !== 'submitted' && a.status !== 'terminated')) return null;
    for (const qid of a.questionOrder) {
      const q = state.questions.find((x) => x.id === qid);
      const [lang, code] = a.answers[qid] ?? [];
      const tests = state.keyExtra[qid]?.tests ?? [];
      if (q?.type !== 'coding' || !code?.trim() || !tests.length || (a.marks?.[qid]?.auto && !force) || a.marks?.[qid]?.by) continue;
      if (!browserCanRun(lang)) continue; // marked by a proctor
      const run = await runLocally(lang, code, tests);
      if (!run.results) continue;
      const passed = run.results.filter((x) => x.passed).length;
      const mark: AnswerMark = { awarded: codingMarks(q.marks, passed, tests.length), auto: { passed, total: tests.length, engine: 'browser', at: Date.now(), detail: run.results.map((x) => ({ status: x.passed ? 'passed' : x.status === 'ok' ? 'wrong answer' : x.status, time: x.timeMs })) } };
      set((s) => {
        const cur = s.attempts[attemptId];
        const next = { ...cur, marks: { ...cur.marks, [qid]: mark } };
        const g = grade(next, s);
        return { attempts: { ...s.attempts, [attemptId]: { ...next, score: g.score, gradingPending: g.pending, marks: g.marks } } };
      });
    }
    return null;
  },

  /** A proctor marks a descriptive or coding answer. */
  async markAnswer(attemptId: string, qid: string, awarded: number, feedback: string): Promise<string | null> {
    const a = state.attempts[attemptId];
    const q = state.questions.find((x) => x.id === qid);
    if (!a || !q) return 'Not found.';
    if (!(awarded >= 0 && awarded <= q.marks)) return `Marks must be between 0 and ${q.marks}.`;
    if (REMOTE) { const err = await Remote.remote.markAnswer(attemptId, qid, awarded, feedback); if (err) return err; return null; }
    const by = me()?.name ?? 'Proctor';
    set((s) => {
      const cur = s.attempts[attemptId];
      const next = { ...cur, marks: { ...cur.marks, [qid]: { ...cur.marks?.[qid], awarded, feedback: feedback.trim() || undefined, by } } };
      const g = grade(next, s);
      return { attempts: { ...s.attempts, [attemptId]: { ...next, score: g.score, gradingPending: g.pending, marks: g.marks } }, audit: [...s.audit, audit('answer.mark', attemptId, `${qid}: ${awarded}/${q.marks}`)] };
    });
    return null;
  },

  /* --------------------------- resume after a stop --------------------------- */
  /** The learner asks their proctor to let them continue (after a submit, auto-submit, time-out or ending). */
  async requestResume(attemptId: string, note: string): Promise<string | null> {
    const a = state.attempts[attemptId];
    if (!a) return 'Not found.';
    patchAttempt(attemptId, { resumeRequestedAt: Date.now(), resumeNote: note.trim() || undefined });
    if (REMOTE) return Remote.remote.requestResume(attemptId, note);
    const u = me();
    actions.sendMessage({ examId: a.examId, attemptId, from: 'learner', fromName: u?.name ?? 'Learner', kind: 'message', text: 'Request to resume my exam' + (note.trim() ? ': ' + note.trim() : '.') });
    set((s) => ({ audit: [...s.audit, audit('attempt.resume_request', attemptId, note)] }));
    return null;
  },
  /** Time left when the attempt stopped (seconds). */
  timeLeftAtStop(a: Attempt) {
    const exam = examOf(a);
    if (!a.startedAt) return exam.durationMin * 60;
    return Math.round(exam.durationMin * 60 + a.extraSec - ((a.submittedAt ?? Date.now()) - a.startedAt - a.pausedMs) / 1000);
  },
  /**
   * A proctor lets the learner continue where they stopped: same answers and question, the time that was left
   * (plus extra minutes). The clock stays frozen until the learner presses "Resume exam".
   */
  async allowResume(attemptId: string, extraMin: number, resetTabs: boolean): Promise<string | null> {
    const a = state.attempts[attemptId];
    if (!a) return 'Not found.';
    if (a.status !== 'submitted' && a.status !== 'terminated') return 'The exam is still running, so there is nothing to resume.';
    if (examOf(a).status !== 'live') return 'The exam is not open. Set it to live before letting the learner continue.';
    if (actions.timeLeftAtStop(a) + extraMin * 60 < 60) return 'No time was left when the exam stopped. Add extra time to let the learner continue.';
    if (REMOTE) { const err = await Remote.remote.allowResume(attemptId, extraMin, resetTabs); if (err) return err; return null; }
    const now = Date.now();
    patchAttempt(attemptId, (x) => ({
      status: 'in_progress', resumePending: true, pausedAt: x.submittedAt ?? now, submittedAt: undefined, score: undefined, gradingPending: false, terminationReason: undefined, submitReason: undefined,
      extraSec: x.extraSec + extraMin * 60, tabOffset: resetTabs ? eventsOf(attemptId).filter((e) => e.warning).length : x.tabOffset, resumeCount: (x.resumeCount ?? 0) + 1,
      resumeRequestedAt: undefined, resumeNote: undefined, lastActivity: 'Resume allowed by proctor', lastActivityAt: now,
    }));
    actions.sendMessage({ examId: a.examId, attemptId, from: 'proctor', fromName: me()?.name ?? 'Proctor', kind: 'message', text: 'You can continue your exam from where you stopped. Press "Resume exam" when you are ready; your timer starts again then.' + (extraMin > 0 ? ` ${extraMin} extra minutes were added.` : '') + (resetTabs ? ' Your warning count was reset.' : '') });
    set((s) => ({ audit: [...s.audit, audit('attempt.resume_allowed', attemptId, [extraMin > 0 && `+${extraMin} min`, resetTabs && 'warning count reset'].filter(Boolean).join('; '))] }));
    return null;
  },
  /** The learner presses "Resume exam": the clock starts again from where it stopped. */
  async resumeAttempt(attemptId: string): Promise<string | null> {
    const a = state.attempts[attemptId];
    if (!a?.resumePending) return null;
    const now = Date.now();
    patchAttempt(attemptId, (x) => ({ pausedMs: x.pausedMs + (x.pausedAt ? now - x.pausedAt : 0), pausedAt: undefined, resumePending: false, lastActivity: 'Resumed the exam', lastActivityAt: now }));
    if (REMOTE) return Remote.remote.resumeAttempt(attemptId);
    set((s) => ({ audit: [...s.audit, audit('attempt.resumed', attemptId)] }));
    return null;
  },
  /** Demo only. With Supabase, accounts are created by the admin API (see Admin → Learners / Proctors). */
  addUser(u: User, password?: string) {
    set((s) => ({ users: [...s.users, u], demoPasswords: password ? { ...s.demoPasswords, [u.id]: password } : s.demoPasswords, audit: [...s.audit, audit('user.create', u.email, u.role)] }));
  },
  /** Demo only: update a learner's details (and optionally set a new password that must be changed at next sign-in). */
  updateUser(id: string, p: Partial<User>, password?: string) {
    set((s) => ({
      users: s.users.map((u) => (u.id === id ? { ...u, ...p, ...(password ? { mustChangePassword: true } : {}) } : u)),
      demoPasswords: password ? { ...s.demoPasswords, [id]: password } : s.demoPasswords,
      audit: [...s.audit, audit(password ? 'user.password_set' : 'user.update', s.users.find((u) => u.id === id)?.email ?? id)],
    }));
  },
  setWeights(w: RiskWeights) {
    if (REMOTE) void Remote.remote.setWeights(w);
    set((s) => ({ weights: w, audit: [...s.audit, audit('settings.weights', 'risk')] }));
  },
  /**
   * Admin: wipe one attempt (answers, events, consent, chat, snapshots) so the learner can sit the exam again
   * from the start. For test runs and genuine retakes.
   */
  async resetAttempt(attemptId: string): Promise<string | null> {
    const a = state.attempts[attemptId];
    if (!a) return 'Not found.';
    if (me()?.role !== 'admin') return 'Only an administrator can reset an attempt.';
    if (REMOTE) {
      const r = await Remote.remote.callApi('/api/admin/reset-attempt', { attemptId });
      if (r.status !== 200) return (r.data as { error?: string })?.error ?? `Reset failed (${r.status}).`;
      Remote.refreshTable('attempts'); Remote.refreshTable('events'); Remote.refreshTable('messages');
      return null;
    }
    wipeLocal(attemptId, 'attempt.reset');
    return null;
  },
  /**
   * Learner: restart their own attempt of a practice exam from the first step (consent, system check, photo).
   * Only when the exam's rule "Learners may restart (practice)" is on and the exam is live.
   * Resolves with the attempt to open next (a new id on the server), or an error.
   */
  async restartAttempt(attemptId: string): Promise<{ id?: string; error?: string }> {
    const a = state.attempts[attemptId];
    if (!a || a.userId !== me()?.id) return { error: 'Not found.' };
    const e = examOf(a);
    if (e.rules.practiceRestart !== true) return { error: 'This exam cannot be restarted. Ask your proctor.' };
    if (e.status !== 'live') return { error: 'The exam is not open.' };
    if (REMOTE) {
      const r = await Remote.remote.callApi('/api/learner/restart', { attemptId });
      const d = r.data as { error?: string; attemptId?: string } | null;
      if (r.status !== 200) return { error: d?.error ?? `Restart failed (${r.status}).` };
      await Remote.reloadAttempts();
      return { id: d?.attemptId };
    }
    wipeLocal(attemptId, 'attempt.restart');
    return { id: attemptId };
  },
  resetDemo() {
    try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY + '-session'); } catch { /* */ }
    state = { ...buildSeed(), weights: DEFAULT_WEIGHTS, currentUserId: null, route: { name: 'home' }, toasts: [], savedAt: Date.now(), now: Date.now(), demoPasswords: {} };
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
    if (a.resumePending && a.pausedAt) {
      if (R() < 0.25) next = { ...a, pausedMs: a.pausedMs + (now - a.pausedAt), pausedAt: undefined, resumePending: false, lastActivity: 'Resumed the exam', lastActivityAt: now };
    } else if (a.status === 'disconnected') {
      if (R() < 0.03) next = { ...a, status: 'in_progress', camera: 'on', lastActivity: 'Reconnected', lastActivityAt: now };
    } else if (a.status === 'in_progress' && !a.pausedAt) {
      const answered = Object.keys(a.answers).length;
      if (R() < 0.12 && answered < a.questionOrder.length) {
        const q = a.questionOrder[answered];
        const key = s.answerKey[q] ?? ['A'];
        const coding = s.questions.find((x) => x.id === q)?.type === 'coding';
        const ans = coding ? ['python', SOLUTIONS[q] ?? 'print(0)'] : R() < 0.7 ? key.slice() : ['A', 'B', 'C', 'D'].filter((x) => !key.includes(x)).slice(0, key.length);
        next = { ...a, answers: { ...a.answers, [q]: ans }, currentIndex: Math.min(answered + 1, a.questionOrder.length - 1), lastActivity: `Answering question ${answered + 2 > a.questionOrder.length ? a.questionOrder.length : answered + 2}`, lastActivityAt: now, face: 'ok' };
      } else if (answered >= a.questionOrder.length && R() < 0.05) {
        // simulated candidates' coding answers are the reference solutions: full marks from the hidden tests
        const marks: Record<string, AnswerMark> = { ...a.marks };
        for (const qid of a.questionOrder) {
          const q = s.questions.find((x) => x.id === qid);
          const n = s.keyExtra[qid]?.tests?.length ?? 0;
          if (q?.type === 'coding' && a.answers[qid]?.[1] && n) marks[qid] = { awarded: q.marks, auto: { passed: n, total: n, engine: 'browser', at: now } };
        }
        const g = grade({ ...a, marks }, s);
        next = { ...a, status: 'submitted', submittedAt: now, marks: g.marks, score: g.score, gradingPending: g.pending, lastActivity: 'Exam submitted', lastActivityAt: now };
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
  return { id: uid('ev'), attemptId: a.id, type, at, durationSec: dur, severity: EVENT_META[type].severity, simulated: true, reviewed: false, warning: isWarningType(type), snapshot: snap };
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
  if (!REMOTE && isLeader()) simTick();
  set(() => ({ now: Date.now() }));
}, 2500);

/* ------------------------- Supabase session ------------------------------ */
const pendingIds = new Map<string, Promise<string | undefined>>();

function homeOf(role: Role): Route {
  return role === 'learner' ? { name: 'learner-home' } : role === 'proctor' ? { name: 'proctor-live' } : { name: 'admin', tab: 'overview' };
}

/** After sign-in or a restored session: load everything this user may see and follow changes live. */
async function enter(u: User, keepRoute = false) {
  set((s) => ({ users: [u], currentUserId: u.id, loading: true, route: u.mustChangePassword ? { name: 'change-password' } : keepRoute && s.route.name !== 'login' && s.route.name !== 'home' ? s.route : homeOf(u.role) }));
  await Remote.hydrate();
  Remote.startLive();
  set(() => ({ loading: false }));
}

if (REMOTE) {
  Remote.connect({
    get: () => state,
    set: (fn) => set(fn),
    error: (title, body) => toast({ tone: 'danger', title, body }),
  });
  void Remote.restore().then((u) => {
    if (u) void enter(u, true);
    else set((s) => ({ loading: false, route: s.route.name === 'home' ? s.route : { name: 'login' } }));
  });
}

const mins = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const localZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } };

/** The exam with a plan applied; with slots, the window runs from the first slot's start to the last slot's end. */
export function applyPlan(e: Exam, p: ExamPlan): Exam {
  const slots = p.slots ?? e.slots ?? [];
  const next: Exam = {
    ...e, batch: (p.batch ?? e.batch).trim(), date: p.date ?? e.date, durationMin: p.durationMin ?? e.durationMin, passMark: p.passMark ?? e.passMark,
    rules: { ...e.rules, ...(p.rules ?? {}) }, slots: slots.map((x) => ({ ...x, label: x.label.trim() })), timeZone: p.timeZone ?? e.timeZone, status: 'scheduled',
    windowStart: p.windowStart ?? e.windowStart, windowEnd: p.windowEnd ?? e.windowEnd,
  };
  if (slots.length) {
    next.windowStart = slots.map((x) => x.start).sort()[0];
    next.windowEnd = slots.map((x) => x.end).sort().reverse()[0];
  }
  return next;
}

/** Demo: an attempt back to "not started", with its events and messages gone. */
function wipeLocal(attemptId: string, action: string) {
  const a = state.attempts[attemptId];
  const label = `${userOf(a).name} · ${examOf(a).code}`;
  set((s) => ({
    attempts: { ...s.attempts, [attemptId]: {
      id: a.id, examId: a.examId, userId: a.userId, attemptNo: a.attemptNo, status: 'not_started', extraSec: 0, pausedMs: 0,
      questionOrder: [], currentIndex: 0, answers: {}, marked: [], flagged: false,
      identity: { status: 'not_checked', simulated: !a.live }, camera: 'off', mic: 'off', face: 'unknown',
      lastActivity: 'Not started', lastActivityAt: Date.now(), hue: a.hue, live: a.live, notes: [],
    } },
    events: s.events.filter((e) => e.attemptId !== attemptId),
    messages: s.messages.filter((m) => m.attemptId !== attemptId),
    audit: [...s.audit, audit(action, label)],
  }));
  try { Object.keys(sessionStorage).filter((k) => k.includes(attemptId)).forEach((k) => sessionStorage.removeItem(k)); } catch { /* */ }
}

/** Why a planned exam is not allowed, or null. `before` is the exam as it is now. */
export function planProblem(before: Exam, e: Exam, users: User[], now = Date.now()): string | null {
  if (!e.batch) return 'Choose a batch.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date)) return 'Enter the exam day.';
  if (!Number.isInteger(e.durationMin) || e.durationMin < 1 || e.durationMin > 600) return 'The exam length must be 1 to 600 minutes.';
  if (!Number.isInteger(e.passMark) || e.passMark < 0 || e.passMark > 100) return 'The pass mark must be 0 to 100.';
  if (!Number.isInteger(e.rules.tabSwitchLimit) || e.rules.tabSwitchLimit < 1 || e.rules.tabSwitchLimit > 20) return 'The warning limit must be 1 to 20.';
  const slots = e.slots ?? [];
  if (!slots.length) {
    if (!HHMM.test(e.windowStart) || !HHMM.test(e.windowEnd)) return 'Enter both times.';
    if (e.windowEnd <= e.windowStart) return 'The exam must close after it opens.';
    if (mins(e.windowEnd) - mins(e.windowStart) < e.durationMin) return `The window must be at least ${e.durationMin} minutes, the length of the exam.`;
  } else {
    if (slots.length > 20) return 'At most 20 slots.';
    const seen = new Set<string>(), labels = new Set<string>();
    const inBatch = new Set(users.filter((u) => u.role === 'learner' && u.batch === e.batch).map((u) => u.id));
    for (const [i, x] of slots.entries()) {
      if (!x.label) return `Slot ${i + 1} needs a name.`;
      if (labels.has(x.label)) return `Two slots are called "${x.label}".`;
      labels.add(x.label);
      if (!HHMM.test(x.start) || !HHMM.test(x.end)) return `Slot "${x.label}" needs a start and an end time.`;
      if (x.end <= x.start) return `Slot "${x.label}" must end after it starts.`;
      if (mins(x.end) - mins(x.start) < e.durationMin) return `Slot "${x.label}" must be at least ${e.durationMin} minutes, the length of the exam.`;
      for (const l of x.learnerIds) {
        if (seen.has(l)) return 'A learner is in two slots.';
        if (!inBatch.has(l)) return `Slot "${x.label}" has a learner who is not in batch ${e.batch}.`;
        seen.add(l);
      }
    }
  }
  const moved = e.date !== before.date || e.windowStart !== before.windowStart;
  if (moved && windowAt(e.date, e.windowStart) <= now) return 'Choose a time in the future.';
  return null;
}

/** The learner's slot in a slotted exam (undefined when the exam has no slots or they have none). */
export const slotOf = (e: Exam, userId: string) => e.slots?.find((x) => x.learnerIds.includes(userId));
/** Can this learner start now? null = yes, else the reason. Exams without slots: always (the status decides). */
export function slotProblem(e: Exam, userId: string, now = Date.now()): string | null {
  if (!e.slots?.length) return null;
  const x = slotOf(e, userId);
  if (!x) return 'You have no slot for this exam. Ask your proctor.';
  if (now < windowAt(e.date, x.start) - 60_000) return `Your slot (${x.label}) opens at ${x.start}.`;
  if (now > windowAt(e.date, x.end)) return `Your slot (${x.label}) ended at ${x.end}.`;
  return null;
}
/** The exam window's opening or closing moment, in this device's time zone. */
export const windowAt = (date: string, hhmm: string) => new Date(`${date}T${hhmm}:00`).getTime();
