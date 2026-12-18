import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './backend';
import { DEFAULT_WEIGHTS, EVENT_META } from './risk';
import { sceneFor } from '../data/seed';
import type { AnswerMark, Attempt, AuditEntry, ChatMessage, Decision, EventType, Exam, ExamPlan, KeyExtra, ProctorEvent, Question, RiskWeights, User } from './types';
import type { State } from './store';

/* ------------------------------------------------------------------------ *
 * SUPABASE ADAPTER
 * Loads what row level security lets the signed-in user see, maps it to the
 * app's types, keeps it current with Realtime (plus a slow poll as a safety
 * net), and sends every action to the database. All rules that matter
 * (timing, grading, auto-submit, who may do what) run in the database.
 * ------------------------------------------------------------------------ */

type Patch = (s: State) => Partial<State>;
interface Host { get: () => State; set: (fn: Patch) => void; error: (title: string, body?: string) => void }
let host: Host;
export function connect(h: Host) { host = h; }

const db = () => supabase!;
let skew = 0; // server clock minus local clock, ms
const t = (v?: string | null) => (v ? Date.parse(v) - skew : undefined);

/* ---------------------------- signed URLs ------------------------------- */
const signed = new Map<string, { url: string; exp: number }>();
async function sign(bucket: string, paths: (string | undefined | null)[]) {
  const need = [...new Set(paths.filter((p): p is string => !!p && !(signed.get(bucket + p)?.exp! > Date.now())))];
  for (let i = 0; i < need.length; i += 100) {
    const { data } = await db().storage.from(bucket).createSignedUrls(need.slice(i, i + 100), 3600);
    data?.forEach((d) => { if (d.signedUrl && d.path) signed.set(bucket + d.path, { url: d.signedUrl, exp: Date.now() + 50 * 60_000 }); });
  }
}
const url = (bucket: string, p?: string | null) => (p ? signed.get(bucket + p)?.url : undefined);

/** Page through a table past PostgREST's 1000-row limit. */
async function all<T>(q: () => { range: (a: number, b: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }> }): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

/* ------------------------------ mapping --------------------------------- */
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const toLearner = (r: Row): User => ({
  id: r.user_id, name: r.full_name, email: r.email, role: 'learner', candidateId: r.learner_id, batch: r.batch, phone: r.phone,
  avatarHue: r.avatar_hue, photoPath: r.photo_path ?? undefined, photoUrl: url('learner-photos', r.photo_path), mustChangePassword: r.must_change_password,
});
const toStaff = (r: Row): User => ({ id: r.user_id, name: r.full_name, email: r.email, role: r.role, mustChangePassword: r.must_change_password });

const toExam = (r: Row, proctors: Row[]): Exam => ({
  id: r.id, code: r.code, title: r.title, batch: r.batch, date: r.exam_date, windowStart: String(r.window_start).slice(0, 5), windowEnd: String(r.window_end).slice(0, 5),
  durationMin: r.duration_min, questionIds: r.question_ids ?? [], shuffle: r.shuffle, status: r.status, resultsReleased: r.results_released, passMark: r.pass_mark,
  rules: { webcam: true, microphone: true, fullscreen: true, tabSwitchLimit: 5, snapshotSeconds: 150, noiseThreshold: 45, lookAwaySeconds: 6, ...(r.rules ?? {}) },
  proctorIds: proctors.filter((p) => p.exam_id === r.id).map((p) => p.proctor_id),
  slots: Array.isArray(r.slots) ? r.slots : [], timeZone: r.time_zone ?? undefined,
});
const fromExam = (e: Exam) => ({
  id: e.id, code: e.code, title: e.title, batch: e.batch, exam_date: e.date, window_start: e.windowStart, window_end: e.windowEnd, duration_min: e.durationMin,
  question_ids: e.questionIds, shuffle: e.shuffle, rules: e.rules, status: e.status, results_released: e.resultsReleased, pass_mark: e.passMark,
  // only sent when set, so saving an exam still works on a database without part 7
  ...(e.slots?.length || e.timeZone ? { slots: e.slots ?? [], time_zone: e.timeZone ?? null } : {}),
});

