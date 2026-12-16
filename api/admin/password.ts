import { adminClient, audit, authMessage, body, json, requireAdmin } from '../_lib/admin.js';
import { passwordProblems } from '../../shared/learners.js';

/**
 * POST /api/admin/password  { user_id, password }
 * Sets a temporary password (no reset email). The user must choose their own at the next sign-in.
 */
export async function POST(req: Request) {
  let db;
  try { db = adminClient(); } catch (e) { return json({ error: (e as Error).message }, 500); }
  const admin = await requireAdmin(req, db);
  if (admin instanceof Response) return admin;
  const b = await body<{ user_id?: string; password?: string }>(req);
  if (!b?.user_id) return json({ error: 'user_id is missing' }, 400);
  const [{ data: l }, { data: st }] = await Promise.all([
    db.from('learners').select('email').eq('user_id', b.user_id).maybeSingle(),
    db.from('staff').select('email').eq('user_id', b.user_id).maybeSingle(),
  ]);
  const email = l?.email ?? st?.email;
  if (!email) return json({ error: 'No such account.' }, 404);
  const problems = passwordProblems(b.password ?? '', email);
  if (problems.length) return json({ error: problems.join('; ') }, 400);
  const r = await db.auth.admin.updateUserById(b.user_id, { password: b.password });
  if (r.error) return json({ error: authMessage(r.error.message) }, 400);
  await db.from(l ? 'learners' : 'staff').update({ must_change_password: true }).eq('user_id', b.user_id);
  await audit(db, admin, 'user.password_set', email);
  return json({ ok: true });
}
