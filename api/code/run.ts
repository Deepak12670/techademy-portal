import type { SupabaseClient } from '@supabase/supabase-js';
import { adminClient, body, json } from '../_lib/admin.js';
import { judge0Configured, runTests } from '../_lib/judge0.js';
import { LANGUAGE_BY_ID } from '../../shared/languages.js';

/**
 * POST /api/code/run
 *  Learner, during the exam: { attemptId, questionId, language, code, stdin? }
 *    runs the code against the question's sample tests (or the learner's own input).
 *  Staff, while writing a question: { language, code, tests: [{input, output}] } or { language, code, stdin }
 * Answers 501 when no code runner is configured; the browser then runs JavaScript / Python itself.
 */
export async function POST(req: Request) {
  if (!judge0Configured()) return json({ error: 'The code runner is not set up (JUDGE0_URL).', configured: false }, 501);
  let db: SupabaseClient;
  try { db = adminClient(); } catch (e) { return json({ error: (e as Error).message }, 500); }
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: who } = token ? await db.auth.getUser(token) : { data: { user: null } };
  if (!who.user) return json({ error: 'Sign in first.' }, 401);

  const b = await body<{ attemptId?: string; questionId?: string; language?: string; code?: string; stdin?: string; tests?: { input: string; output: string }[] }>(req);
  if (!b?.language || !LANGUAGE_BY_ID[b.language]) return json({ error: 'Choose a language.' }, 400);
  if (!b.code?.trim()) return json({ error: 'Write some code first.' }, 400);
  if (b.code.length > 100_000) return json({ error: 'The code is too long (100,000 characters at most).' }, 400);
  if (b.stdin != null && b.stdin.length > 100_000) return json({ error: 'The input is too long.' }, 400);

  let tests: { input: string; output: string | null }[];
  if (b.attemptId) {
    const { data: a } = await db.from('attempts').select('learner, status, paused_at, question_order').eq('id', b.attemptId).maybeSingle();
    if (!a || a.learner !== who.user.id) return json({ error: 'Not your exam.' }, 403);
    if (!['in_progress', 'disconnected'].includes(a.status) || a.paused_at) return json({ error: 'The exam is not running.' }, 409);
    if (!b.questionId || !(a.question_order as string[]).includes(b.questionId)) return json({ error: 'That question is not in your paper.' }, 400);
    const { data: q } = await db.from('questions').select('type, coding').eq('id', b.questionId).maybeSingle();
    if (q?.type !== 'coding') return json({ error: 'Not a coding question.' }, 400);
    const langs: string[] = q.coding?.languages ?? [];
    if (langs.length && !langs.includes(b.language)) return json({ error: 'This language is not allowed for this question.' }, 400);
    tests = b.stdin != null ? [{ input: b.stdin, output: null }] : ((q.coding?.samples ?? []) as { input: string; output: string }[]).slice(0, 10);
  } else {
    const { data: st } = await db.from('staff').select('role').eq('user_id', who.user.id).maybeSingle();
    if (!st) return json({ error: 'Only staff can test code outside an exam.' }, 403);
    tests = b.stdin != null ? [{ input: b.stdin, output: null }] : (b.tests ?? []).slice(0, 25);
  }
  if (!tests.length) tests = [{ input: '', output: null }];
  return json({ engine: 'judge0', results: await runTests(b.language, b.code, tests) });
}