const toQuestion = (r: Row): Question => ({
  id: r.id, domain: r.domain, type: r.type, marks: r.marks, difficulty: r.difficulty, text: r.text, code: r.code ?? undefined, options: r.options ?? [], selectCount: r.select_count ?? undefined,
  coding: r.coding ?? undefined, wordLimit: r.word_limit ?? undefined, createdBy: r.created_by ?? undefined,
});
const fromQuestion = (q: Question) => ({
  id: q.id, domain: q.domain, type: q.type, marks: q.marks, difficulty: q.difficulty, text: q.text, code: q.code ?? null, options: q.options, select_count: q.selectCount ?? null,
  coding: q.coding ?? null, word_limit: q.wordLimit ?? null,
});

const ATTEMPT_COLS = 'id,exam_id,learner,attempt_no,status,started_at,submitted_at,submit_reason,extra_sec,paused_ms,paused_at,question_order,current_index,marked,flagged,identity,camera,mic,face,last_activity,last_activity_at,last_seen_at,live_snap_path,live_snap_at,termination_reason,grading_pending,resume_requested_at,resume_note,resume_pending,resume_count,tab_offset';
/** A running attempt whose browser has not been heard from for 45 s is shown as disconnected. */
const OFFLINE_AFTER = 45_000;

function toAttempt(r: Row, x: { answers: Row[]; marks: Row[]; notes: Row[]; decisions: Row[]; scores: Map<string, number | null>; users: User[]; local?: Attempt }): Attempt {
  const seen = t(r.last_seen_at);
  let status: Attempt['status'] = r.status;
  if (status === 'in_progress' && !r.paused_at && seen && Date.now() - seen > OFFLINE_AFTER) status = 'disconnected';
  const answers: Record<string, string[]> = {};
  x.answers.filter((a) => a.attempt_id === r.id).forEach((a) => (answers[a.question_id] = a.selected));
  const marks: Record<string, AnswerMark> = {};
  x.marks.filter((m) => m.attempt_id === r.id).forEach((m) => (marks[m.question_id] = {
    awarded: m.awarded == null ? undefined : Number(m.awarded), feedback: m.feedback ?? undefined, by: m.marked_by ?? undefined,
    auto: m.auto_result ? { passed: m.auto_result.passed, total: m.auto_result.total, engine: m.auto_result.engine, at: Date.parse(m.auto_result.at), detail: m.auto_result.detail } : undefined,
  }));
  const d = x.decisions.filter((v) => v.attempt_id === r.id).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  const hue = x.users.find((u) => u.id === r.learner)?.avatarHue ?? 210;
  const base: Attempt = {
    id: r.id, examId: r.exam_id, userId: r.learner, attemptNo: r.attempt_no, status, startedAt: t(r.started_at), submittedAt: t(r.submitted_at),
    extraSec: r.extra_sec, pausedMs: Number(r.paused_ms), pausedAt: t(r.paused_at), questionOrder: r.question_order ?? [], currentIndex: r.current_index,
    answers, marked: r.marked ?? [], score: x.scores.get(r.id) ?? undefined, flagged: r.flagged,
    identity: { status: r.identity?.status ?? 'not_checked', path: r.identity?.path, capturedUrl: url('snapshots', r.identity?.path), simulated: false },
    camera: r.camera, mic: r.mic, face: r.face, lastActivity: r.last_activity, lastActivityAt: t(r.last_activity_at) ?? Date.now(), hue, live: true,
    liveSnap: r.live_snap_path && url('snapshots', r.live_snap_path) ? `${url('snapshots', r.live_snap_path)}&v=${Date.parse(r.live_snap_at ?? '') || 0}` : undefined, liveSnapAt: t(r.live_snap_at),
    decision: d ? { value: d.value as Decision, reason: d.reason, note: d.note, by: d.decided_by_name, at: t(d.at)! } : undefined,
    notes: x.notes.filter((n) => n.attempt_id === r.id).map((n) => ({ by: n.author_name, at: t(n.at)!, text: n.text })),
    terminationReason: r.termination_reason ?? undefined,
    submitReason: r.submit_reason ?? undefined,
    gradingPending: !!r.grading_pending, marks, resumeRequestedAt: t(r.resume_requested_at), resumeNote: r.resume_note ?? undefined,
    resumePending: !!r.resume_pending, resumeCount: r.resume_count ?? 0, tabOffset: r.tab_offset ?? 0,
  };
  const l = x.local;
  if (l && myAttempt(r)) {
    // the learner's own browser is the authority for where they are in the paper; answers not yet confirmed stay visible
    base.currentIndex = l.currentIndex; base.marked = l.marked;
    base.answers = { ...base.answers, ...Object.fromEntries([...pendingAnswers].filter(([k]) => k.startsWith(r.id + '|')).map(([k, v]) => [k.split('|')[1], v])) };
    if (l.liveSnap?.startsWith('data:')) { base.liveSnap = l.liveSnap; base.liveSnapAt = l.liveSnapAt; }
    if (l.identity.capturedUrl?.startsWith('data:')) base.identity.capturedUrl = l.identity.capturedUrl;
    if (base.status === 'disconnected' && navigator.onLine) base.status = 'in_progress';
  }
  return base;
}
const myAttempt = (r: Row) => r.learner === session.userId;

