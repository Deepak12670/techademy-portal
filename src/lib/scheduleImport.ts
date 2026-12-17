/**
 * A batch's exam schedule from a table (CSV or Excel), one row per learner or per slot:
 *   exam_code, date, slot, start, end, learner_id
 * Rows without a slot set one window for the whole batch. Rows with a slot create that slot;
 * learner_id (or email) puts that learner in it. Slots with no learners listed split the batch evenly.
 */
import type { Exam, ExamPlan, ExamSlot, User } from './types';
import { applyPlan, planProblem } from './store';

export const SCHEDULE_COLUMNS = ['exam_code', 'date', 'slot', 'start', 'end', 'learner_id'];

export function scheduleTemplate(batch: string, exams: Exam[], learners: User[]) {
  const code = exams[0]?.code ?? 'SEC-P01', code2 = exams[1]?.code ?? 'NET-M01';
  const d = new Date(Date.now() + 7 * 86400000), ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const ids = learners.slice(0, 4).map((u) => u.candidateId ?? u.email);
  return [
    SCHEDULE_COLUMNS.join(','),
    `${code},${ymd},Slot 1,09:00,10:30,${ids[0] ?? 'CC-10001'}`,
    `${code},${ymd},Slot 1,09:00,10:30,${ids[1] ?? 'CC-10002'}`,
    `${code},${ymd},Slot 2,11:00,12:30,${ids[2] ?? 'CC-10003'}`,
    `${code},${ymd},Slot 2,11:00,12:30,${ids[3] ?? 'CC-10004'}`,
    `${code2},${ymd},,15:00,18:00,`,
    '',
  ].join('\n').replace(/^/, `# Schedule for batch ${batch}. One row per learner and slot. Leave slot empty for one window for everyone. Lines starting with # are ignored.\n`);
}

const ALIAS: Record<string, string> = {
  exam_code: 'exam', exam: 'exam', code: 'exam', exam_id: 'exam', exam_name: 'exam',
  date: 'date', day: 'date', exam_date: 'date', exam_day: 'date',
  slot: 'slot', slot_name: 'slot', session: 'slot', shift: 'slot', batch_slot: 'slot',
  start: 'start', opens: 'start', start_time: 'start', from: 'start', open: 'start', starts: 'start',
  end: 'end', closes: 'end', end_time: 'end', to: 'end', close: 'end', ends: 'end',
  learner_id: 'learner', learner: 'learner', candidate_id: 'learner', candidate: 'learner', email: 'learner', learner_email: 'learner', id: 'learner',
};

