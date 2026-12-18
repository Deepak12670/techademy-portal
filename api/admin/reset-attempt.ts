import { adminClient, audit, body, json, requireAdmin, wipeAttempt } from '../_lib/admin.js';

/**
 * POST /api/admin/reset-attempt  { attemptId }
 * Admin only. Wipes one attempt so the learner can sit the exam again from the start (for test runs and
 * genuine retakes): its answers, events, consent, notes, decisions, messages and snapshots (database rows
 * and Storage files) are deleted. A fresh attempt is created when the learner next opens their exams.
 */
export async function POST(req: Request) {
  let db;
  try { db = adminClient(); } catch (e) { return json({ error: (e as Error).message }, 500); }
  const admin = await requireAdmin(req, db);
  if (admin instanceof Response) return admin;
  const b = await body<{ attemptId?: string }>(req);
  if (!b?.attemptId || !/^[0-9a-f-]{36}$/i.test(b.attemptId)) return json({ error: 'attemptId is missing' }, 400);

  const { data: a } = await db.from('attempts').select('id, exam_id, learner, live_snap_path, identity').eq('id', b.attemptId).maybeSingle();
  if (!a) return json({ error: 'No such attempt.' }, 404);
  const [{ data: l }, { data: e }] = await Promise.all([
    db.from('learners').select('full_name, learner_id').eq('user_id', a.learner).maybeSingle(),
    db.from('exams').select('code').eq('id', a.exam_id).maybeSingle(),
  ]);
  const w = await wipeAttempt(db, a);
  if (w.error) return json({ error: w.error }, 500);
  await audit(db, admin, 'attempt.reset', `${l?.full_name ?? a.learner} · ${e?.code ?? a.exam_id}`, `${w.removed} file(s) removed${w.failures.length ? '; ' + w.failures[0] : ''}`);
  return json({ ok: true, attemptId: w.newId, removedFiles: w.removed, failures: w.failures });
}