const toEvent = (r: Row, hue: number): ProctorEvent => ({
  id: r.id, attemptId: r.attempt_id, type: r.type, at: t(r.at)!, durationSec: r.duration_sec, severity: r.severity, simulated: r.simulated, reviewed: r.reviewed, warning: !!r.warning,
  snapshot: { scene: sceneFor(r.type as EventType), hue, dataUrl: url('snapshots', r.snapshot_path) },
});
const toMessage = (r: Row): ChatMessage => ({
  id: r.id, examId: r.exam_id, attemptId: r.attempt_id ?? undefined, from: r.from_role, fromName: r.from_name, kind: r.kind, text: r.text, at: t(r.at)!,
  readByLearner: r.read_by_learner, readByProctor: r.read_by_proctor, needsAck: r.needs_ack, acked: r.acked, auto: r.auto, ai: r.ai, inReplyTo: r.in_reply_to ?? undefined,
});
const toAudit = (r: Row): AuditEntry => ({ id: r.id, at: t(r.at)!, actor: r.actor_name, role: r.role, action: r.action, target: r.target, detail: r.detail ?? undefined });

/* ------------------------------ session --------------------------------- */
export const session = { userId: null as string | null, role: null as User['role'] | null };

/** Signs in with email + password and returns the profile, or an error message. */
export async function signIn(email: string, password: string): Promise<{ user?: User; error?: string }> {
  const { data, error } = await db().auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error || !data.user) return { error: error?.message === 'Invalid login credentials' ? 'Email or password is incorrect.' : error?.message ?? 'Sign-in failed.' };
  const user = await profile(data.user.id);
  if (!user) { await db().auth.signOut(); return { error: 'This login has no portal account. Ask your administrator.' }; }
  return { user };
}

export async function profile(id: string): Promise<User | undefined> {
  const [{ data: st }, { data: le }] = await Promise.all([
    db().from('staff').select('*').eq('user_id', id).maybeSingle(),
    db().from('learners').select('*').eq('user_id', id).maybeSingle(),
  ]);
  const u = st ? toStaff(st) : le ? toLearner(le) : undefined;
  session.userId = u?.id ?? null; session.role = u?.role ?? null;
  return u;
}

export async function restore(): Promise<User | undefined> {
  const { data } = await db().auth.getSession();
  return data.session ? profile(data.session.user.id) : undefined;
}

export async function signOut() {
  stopLive();
  session.userId = null; session.role = null;
  await db().auth.signOut();
}

/** Sets a new password for the signed-in user and clears the "must change" flag. */
export async function changePassword(password: string): Promise<string | null> {
  const { error } = await db().auth.updateUser({ password });
  if (error) return error.message;
  const r = await db().rpc('password_changed');
  return r.error ? r.error.message : null;
}

/* ------------------------------ loading --------------------------------- */
const learnerExtra = (s: State) => (session.role === 'learner' ? s.attempts : {});

async function loadPeople() {
  const [learners, staff] = await Promise.all([all<Row>(() => db().from('learners').select('*').order('learner_id')), all<Row>(() => db().from('staff').select('*').order('full_name'))]);
  if (session.role !== 'learner') await sign('learner-photos', learners.map((l) => l.photo_path));
  else await sign('learner-photos', learners.map((l) => l.photo_path)); // the learner's own photo, for the identity step
  return [...staff.map(toStaff), ...learners.map(toLearner)];
}

async function loadExams() {
  const [exams, proctors] = await Promise.all([all<Row>(() => db().from('exams').select('*').order('exam_date')), all<Row>(() => db().from('exam_proctors').select('*'))]);
  return exams.map((e) => toExam(e, proctors));
}

