import { adminClient, audit, body, json, requireAdmin } from '../_lib/admin.js';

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
  const [{ data: l }, { data: e }, { data: snaps }, { data: evs }] = await Promise.all([
    db.from('learners').select('full_name, learner_id').eq('user_id', a.learner).maybeSingle(),
    db.from('exams').select('code').eq('id', a.exam_id).maybeSingle(),
    db.from('snapshots').select('path').eq('attempt_id', a.id),
    db.from('events').select('snapshot_path').eq('attempt_id', a.id).not('snapshot_path', 'is', null),
  ]);

  // Storage files first (deleting rows in storage.objects with SQL would leave the files behind)
  const paths = [...new Set([
    ...(snaps ?? []).map((s) => s.path as string),
    ...(evs ?? []).map((x) => x.snapshot_path as string),
    a.live_snap_path as string | null,
    (a.identity as { path?: string } | null)?.path ?? null,
  ].filter((p): p is string => !!p))];
  const failures: string[] = [];
  for (let i = 0; i < paths.length; i += 100) {
    const rm = await db.storage.from('snapshots').remove(paths.slice(i, i + 100));
    if (rm.error) failures.push(rm.error.message);
  }

  // the attempt row; answers, events, consent, snapshots, notes, decisions and messages go with it (on delete cascade)
  const del = await db.from('attempts').delete().eq('id', a.id);
  if (del.error) return json({ error: del.error.message }, 500);
  // a fresh attempt now, so the exam shows "Begin check-in" straight away
  await db.from('attempts').insert({ exam_id: a.exam_id, learner: a.learner });

  await audit(db, admin, 'attempt.reset', `${l?.full_name ?? a.learner} · ${e?.code ?? a.exam_id}`, `${paths.length} file(s) removed${failures.length ? '; ' + failures[0] : ''}`);
  return json({ ok: true, removedFiles: paths.length, failures });
}