/** "9:00", "09:00", "9.00", "9:00 AM", "14:30:00" → "HH:MM", or null */
export function normTime(v: string): string | null {
  const m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?$/i.exec(v.trim());
  if (!m) return null;
  let h = +m[1]; const min = +m[2];
  if (m[3]) { const pm = /^p/i.test(m[3]); if (h < 1 || h > 12) return null; h = (h % 12) + (pm ? 12 : 0); }
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}
/** "2026-12-28", "28/12/2026", "28-12-2026", "2026-12-28 00:00" → "YYYY-MM-DD", or null */
export function normDate(v: string): string | null {
  const t = v.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

/** Each learner id goes to the slot with the fewest learners, in order. */
export function splitEvenly(slots: ExamSlot[], learnerIds: string[]): ExamSlot[] {
  if (!slots.length) return slots;
  const per = Math.ceil(learnerIds.length / slots.length);
  return slots.map((x, i) => ({ ...x, learnerIds: learnerIds.slice(i * per, (i + 1) * per) }));
}

export interface PlannedExam { exam: Exam; plan: ExamPlan; summary: string; learners: number; note?: string; problem: string | null }

export function parseSchedule(rows: string[][], batch: string, exams: Exam[], users: User[], canPlan: (e: Exam) => boolean): { plans: PlannedExam[]; errors: string[] } {
  const errors: string[] = [];
  const body = rows.filter((r) => r.some((c) => c.trim()) && !/^\s*#/.test(r[0] ?? ''));
  if (!body.length) return { plans: [], errors: ['The file is empty.'] };
  const head = body[0].map((h) => ALIAS[h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')] ?? '');
  for (const need of ['exam', 'date', 'start', 'end']) if (!head.includes(need)) errors.push(`The first row must name the columns. "${need === 'exam' ? 'exam_code' : need}" is missing (columns: ${SCHEDULE_COLUMNS.join(', ')}).`);
  if (errors.length) return { plans: [], errors };
  const col = (r: string[], k: string) => (head.indexOf(k) >= 0 ? (r[head.indexOf(k)] ?? '').trim() : '');
  const learners = users.filter((u) => u.role === 'learner' && u.batch === batch);
  const byKey = new Map<string, User>();
  learners.forEach((u) => { if (u.candidateId) byKey.set(u.candidateId.toLowerCase(), u); byKey.set(u.email.toLowerCase(), u); });

  type Group = { exam: Exam; date?: string; window?: [string, string]; slots: Map<string, ExamSlot>; listed: boolean };
  const groups = new Map<string, Group>();
  body.slice(1).forEach((r, i) => {
    const line = i + 2, code = col(r, 'exam');
    if (!code) return void errors.push(`Row ${line}: exam_code is empty.`);
    const exam = exams.find((e) => e.code.toLowerCase() === code.toLowerCase() || e.id.toLowerCase() === code.toLowerCase());
    if (!exam) return void errors.push(`Row ${line}: there is no exam "${code}".`);
    if (!canPlan(exam)) return void errors.push(`Row ${line}: ${exam.code} is live, closed or not one of your exams, so it cannot be planned.`);
    const date = normDate(col(r, 'date')), start = normTime(col(r, 'start')), end = normTime(col(r, 'end'));
    if (!date) return void errors.push(`Row ${line}: "${col(r, 'date')}" is not a date (use 2026-12-28 or 28/12/2026).`);
    if (!start || !end) return void errors.push(`Row ${line}: start and end must be times like 09:00 or 2:30 PM.`);
    const g: Group = groups.get(exam.id) ?? { exam, slots: new Map(), listed: false };
    groups.set(exam.id, g);
    if (g.date && g.date !== date) return void errors.push(`Row ${line}: ${exam.code} has two different dates (${g.date} and ${date}). One exam has one day.`);
    g.date = date;
    const slot = col(r, 'slot'), who = col(r, 'learner');
    if (!slot) {
      if (g.window && (g.window[0] !== start || g.window[1] !== end)) return void errors.push(`Row ${line}: ${exam.code} has two different windows.`);
      g.window = [start, end];
      return;
    }
    let x = g.slots.get(slot.toLowerCase());
    if (!x) { x = { id: crypto.randomUUID(), label: slot, start, end, learnerIds: [] }; g.slots.set(slot.toLowerCase(), x); }
    else if (x.start !== start || x.end !== end) return void errors.push(`Row ${line}: slot "${slot}" of ${exam.code} has two different times.`);
    if (who) {
      const u = byKey.get(who.toLowerCase());
      if (!u) return void errors.push(`Row ${line}: learner "${who}" is not in batch ${batch}.`);
      g.listed = true;
      for (const other of g.slots.values()) if (other !== x && other.learnerIds.includes(u.id)) return void errors.push(`Row ${line}: ${u.name} is already in slot "${other.label}".`);
      if (!x.learnerIds.includes(u.id)) x.learnerIds.push(u.id);
    }
  });

  const plans: PlannedExam[] = [...groups.values()].map((g) => {
    let slots = [...g.slots.values()].sort((a, b) => a.start.localeCompare(b.start));
    let note: string | undefined;
    if (slots.length && g.window) note = 'Rows without a slot were ignored because this exam has slots.';
    if (slots.length && !g.listed) { slots = splitEvenly(slots, learners.map((u) => u.id)); note = `No learners were listed, so the ${learners.length} learners of ${batch} were split evenly.`; }
    const plan: ExamPlan = slots.length ? { batch, date: g.date, slots } : { batch, date: g.date, windowStart: g.window?.[0], windowEnd: g.window?.[1], slots: [] };
    const next = applyPlan(g.exam, plan);
    const n = slots.reduce((t, x) => t + x.learnerIds.length, 0);
    return {
      exam: g.exam, plan, note, learners: slots.length ? n : learners.length,
      summary: slots.length ? slots.map((x) => `${x.label} ${x.start}–${x.end}`).join(' · ') : `${next.windowStart}–${next.windowEnd}, one window`,
      problem: planProblem(g.exam, next, users),
    };
  });
  return { plans, errors };
}
