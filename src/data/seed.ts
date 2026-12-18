import type { AnswerMark, Attempt, AuditEntry, ChatMessage, EventType, Exam, KeyExtra, Question, ProctorEvent, User } from '../lib/types';
import { QUESTIONS as CLOUD_QUESTIONS } from './questions';
import { ANSWER_KEY as CLOUD_KEY } from './answerKey';
import MIXED from './mixed.json';
import CODING from './coding.json';
import { codingLast, codingMarks } from '../../shared/grading';

/** The mixed-format practice exam: every question format, including two coding questions. */
type MixedQ = Question & { key?: string[]; tests?: { input: string; output: string }[]; model?: string };
const MIXED_QS = MIXED.questions as unknown as MixedQ[];
/** Coding questions added after the MCQs of every cloud exam (two per exam), with a reference solution for the simulated candidates. */
type CodingQ = Question & { tests: { input: string; output: string }[]; solution: string };
const CODING_QS = CODING.questions as unknown as CodingQ[];
export const SOLUTIONS: Record<string, string> = Object.fromEntries(CODING_QS.map((q) => [q.id, q.solution]));
const QUESTIONS: Question[] = [...CLOUD_QUESTIONS, ...MIXED_QS.map(({ key: _k, tests: _t, model: _m, ...q }) => q as Question), ...CODING_QS.map(({ tests: _t, solution: _s, ...q }) => q as Question)];
const ANSWER_KEY: Record<string, string[]> = { ...CLOUD_KEY, ...Object.fromEntries(MIXED_QS.map((q) => [q.id, q.key ?? []])) };
const KEY_EXTRA: Record<string, KeyExtra> = {
  ...Object.fromEntries(MIXED_QS.filter((q) => q.tests || q.model).map((q) => [q.id, { tests: q.tests, model: q.model }])),
  ...Object.fromEntries(CODING_QS.map((q) => [q.id, { tests: q.tests }])),
};
const isCodingQ = (qid: string) => QUESTIONS.find((q) => q.id === qid)?.type === 'coding';
import { EVENT_META, isWarningType } from '../lib/risk';

/** Small deterministic PRNG so the demo looks the same on every load. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(arr: T[], r: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const NAMES = [
  'Aisha Khan', 'Ben Carter', 'Chen Wei', 'Diego Alvarez', 'Elena Petrova', 'Farah Siddiqui', 'Gabriel Costa', 'Hana Suzuki',
  'Ivan Novak', 'Jasmine Patel', 'Kwame Mensah', 'Lucia Romero', 'Mohammed Al-Farsi', 'Nora Lindqvist', 'Omar Haddad', 'Priya Nair',
  'Quinn Taylor', 'Rahul Verma', 'Sofia Rossi', 'Tariq Aziz', 'Uma Krishnan', 'Victor Dubois', 'Wen Li', 'Ximena Torres',
  'Yusuf Demir', 'Zara Ahmed', 'Arjun Mehta', 'Bianca Silva', 'Caleb Brooks', 'Divya Reddy', 'Ethan Clarke', 'Fatima Noor',
  'George Okafor', 'Hiro Tanaka', 'Isla Murray', 'Jamal Wright', 'Kavya Iyer', 'Liam O’Connor', 'Maya Goldberg', 'Nikhil Rao',
  'Olivia Grant', 'Pedro Santos', 'Rina Sato', 'Samuel Adeyemi', 'Tanvi Shah', 'Uriel Mendes', 'Vera Ivanova', 'Will Harper',
  'Anika Bose', 'Bruno Ferreira', 'Chloe Martin', 'Dev Malhotra',
];

export const DEMO = {
  learnerEmail: 'alex.morgan@learner.demo',
  proctorEmail: 'jordan.lee@techademy.demo',
  adminEmail: 'sam.rivera@techademy.demo',
};

export interface SeedState {
  users: User[];
  questions: Question[];
  answerKey: Record<string, string[]>;
  /** hidden test cases and model answers (staff only) */
  keyExtra: Record<string, KeyExtra>;
  exams: Exam[];
  attempts: Record<string, Attempt>;
  events: ProctorEvent[];
  messages: ChatMessage[];
  audit: AuditEntry[];
  profiles: Record<string, 'clean' | 'nervous' | 'suspect'>;
  liveExamStartedAt: number;
}