async function loadQuestions() {
  const qs = await all<Row>(() => db().from('questions').select('*').order('id'));
  const key: Record<string, string[]> = {};
  const keyExtra: Record<string, KeyExtra> = {};
  if (session.role !== 'learner') (await all<Row>(() => db().from('answer_key').select('*').order('question_id'))).forEach((k) => {
    key[k.question_id] = k.correct ?? [];
    keyExtra[k.question_id] = { tests: k.tests ?? [], model: k.model_answer ?? undefined };
  });
  return { questions: qs.map(toQuestion), answerKey: key, keyExtra };
}

async function loadAttempts(users: User[]) {
  const [rows, answers, marks, notes, decisions, scores] = await Promise.all([
    all<Row>(() => db().from('attempts').select(ATTEMPT_COLS).order('id')),
    all<Row>(() => db().from('answers').select('attempt_id,question_id,selected').order('attempt_id')),
    session.role === 'learner' ? Promise.resolve([] as Row[]) : db().rpc('staff_answer_marks').then(({ data }) => (data ?? []) as Row[]),
    session.role === 'learner' ? Promise.resolve([]) : all<Row>(() => db().from('notes').select('*').order('at')),
    session.role === 'learner' ? Promise.resolve([]) : all<Row>(() => db().from('decisions').select('*').order('at')),
    session.role === 'learner'
      ? db().rpc('my_results').then(({ data }) => new Map<string, number | null>((data ?? []).map((r: Row) => [r.attempt_id, r.score])))
      : db().rpc('staff_scores').then(({ data }) => new Map<string, number | null>((data ?? []).map((r: Row) => [r.attempt_id, r.score]))),
  ]);
  await sign('snapshots', rows.flatMap((r) => [r.live_snap_path, r.identity?.path]));
  const local = learnerExtra(host.get());
  return Object.fromEntries(rows.map((r) => [r.id, toAttempt(r, { answers, marks, notes, decisions, scores, users, local: local[r.id] })]));
}

async function loadEvents(attempts: Record<string, Attempt>) {
  const rows = await all<Row>(() => db().from('events').select('*').order('at'));
  await sign('snapshots', rows.map((r) => r.snapshot_path));
  return rows.map((r) => toEvent(r, attempts[r.attempt_id]?.hue ?? 210));
}

async function loadMessages() {
  return (await all<Row>(() => db().from('messages').select('*').order('at'))).map(toMessage);
}

async function loadAudit() {
  if (session.role !== 'admin') return [];
  const { data } = await db().from('audit').select('*').order('at', { ascending: false }).limit(1000);
  return (data ?? []).map(toAudit).reverse();
}

async function loadWeights(): Promise<RiskWeights> {
  const { data } = await db().from('settings').select('weights').eq('id', 1).maybeSingle();
  return (data?.weights as RiskWeights) ?? DEFAULT_WEIGHTS;
}

let loading: Promise<void> | null = null;
/** Full load after sign-in, and the periodic safety-net refresh. */
export function hydrate(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    try {
      const { data: now } = await db().rpc('server_now');
      if (now) skew = Date.parse(now as string) - Date.now();
      if (session.role === 'learner') await db().rpc('ensure_my_attempts');
      else fire(db().rpc('close_expired_attempts'));
      const users = await loadPeople();
      const [exams, qs, messages, audit, weights] = await Promise.all([loadExams(), loadQuestions(), loadMessages(), loadAudit(), loadWeights()]);
      const attempts = await loadAttempts(users);
      const events = await loadEvents(attempts);
      host.set(() => ({ users, exams, ...qs, attempts, events, messages, audit, weights }));
    } catch (e) {
      host.error('Could not load data from the server', (e as Error).message);
    } finally { loading = null; }
  })();
  return loading;
}

/* ------------------------- realtime + polling --------------------------- */
let channel: RealtimeChannel | null = null;
let poll: number | undefined;
let live = false;
const timers: Record<string, number> = {};
const lastRun: Record<string, number> = {};

