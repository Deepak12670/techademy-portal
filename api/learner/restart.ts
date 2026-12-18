import { adminClient, audit, body, json, requireUser, wipeAttempt } from '../_lib/admin.js';

/**
 * POST /api/learner/restart  { attemptId }
 * A learner restarts their own attempt of a practice exam from the very first step (consent, system check,
 * identity photo, then the exam). Allowed only when the exam's rule "Learners may restart (practice)" is on
 * and the exam is live. Everything recorded in the old attempt is deleted, as for an admin reset.
 */
export async function POST(req: Request) {
  let db;
  try { db = adminClient(); } catch (e) { return json({ error: (e as Error).message }, 500); }
  const user = await requireUser(req, db);
  if (user instanceof Response) return user;
  const b = await body<{ attemptId?: string }>(req);
  if (!b?.attemptId || !/^[0-9a-f-]{36}$/i.test(b.attemptId)) return json({ error: 'attemptId is missing' }, 400);

  const { data: a } = await db.from('attempts').select('id, exam_id, learner, live_snap_path, identity, status').eq('id', b.attemptId).maybeSingle();
  if (!a || a.learner !== user.id) return json({ error: 'No such attempt.' }, 404);
  const [{ data: e }, { data: l }] = await Promise.all([
    db.from('exams').select('code, status, rules').eq('id', a.exam_id).maybeSingle(),
    db.from('learners').select('full_name').eq('user_id', user.id).maybeSingle(),
  ]);
  if (!e || (e.rules as { practiceRestart?: boolean } | null)?.practiceRestart !== true) return json({ error: 'This exam cannot be restarted. Ask your proctor.' }, 403);
  if (e.status !== 'live') return json({ error: 'The exam is not open.' }, 409);
  if (a.status === 'not_started') return json({ ok: true, attemptId: a.id });

  const w = await wipeAttempt(db, a);
  if (w.error) return json({ error: w.error }, 500);
  await audit(db, { id: user.id, name: l?.full_name ?? user.email, email: user.email }, 'attempt.restart', `${l?.full_name ?? user.email} · ${e.code}`, 'practice restart by the learner', 'learner');
  return json({ ok: true, attemptId: w.newId });
}
