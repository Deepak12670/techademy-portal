/**
 * Grading rules shared by the demo (in the browser) and the code runner (server).
 * In the portal, objective questions are graded by the database (grade_attempt in
 * supabase/migrations), which applies exactly these rules.
 */
interface Q { type: string; marks: number }

const squash = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
const NUM = /^-?\d+(\.\d+)?$/;

/** true / false for questions graded automatically; null for those marked by a person or the code runner. */
export function objectiveCorrect(q: Q, key: string[] | undefined, sel: string[] | undefined): boolean | null {
  if (q.type === 'descriptive' || q.type === 'coding') return null;
  if (!sel?.length || !key?.length) return false;
  if (q.type === 'fill') return key.some((k) => squash(k) === squash(sel[0] ?? ''));
  if (q.type === 'numeric') {
    const v = (sel[0] ?? '').trim(), want = (key[0] ?? '').trim();
    if (!NUM.test(v) || !NUM.test(want)) return false;
    return Math.abs(Number(v) - Number(want)) <= Number(key[1] ?? 0) + 1e-9;
  }
  return sel.length === key.length && sel.every((x) => key.includes(x));
}

/** Program output compared line by line, ignoring trailing spaces and blank lines at the end. */
export function outputsMatch(actual: string, expected: string) {
  const clean = (s: string) => s.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '');
  return clean(actual) === clean(expected);
}

/** Has the learner given an answer to this question? */
export function isAnswered(type: string, sel: string[] | undefined) {
  if (!sel?.length) return false;
  if (type === 'coding') return (sel[1] ?? '').trim().length > 0;
  return sel.some((x) => x.trim().length > 0);
}

/** Marks for a coding answer from the share of hidden tests passed (partial credit, 2 decimals). */
export const codingMarks = (marks: number, passed: number, total: number) => (total ? Math.round((marks * passed * 100) / total) / 100 : 0);

/** A paper's question order: the MCQs (every non-coding question) first, then the coding questions. Keeps the given order inside each section. */
export function codingLast<T>(ids: T[], isCoding: (id: T) => boolean): T[] {
  return [...ids.filter((id) => !isCoding(id)), ...ids.filter((id) => isCoding(id))];
}

export const TYPE_LABEL: Record<string, string> = {
  single: 'Single choice', multi: 'Multiple choice', truefalse: 'True / False', fill: 'Fill in the blank', numeric: 'Numeric', descriptive: 'Descriptive', coding: 'Coding',
};
