import { adminClient, audit, json } from '../_lib/admin.js';

const KEEP_DAYS = 30;

/**
 * Daily job (vercel.json "crons"): deletes proctoring snapshots older than 30 days
 * from Storage and their database records, then closes attempts whose time ran
 * out while the learner was away. Vercel calls it with "Authorization: Bearer <CRON_SECRET>".
 * Storage objects are removed through the Storage API: deleting rows from
 * storage.objects with SQL would leave the files behind.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get('authorization') !== `Bearer ${secret}`) return json({ error: 'Unauthorized' }, 401);
  let db;
  try { db = adminClient(); } catch (e) { return json({ error: (e as Error).message }, 500); }

  const cutoff = new Date(Date.now() - KEEP_DAYS * 86400_000).toISOString();
  let deleted = 0;
  const failures: string[] = [];
  for (let round = 0; round < 50; round++) {
    const { data, error } = await db.from('snapshots').select('id, path').lt('taken_at', cutoff).order('taken_at').limit(500);
    if (error) { failures.push(error.message); break; }
    if (!data?.length) break;
    const paths = data.map((d) => d.path as string);
    for (let i = 0; i < paths.length; i += 100) {
      const rm = await db.storage.from('snapshots').remove(paths.slice(i, i + 100));
      if (rm.error) failures.push(rm.error.message);
    }
    await db.from('events').update({ snapshot_path: null }).in('snapshot_path', paths);
    await db.from('attempts').update({ live_snap_path: null }).in('live_snap_path', paths);
    const del = await db.from('snapshots').delete().in('id', data.map((d) => d.id));
    if (del.error) { failures.push(del.error.message); break; }
    deleted += data.length;
    if (data.length < 500) break;
  }
  const { data: closed } = await db.rpc('close_expired_attempts');
  await audit(db, null, 'retention.purge', `${deleted} snapshot(s) older than ${KEEP_DAYS} days`, failures.length ? failures.slice(0, 3).join('; ') : undefined);
  return json({ deleted, closedAttempts: closed ?? 0, failures });
}
