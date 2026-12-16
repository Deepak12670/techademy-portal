import type { SupabaseClient } from '@supabase/supabase-js';
import { adminClient, body, json } from '../_lib/admin.js';
import { judge0Configured, runTests } from '../_lib/judge0.js';

/**
 * POST /api/code/grade  { attemptId, force? }
 * After the exam is submitted, runs each coding answer against the question's HIDDEN tests and stores
 * the marks (share of tests passed). Called by the learner's page after submitting and by staff
 * (force = run again). Hidden test inputs and outputs are never returned to a learner.
 */
export async function POST(req: Request) {
  if (!judge0Configured()) return json({ error: 'The code runner is not set up (JUDGE0_URL). Coding answers are marked by a proctor.', configured: false }, 501);
  let db: SupabaseClient;
  try { db = adminClient(); } catch (e) { return json({ error: (e as Error).message }, 500); }
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: who } = token ? await db.auth.getUser(token) : { data: { user: null } };
  if (!who.user) return json({ error: 'Sign in first.' }, 401);
  const b = await body<{ attemptId?: string; force?: boolean }>(req);
  if (!b?.attemptId) return json({ error: 'attemptId is missing' }, 400);

  const { data: a } = await db.from('attempts').select('id, exam_id, learner, status, question_order').eq('id', b.attemptId).maybeSingle();
  if (!a) return json({ error: 'No such attempt.' }, 404);
  const { data: st } = await db.from('staff').select('role').eq('user_id', who.user.id).maybeSingle();
  const staff = !!st && (st.role === 'admin' || !!(await db.from('exam_proctors').select('proctor_id').eq('exam_id', a.exam_id).eq('proctor_id', who.user.id).maybeSingle()).data);
  if (!staff && a.learner !== who.user.id) return json({ error: 'Not allowed.' }, 403);
  if (!['submitted', 'terminated'].includes(a.status)) return json({ error: 'Coding answers are graded after the exam is submitted.' }, 409);

  const order = a.question_order as string[];
  const { data: qs } = await db.from('questions').select('id, type').in('id', order).eq('type', 'coding');
  const ids = (qs ?? []).map((q) => q.id as string);
  if (!ids.length) return json({ graded: 0 });
  const [{ data: keys }, { data: answers }] = await Promise.all([
    db.from('answer_key').select('question_id, tests').in('question_id', ids),
    db.from('answers').select('question_id, selected, auto_result, marked_by').eq('attempt_id', a.id).in('question_id', ids),
  ]);
  const results: { questionId: string; passed: number; total: number }[] = [];
  for (const ans of answers ?? []) {
    const [lang, code] = (ans.selected as string[]) ?? [];
    if (!lang || !code?.trim()) continue;
    if (ans.auto_result && !(staff && b.force)) continue; // already graded
    const tests = ((keys ?? []).find((k) => k.question_id === ans.question_id)?.tests ?? []) as { input: string; output: string }[];
    if (!tests.length) continue;
    const runs = await runTests(lang, code, tests);
    const passed = runs.filter((r) => r.passed).length;
    const { error } = await db.rpc('set_code_result', {
      p_attempt: a.id, p_question: ans.question_id, p_passed: passed, p_total: tests.length, p_engine: 'judge0',
      p_detail: runs.map((r) => ({ status: r.passed ? 'passed' : r.status === 'ok' ? 'wrong answer' : r.statusText, time: r.timeMs ?? null })),
    });
    if (error) return json({ error: error.message }, 500);
    results.push({ questionId: ans.question_id, passed, total: tests.length });
  }
  if (staff) await db.from('audit').insert({ actor: who.user.id, actor_name: 'Code runner', role: 'system', action: 'code.grade', target: a.id, detail: `${results.length} answer(s)` });
  return json(staff ? { graded: results.length, results } : { graded: results.length });
}