function refresh(table: string) {
  // at most one reload per table every 1.5 s, however many rows change
  if (timers[table]) return;
  const wait = Math.max(250, 1500 - (Date.now() - (lastRun[table] ?? 0)));
  timers[table] = window.setTimeout(async () => {
    delete timers[table]; lastRun[table] = Date.now();
    try {
      if (table === 'attempts' || table === 'notes' || table === 'decisions') { const attempts = await loadAttempts(host.get().users); host.set(() => ({ attempts })); }
      else if (table === 'events') { const events = await loadEvents(host.get().attempts); host.set(() => ({ events })); }
      else if (table === 'messages') { const messages = await loadMessages(); host.set(() => ({ messages })); }
      else if (table === 'exams') { const [exams, qs] = await Promise.all([loadExams(), loadQuestions()]); host.set(() => ({ exams, ...qs })); }
      else if (table === 'people') { const users = await loadPeople(); host.set(() => ({ users })); }
      if (session.role === 'admin' && table !== 'people') { const audit = await loadAudit(); host.set(() => ({ audit })); }
    } catch { /* the next poll retries */ }
  }, wait);
}
export const refreshTable = refresh;

export function startLive() {
  stopLive();
  channel = db().channel('portal');
  for (const table of ['attempts', 'events', 'messages', 'exams', 'notes', 'decisions', 'questions']) {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => refresh(table === 'questions' ? 'exams' : table));
  }
  channel.subscribe((status) => { live = status === 'SUBSCRIBED'; });
  // Realtime carries changes within a second. The poll is a safety net (and keeps "disconnected" status current).
  const tick = () => {
    if (document.visibilityState === 'visible' || session.role === 'learner') { refresh('attempts'); refresh('messages'); if (!live) refresh('events'); }
    poll = window.setTimeout(tick, live ? 20_000 : 6_000);
  };
  poll = window.setTimeout(tick, 6_000);
}
export function stopLive() {
  if (channel) { void db().removeChannel(channel); channel = null; }
  window.clearTimeout(poll);
}

/* ------------------------------- writes --------------------------------- */
/** Sends a request without waiting for it. (A Supabase query only runs once it is awaited or then-ed.) */
function fire(q: PromiseLike<{ error: { message: string } | null }>, reload?: string) {
  q.then((r) => { if (r.error) { console.warn('[supabase]', r.error.message); if (reload) refresh(reload); } }, () => {});
}
async function run<T>(p: PromiseLike<{ data: T; error: { message: string } | null }>, what: string, after?: string[]): Promise<T | undefined> {
  const { data, error } = await p;
  if (error) { host.error(what, error.message); after?.forEach(refresh); return undefined; }
  after?.forEach(refresh);
  return data;
}

const pendingAnswers = new Map<string, string[]>();
const stateTimers = new Map<string, number>();
const statePatch = new Map<string, Row>();

function dataUrlToBlob(d: string) {
  const [head, b64] = d.split(',');
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return new Blob([buf], { type: head.slice(5).split(';')[0] || 'image/jpeg' });
}

async function upload(attemptId: string, dataUrl: string, kind: 'live' | 'periodic' | 'event' | 'identity'): Promise<string | undefined> {
  const path = kind === 'live' ? `${attemptId}/live.jpg` : `${attemptId}/${Date.now()}-${kind}.jpg`;
  const { error } = await db().storage.from('snapshots').upload(path, dataUrlToBlob(dataUrl), { contentType: 'image/jpeg', upsert: kind === 'live', cacheControl: '0' });
  if (error) return undefined;
  if (kind !== 'live' || !uploadedLive.has(attemptId)) { await db().rpc('register_snapshot', { p_attempt: attemptId, p_path: path, p_kind: kind }); if (kind === 'live') uploadedLive.add(attemptId); }
  return path;
}
const uploadedLive = new Set<string>();
const identityJobs = new Map<string, Promise<void>>();
const lastPeriodic = new Map<string, number>();