const scenes: Record<EventType, 'two' | 'empty' | 'away' | 'dark' | 'screen' | 'talking' | 'normal'> = {
  multiple_faces: 'two', no_face: 'empty', looking_away: 'away', tab_switch: 'screen', fullscreen_exit: 'screen',
  mic_off: 'normal', camera_off: 'dark', screen_share_off: 'screen', voice: 'talking', inactivity: 'normal', network_lost: 'dark', copy_paste: 'screen',
  identity_mismatch: 'normal',
};

export function sceneFor(t: EventType) {
  return scenes[t];
}

const defaultRules = { webcam: true, microphone: true, fullscreen: true, tabSwitchLimit: 5, snapshotSeconds: 150, noiseThreshold: 45, lookAwaySeconds: 6 };

export function buildSeed(now = Date.now()): SeedState {
  const r = rng(20261215);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const id = (p: string) => `${p}-${Math.floor(r() * 1e9).toString(36)}`;

  const users: User[] = [
    { id: 'u-alex', name: 'Alex Morgan', email: DEMO.learnerEmail, role: 'learner', candidateId: 'CC-10001', batch: 'CC-2026-B4', avatarHue: 210 },
    { id: 'u-jordan', name: 'Jordan Lee', email: DEMO.proctorEmail, role: 'proctor' },
    { id: 'u-mira', name: 'Mira Kapoor', email: 'mira.kapoor@techademy.demo', role: 'proctor' },
    { id: 'u-tom', name: 'Tomás Ortega', email: 'tomas.ortega@techademy.demo', role: 'proctor' },
    { id: 'u-sam', name: 'Sam Rivera', email: DEMO.adminEmail, role: 'admin' },
  ];
  NAMES.forEach((name, i) => {
    users.push({
      id: `u-${i}`, name, role: 'learner',
      email: name.toLowerCase().replace(/[^a-z ]/g, '').replace(' ', '.') + '@learner.demo',
      candidateId: `CC-${10100 + i * 7}`, batch: i < 48 ? 'CC-2026-B4' : 'CC-2026-B5', avatarHue: Math.floor(r() * 360),
    });
  });

  const today = new Date(now);
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const addDays = (n: number) => { const d = new Date(now); d.setDate(d.getDate() + n); return ymd(d); };
  const hhmm = (t: number) => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

  const liveExamStartedAt = now - 14 * 60_000;
  const allIds = CLOUD_QUESTIONS.map((q) => q.id);
  const exams: Exam[] = [
    {
      id: 'EX-2412', code: 'SAA-P01', title: 'Techademy Cloud Solutions Architect – Associate (Practice)', batch: 'CC-2026-B4', date: ymd(today),
      windowStart: hhmm(liveExamStartedAt - 15 * 60_000), windowEnd: hhmm(liveExamStartedAt + 150 * 60_000), durationMin: 60,
      questionIds: allIds, shuffle: true, rules: { ...defaultRules, practiceRestart: true }, status: 'live', proctorIds: ['u-jordan', 'u-mira'], resultsReleased: false, passMark: 70,
    },
    {
      id: 'EX-2398', code: 'CPF-M02', title: 'Techademy Cloud Practitioner Foundations', batch: 'CC-2026-B4', date: addDays(-7),
      windowStart: '10:00', windowEnd: '13:00', durationMin: 45, questionIds: allIds.slice(0, 20), shuffle: true,
      rules: { ...defaultRules }, status: 'closed', proctorIds: ['u-jordan'], resultsReleased: true, passMark: 65,
    },
    {
      id: 'EX-2420', code: 'DVA-P01', title: 'Techademy Cloud Developer – Associate (Practice)', batch: 'CC-2026-B5', date: addDays(4),
      windowStart: '14:00', windowEnd: '17:00', durationMin: 75, questionIds: allIds.filter((_, i) => i % 2 === 0), shuffle: true,
      rules: { ...defaultRules, microphone: false }, status: 'scheduled', proctorIds: ['u-tom'], resultsReleased: false, passMark: 72,
    },
    {
      id: 'EX-2425', code: 'SEC-P01', title: 'Techademy Cloud Security Fundamentals (Practice)', batch: 'CC-2026-B4', date: addDays(2),
      windowStart: '10:00', windowEnd: '12:15', durationMin: 50, questionIds: allIds.filter((_, i) => i % 3 !== 2), shuffle: true,
      rules: { ...defaultRules }, status: 'scheduled', proctorIds: ['u-jordan'], resultsReleased: false, passMark: 70,
      // two time slots, the batch split between them (Alex in Slot 1)
      slots: (() => { const ids = users.filter((u) => u.role === 'learner' && u.batch === 'CC-2026-B4').map((u) => u.id), h = Math.ceil(ids.length / 2); return [
        { id: 'slot-2425-1', label: 'Slot 1', start: '10:00', end: '11:00', learnerIds: ids.slice(0, h) },
        { id: 'slot-2425-2', label: 'Slot 2', start: '11:15', end: '12:15', learnerIds: ids.slice(h) },
      ]; })(),
    },
    {
      id: 'EX-2428', code: 'NET-M01', title: 'Techademy Cloud Networking Mock Assessment', batch: 'CC-2026-B4', date: addDays(6),
      windowStart: '15:00', windowEnd: '18:00', durationMin: 65, questionIds: allIds.slice(4), shuffle: true,
      rules: { ...defaultRules }, status: 'scheduled', proctorIds: ['u-mira', 'u-jordan'], resultsReleased: false, passMark: 75,
    },
    {
      id: 'EX-2431', code: 'SOA-M01', title: 'Techademy Cloud SysOps Mock Assessment', batch: 'CC-2026-B5', date: addDays(11),
      windowStart: '09:30', windowEnd: '12:30', durationMin: 90, questionIds: [], shuffle: true,
      rules: { ...defaultRules }, status: 'draft', proctorIds: [], resultsReleased: false, passMark: 70,
    },
    {
      ...(({ dayOffset: _d, ...e }) => e)(MIXED.exam), status: 'live', date: ymd(today), questionIds: MIXED_QS.map((q) => q.id),
      rules: { ...defaultRules, ...MIXED.exam.rules }, proctorIds: ['u-jordan', 'u-mira'], resultsReleased: false,
    },
  ];
  // two coding questions after the MCQs in every cloud exam
  const pairs = CODING.exams as Record<string, string[]>;
  exams.forEach((e) => { if (pairs[e.id]) e.questionIds = [...e.questionIds, ...pairs[e.id]]; });
  /** a candidate's paper: MCQs shuffled, then the coding questions */
  const paper = (ids: string[]) => codingLast(shuffle(ids, r), isCodingQ);
  /** score of a finished paper; coding answers get marks from the share of hidden tests passed */
  const scorePaper = (order: string[], answers: Record<string, string[]>, marks: Record<string, AnswerMark>, at: number) => {
    let got = 0, total = 0;
    order.forEach((q) => {
      const m = QUESTIONS.find((x) => x.id === q)!.marks;
      total += m;
      if (isCodingQ(q)) {
        const code = answers[q]?.[1];
        if (!code) return;
        const n = KEY_EXTRA[q]?.tests?.length ?? 0;
        const passed = code === SOLUTIONS[q] ? n : Math.floor(r() * n);
        marks[q] = { awarded: codingMarks(m, passed, n), auto: { passed, total: n, engine: 'browser', at } };
        got += marks[q].awarded!;
      } else if (sameSet(answers[q], ANSWER_KEY[q])) got += m;
    });
    return Math.round((got / total) * 100);
  };

  const attempts: Record<string, Attempt> = {};
  const events: ProctorEvent[] = [];
  const profiles: SeedState['profiles'] = {};
  const learners = users.filter((u) => u.role === 'learner' && u.id !== 'u-alex');

  const makeEvent = (attemptId: string, type: EventType, at: number, hue: number): ProctorEvent => {
    const dur = type === 'no_face' ? 4 + Math.floor(r() * 25) : type === 'looking_away' ? 6 + Math.floor(r() * 14)
      : type === 'voice' ? 5 + Math.floor(r() * 12) : type === 'network_lost' ? 8 + Math.floor(r() * 40) : type === 'camera_off' ? 10 + Math.floor(r() * 30) : 0;
    return { id: id('ev'), attemptId, type, at, durationSec: dur, severity: EVENT_META[type].severity, simulated: true, reviewed: false, warning: isWarningType(type), snapshot: { scene: sceneFor(type), hue } };
  };

  const pools: Record<string, EventType[]> = {
    clean: ['looking_away', 'inactivity', 'fullscreen_exit'],
    nervous: ['looking_away', 'looking_away', 'no_face', 'fullscreen_exit', 'tab_switch', 'network_lost', 'voice'],
    suspect: ['tab_switch', 'tab_switch', 'multiple_faces', 'voice', 'no_face', 'looking_away', 'copy_paste', 'camera_off'],
  };

  const answerFor = (qid: string, skill: number) => {
    if (isCodingQ(qid)) return ['python', r() < skill ? SOLUTIONS[qid] ?? 'print(0)' : 'n = int(input())\nprint(n)'];
    const key = ANSWER_KEY[qid];
    if (r() < skill) return key.slice();
    const q = QUESTIONS.find((x) => x.id === qid)!;
    const wrong = q.options.map((o) => o.id).filter((o) => !key.includes(o));
    return q.type === 'multi' ? [key[0], pick(wrong)] : [pick(wrong)];
  };

  // ---- Live exam: 48 candidates of batch B4
  const live = exams[0];
  learners.filter((u) => u.batch === 'CC-2026-B4').forEach((u, i) => {
    const prof = i % 11 === 3 || i === 7 ? 'suspect' : r() < 0.22 ? 'nervous' : 'clean';
    const aid = `AT-${live.id}-${u.candidateId}`;
    profiles[aid] = prof;
    const startedAt = liveExamStartedAt + Math.floor(r() * 4 * 60_000);
    const order = paper(live.questionIds);
    const status = i === 12 || i === 30 || i === 41 ? 'submitted' : i === 22 ? 'disconnected' : 'in_progress';
    const answered = status === 'submitted' ? order.length : Math.floor(4 + r() * 12);
    const skill = 0.45 + r() * 0.5;
    const answers: Record<string, string[]> = {};
    order.slice(0, answered).forEach((q) => (answers[q] = answerFor(q, skill)));
    const hue = u.avatarHue ?? 200;
    const a: Attempt = {
      id: aid, examId: live.id, userId: u.id, attemptNo: 1, status, startedAt,
      submittedAt: status === 'submitted' ? now - Math.floor(r() * 3 * 60_000) : undefined,
      extraSec: 0, pausedMs: 0, questionOrder: order, currentIndex: Math.min(answered, order.length - 1), answers,
      marked: order.slice(0, answered).filter(() => r() < 0.08), flagged: false,
      identity: { status: r() < 0.04 ? 'mismatch' : 'verified', simulated: true },
      camera: status === 'disconnected' ? 'off' : 'on', mic: 'on', face: 'ok',
      lastActivity: status === 'submitted' ? 'Exam submitted' : status === 'disconnected' ? 'Connection lost' : `Answering question ${answered + 1}`,
      lastActivityAt: now - Math.floor(r() * 50_000), hue, live: false, notes: [],
    };
    if (status === 'submitted') { a.marks = {}; a.score = scorePaper(order, answers, a.marks, a.submittedAt!); }
    attempts[aid] = a;
    const n = prof === 'suspect' ? 5 + Math.floor(r() * 5) : prof === 'nervous' ? 2 + Math.floor(r() * 3) : Math.floor(r() * 2);
    for (let k = 0; k < n; k++) {
      const t = pick(pools[prof]);
      events.push(makeEvent(aid, t, startedAt + Math.floor(r() * (now - startedAt - 20_000)), hue));
    }
    if (a.identity.status === 'mismatch') events.push(makeEvent(aid, 'identity_mismatch', startedAt - 60_000, hue));
    if (status === 'disconnected') events.push(makeEvent(aid, 'network_lost', now - 70_000, hue));
  });

  // demo learner: assigned, not yet started
  attempts['AT-EX-2412-CC-10001'] = {
    id: 'AT-EX-2412-CC-10001', examId: live.id, userId: 'u-alex', attemptNo: 1, status: 'not_started', extraSec: 0, pausedMs: 0,
    questionOrder: [], currentIndex: 0, answers: {}, marked: [], flagged: false, identity: { status: 'not_checked', simulated: true },
    camera: 'off', mic: 'off', face: 'unknown', lastActivity: 'Not started', lastActivityAt: now, hue: 210, live: true, notes: [],
  };
  attempts['AT-EX-2440-CC-10001'] = { ...attempts['AT-EX-2412-CC-10001'], id: 'AT-EX-2440-CC-10001', examId: 'EX-2440' };

  // ---- Closed exam: completed attempts with decisions (for review + reports)
  const past = exams[1];
  const pastDay = new Date(past.date + 'T10:05:00').getTime();
  learners.filter((u) => u.batch === 'CC-2026-B4').slice(0, 42).forEach((u, i) => {
    const aid = `AT-${past.id}-${u.candidateId}`;
    const prof = i === 5 || i === 19 ? 'suspect' : r() < 0.2 ? 'nervous' : 'clean';
    const startedAt = pastDay + Math.floor(r() * 10 * 60_000);
    const order = paper(past.questionIds);
    const skill = 0.4 + r() * 0.55;
    const answers: Record<string, string[]> = {};
    order.forEach((q) => (answers[q] = answerFor(q, q === 'Q105' ? 0.97 : q === 'Q112' ? 0.2 : skill)));
    const marks: Record<string, AnswerMark> = {};
    const score = scorePaper(order, answers, marks, startedAt + 40 * 60_000);
    const hue = u.avatarHue ?? 200;
    const a: Attempt = {
      id: aid, examId: past.id, userId: u.id, attemptNo: 1, status: 'submitted', startedAt, submittedAt: startedAt + (25 + Math.floor(r() * 19)) * 60_000,
      extraSec: 0, pausedMs: 0, questionOrder: order, currentIndex: order.length - 1, answers, marks, marked: [], score, flagged: prof === 'suspect',
      identity: { status: 'verified', simulated: true }, camera: 'on', mic: 'on', face: 'ok', lastActivity: 'Exam submitted', lastActivityAt: startedAt + 40 * 60_000,
      hue, live: false, notes: [],
    };
    const n = prof === 'suspect' ? 7 + Math.floor(r() * 4) : prof === 'nervous' ? 2 + Math.floor(r() * 3) : Math.floor(r() * 2);
    for (let k = 0; k < n; k++) events.push(makeEvent(aid, pick(pools[prof]), startedAt + Math.floor(r() * 38 * 60_000), hue));
    if (i < 30) {
      const mal = prof === 'suspect' && i === 5;
      a.decision = {
        value: mal ? 'malpractice' : 'cleared', by: 'Jordan Lee', at: a.submittedAt! + 3600_000,
        reason: mal ? 'Second person visible in 4 snapshots' : 'No integrity concerns',
        note: mal ? 'A second face appears in four snapshots between 10:12 and 10:31, together with repeated tab switching. Learner did not respond to two warnings.' : 'Brief look-away events consistent with thinking. Nothing of concern.',
      };
    }
    attempts[aid] = a;
  });

  const messages: ChatMessage[] = [
    { id: 'm1', examId: live.id, from: 'proctor', fromName: 'Jordan Lee', kind: 'announcement', text: 'Welcome. The exam is proctored. Please keep your face visible and stay in full screen. Good luck!', at: liveExamStartedAt + 60_000, readByLearner: false, readByProctor: true },
  ];
  const sus = Object.values(attempts).filter((a) => a.examId === live.id && profiles[a.id] === 'suspect');
  if (sus[0]) {
    messages.push(
      { id: 'm2', examId: live.id, attemptId: sus[0].id, from: 'learner', fromName: users.find((u) => u.id === sus[0].userId)!.name, kind: 'message', text: 'My screen flickered and went out of full screen, sorry.', at: now - 5 * 60_000, readByLearner: true, readByProctor: false },
    );
  }
  const audit: AuditEntry[] = [
    { id: 'a1', at: liveExamStartedAt - 20 * 60_000, actor: 'Sam Rivera', role: 'admin', action: 'exam.publish', target: 'EX-2412' },
    { id: 'a2b', at: liveExamStartedAt - 30 * 60_000, actor: 'Sam Rivera', role: 'admin', action: 'exam.publish', target: 'EX-2425' },
    { id: 'a2c', at: liveExamStartedAt - 28 * 60_000, actor: 'Sam Rivera', role: 'admin', action: 'exam.publish', target: 'EX-2428' },
    { id: 'a2', at: liveExamStartedAt - 18 * 60_000, actor: 'Sam Rivera', role: 'admin', action: 'proctor.assign', target: 'EX-2412', detail: 'Jordan Lee, Mira Kapoor' },
    { id: 'a3', at: liveExamStartedAt + 60_000, actor: 'Jordan Lee', role: 'proctor', action: 'announcement.send', target: 'EX-2412' },
  ];

  return { users, questions: QUESTIONS, answerKey: { ...ANSWER_KEY }, keyExtra: { ...KEY_EXTRA }, exams, attempts, events, messages, audit, profiles, liveExamStartedAt };
}

export function sameSet(a: string[] | undefined, b: string[] | undefined) {
  if (!a || !b || a.length !== b.length) return false;
  return a.every((x) => b.includes(x));
}