export const remote = {
  recordConsent: (attemptId: string, version: string, statement: string, ai: boolean) =>
    run(db().rpc('record_consent', { p_attempt: attemptId, p_version: version, p_statement: statement, p_ai: ai, p_user_agent: navigator.userAgent }), 'Could not record your consent'),

  async startAttempt(attemptId: string): Promise<string | null> {
    await identityJobs.get(attemptId); // the check-in photo is stored before the paper opens
    const { error } = await db().rpc('start_attempt', { p_attempt: attemptId });
    if (error) return error.message;
    const [attempts, qs] = await Promise.all([loadAttempts(host.get().users), loadQuestions()]);
    host.set(() => ({ attempts, ...qs }));
    return null;
  },

  async saveAnswer(attemptId: string, qid: string, opts: string[]) {
    const k = attemptId + '|' + qid;
    pendingAnswers.set(k, opts);
    const { error } = await db().rpc('save_answer', { p_attempt: attemptId, p_question: qid, p_options: opts });
    if (pendingAnswers.get(k) === opts) pendingAnswers.delete(k);
    if (error) { host.error('Your answer was not saved', error.message); refresh('attempts'); }
  },

  /** Position, marks, device state and heartbeat: sent at most every 800 ms per attempt. */
  attemptState(attemptId: string, p: Row) {
    statePatch.set(attemptId, { ...statePatch.get(attemptId), ...p });
    if (stateTimers.has(attemptId)) return;
    stateTimers.set(attemptId, window.setTimeout(() => {
      stateTimers.delete(attemptId);
      const patch = statePatch.get(attemptId) ?? {};
      statePatch.delete(attemptId);
      fire(db().rpc('update_attempt_state', { p_attempt: attemptId, p: patch }), 'attempts');
    }, 800));
  },

  identity(attemptId: string, status: string, dataUrl?: string) {
    const job = (async () => {
      const path = dataUrl ? await upload(attemptId, dataUrl, 'identity') : undefined;
      await run(db().rpc('update_attempt_state', { p_attempt: attemptId, p: { identity: { status, path } } }), 'Your identity photo was not saved');
    })();
    identityJobs.set(attemptId, job);
    return job;
  },

  async liveSnap(attemptId: string, dataUrl: string, everySec: number) {
    const path = await upload(attemptId, dataUrl, 'live');
    if (path) remote.attemptState(attemptId, { live_snap_path: path });
    const last = lastPeriodic.get(attemptId) ?? 0;
    if (Date.now() - last >= everySec * 1000) { lastPeriodic.set(attemptId, Date.now()); void upload(attemptId, dataUrl, 'periodic'); }
  },

  /** Returns the server's tab-switch count and whether the rules auto-submitted the exam. */
  async logEvent(attemptId: string, type: EventType, durationSec: number, dataUrl?: string): Promise<{ warning?: boolean; warnings?: number; tab_switches: number; limit: number; auto_submitted: boolean } | undefined> {
    const path = dataUrl ? await upload(attemptId, dataUrl, 'event') : undefined;
    const r = await run(db().rpc('log_event', { p_attempt: attemptId, p_type: type, p_duration: durationSec, p_severity: EVENT_META[type].severity, p_snapshot: path ?? null }), 'Could not record a proctoring event', ['events']);
    if ((r as Row)?.auto_submitted) refresh('attempts');
    return r as never;
  },

  submit: (attemptId: string, reason: 'learner' | 'timeout') => run(db().rpc('submit_attempt', { p_attempt: attemptId, p_reason: reason }), 'Could not submit', ['attempts']),

  async sendMessage(m: ChatMessage): Promise<string | undefined> {
    const row = { exam_id: m.examId, attempt_id: m.attemptId ?? null, from_role: m.from, from_name: m.fromName, kind: m.kind, text: m.text, needs_ack: !!m.needsAck, read_by_learner: m.from === 'learner', read_by_proctor: m.from !== 'learner' };
    const { data, error } = await db().from('messages').insert(row).select('id').single();
    if (error) { host.error('Message not sent', error.message); }
    refresh('messages');
    return data?.id;
  },
  autoReply: (messageId: string, text: string, ai: boolean) => run(db().rpc('auto_reply', { p_message: messageId, p_text: text, p_ai: ai }), 'Auto-reply failed', ['messages']),
  markRead: (ids: string[], who: 'learner' | 'proctor') => ids.length ? run(db().rpc('mark_read', { p_ids: ids, p_who: who }), 'Could not update messages') : undefined,
  ack: (id: string) => run(db().rpc('ack_message', { p_id: id }), 'Could not acknowledge', ['messages']),

  reviewEvents: (ids: string[], reviewed: boolean) => run(db().rpc('review_events', { p_ids: ids, p_reviewed: reviewed }), 'Could not update events', ['events']),
  proctorAction: (attemptId: string, action: string, value?: number, reason?: string) =>
    run(db().rpc('proctor_action', { p_attempt: attemptId, p_action: action, p_value: value ?? null, p_reason: reason ?? null }), 'Action failed', ['attempts', 'events']),
  addNote: (attemptId: string, text: string) => run(db().from('notes').insert({ attempt_id: attemptId, text }), 'Note not saved', ['notes']),
  decide: (attemptId: string, value: Decision, reason: string, note: string) =>
    run(db().rpc('record_decision', { p_attempt: attemptId, p_value: value, p_reason: reason, p_note: note }), 'Decision not saved', ['decisions']),

  async saveExam(e: Exam) {
    const ok = await run(db().from('exams').upsert(fromExam(e)), 'Exam not saved');
    if (ok === undefined) { refresh('exams'); return; }
    await db().from('exam_proctors').delete().eq('exam_id', e.id);
    if (e.proctorIds.length) await run(db().from('exam_proctors').insert(e.proctorIds.map((p) => ({ exam_id: e.id, proctor_id: p }))), 'Proctor assignment not saved');
    fire(db().from('audit').insert({ action: 'exam.save', target: e.id, detail: e.title, actor: session.userId }));
    refresh('exams');
  },
  /** Copies an exam into a new draft for a batch; resolves with its id, or an error message. */
  async copyExam(sourceId: string, batch: string): Promise<{ id?: string; error?: string }> {
    const { data, error } = await db().rpc('copy_exam', { p_source: sourceId, p_batch: batch });
    if (error) return { error: error.message };
    const exams = await loadExams();
    host.set(() => ({ exams }));
    return { id: (data as Row).id };
  },
  /** Saves a proctor's plan; resolves with the database's error message, or null. */
  async planExam(id: string, plan: ExamPlan): Promise<string | null> {
    const { error } = await db().rpc('plan_exam', { p_exam: id, p_plan: plan });
    refresh('exams');
    return error ? error.message : null;
  },
  deleteExam: (id: string) => run(db().from('exams').delete().eq('id', id), 'Exam not deleted', ['exams']),
  releaseResults: async (examId: string, released: boolean) => {
    await run(db().from('exams').update({ results_released: released }).eq('id', examId), 'Not saved', ['exams']);
    fire(db().from('audit').insert({ action: released ? 'results.release' : 'results.withdraw', target: examId, actor: session.userId }));
  },
  /** Questions and their keys, in batches of 200. Resolves with an error message, or null. */
  async saveQuestions(items: { question: Question; key: string[]; extra?: KeyExtra }[]): Promise<string | null> {
    for (let i = 0; i < items.length; i += 200) {
      const part = items.slice(i, i + 200);
      const q = await db().from('questions').upsert(part.map((x) => fromQuestion(x.question)));
      if (q.error) return q.error.message.includes('row-level security') ? 'You can only change questions you added yourself.' : q.error.message;
      const k = await db().from('answer_key').upsert(part.map((x) => ({ question_id: x.question.id, correct: x.key, tests: x.extra?.tests ?? [], model_answer: x.extra?.model ?? null })));
      if (k.error) return k.error.message;
    }
    fire(db().from('audit').insert({ action: items.length === 1 ? 'question.save' : 'question.import', target: items.length === 1 ? items[0].question.id : `${items.length} questions`, actor: session.userId }));
    refresh('exams');
    return null;
  },
  async deleteQuestion(id: string): Promise<string | null> {
    const { error, count } = await db().from('questions').delete({ count: 'exact' }).eq('id', id);
    refresh('exams');
    return error ? error.message : count ? null : 'You can only delete questions you added yourself.';
  },
  async addQuestionsToExam(examId: string, ids: string[]): Promise<string | null> {
    const { error } = await db().rpc('add_questions_to_exam', { p_exam: examId, p_ids: ids });
    refresh('exams');
    return error?.message ?? null;
  },
  async markAnswer(attemptId: string, qid: string, awarded: number, feedback: string): Promise<string | null> {
    const { error } = await db().rpc('mark_answer', { p_attempt: attemptId, p_question: qid, p_awarded: awarded, p_feedback: feedback });
    refresh('attempts');
    return error?.message ?? null;
  },
  async requestResume(attemptId: string, note: string): Promise<string | null> {
    const { error } = await db().rpc('request_resume', { p_attempt: attemptId, p_note: note });
    refresh('attempts'); refresh('messages');
    return error?.message ?? null;
  },
  async allowResume(attemptId: string, extraMin: number, resetTabs: boolean): Promise<string | null> {
    const { error } = await db().rpc('allow_resume', { p_attempt: attemptId, p_extra_min: extraMin, p_reset_tabs: resetTabs });
    refresh('attempts'); refresh('messages');
    return error?.message ?? null;
  },
  async resumeAttempt(attemptId: string): Promise<string | null> {
    const { error } = await db().rpc('resume_attempt', { p_attempt: attemptId });
    refresh('attempts');
    return error?.message ?? null;
  },
  /** A server function of this portal (/api/...), called with the user's own session; returns the status too. */
  async callApi(path: string, body: unknown): Promise<{ status: number; data: unknown }> {
    const { data: s } = await db().auth.getSession();
    try {
      const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token ?? ''}` }, body: JSON.stringify(body) });
      return { status: res.status, data: await res.json().catch(() => ({})) };
    } catch (e) { return { status: 0, data: { error: (e as Error).message } }; }
  },
  setWeights: (w: RiskWeights) => run(db().from('settings').update({ weights: w }).eq('id', 1), 'Settings not saved'),

  /* ---- admin: accounts (server-side, service role) ---- */
  async adminApi<T = Row>(path: string, body: unknown): Promise<{ data?: T; error?: string }> {
    const { data: s } = await db().auth.getSession();
    try {
      const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token ?? ''}` }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return { error: json.error ?? `Request failed (${res.status})` };
      return { data: json as T };
    } catch (e) { return { error: (e as Error).message }; }
  },
  async uploadLearnerPhoto(userId: string, file: Blob): Promise<string | null> {
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${userId}.${ext}`;
    const up = await db().storage.from('learner-photos').upload(path, file, { upsert: true, contentType: file.type || 'image/jpeg' });
    if (up.error) return up.error.message;
    const { error } = await db().from('learners').update({ photo_path: path }).eq('user_id', userId);
    signed.delete('learner-photos' + path);
    refresh('people');
    return error?.message ?? null;
  },
  async updateLearner(userId: string, p: { full_name?: string; phone?: string; batch?: string; learner_id?: string }) {
    const { error } = await db().from('learners').update(p).eq('user_id', userId);
    refresh('people');
    return error?.message ?? null;
  },
  refreshPeople: () => refresh('people'),
};

/* ----------------------- live video: connection messages ----------------------- */
export interface LiveSignalRow { id: number; attempt_id: string; session: string; kind: 'request' | 'offer' | 'answer' | 'close'; body: string | null }
export async function liveSend(attemptId: string, session: string, kind: LiveSignalRow['kind'], body?: string): Promise<string | null> {
  const { error } = await db().rpc('live_signal', { p_attempt: attemptId, p_session: session, p_kind: kind, p_body: body ?? null });
  return error ? error.message : null;
}
/** New connection messages for one attempt: Realtime when it is on, with a short poll as a safety net. */
export function liveListen(attemptId: string, cb: (r: LiveSignalRow) => void): () => void {
  let last = -1, stopped = false, timer: number | undefined, rt = false;
  const seen = new Set<number>();
  const take = (r: LiveSignalRow) => { if (seen.has(r.id)) return; seen.add(r.id); if (r.id > last) last = r.id; cb(r); };
  const fetchNew = async () => {
    const q = db().from('live_signals').select('id,attempt_id,session,kind,body').eq('attempt_id', attemptId).order('id').limit(50);
    const { data } = await (last >= 0 ? q.gt('id', last) : q.gte('created_at', new Date(Date.now() + skew - 20_000).toISOString()));
    if (stopped || !data) return;
    if (last < 0) last = 0;
    (data as LiveSignalRow[]).forEach(take);
  };
  const tick = async () => { try { await fetchNew(); } catch { /* next tick */ } if (!stopped) timer = window.setTimeout(tick, rt ? 8000 : 1500); };
  const ch = db().channel(`live-${attemptId}-${Math.random().toString(36).slice(2, 8)}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'live_signals', filter: `attempt_id=eq.${attemptId}` }, (p) => take(p.new as LiveSignalRow))
    .subscribe((s) => { rt = s === 'SUBSCRIBED'; });
  void tick();
  return () => { stopped = true; window.clearTimeout(timer); void db().removeChannel(ch); };
}

/** Reloads the attempts now (after a restart made a new one). */
export async function reloadAttempts() {
  const attempts = await loadAttempts(host.get().users);
  host.set(() => ({ attempts }));
}
