import { adminClient, audit, authMessage, body, json, requireAdmin } from '../_lib/admin.js';
import { passwordProblems } from '../../shared/learners.js';

/** POST /api/admin/staff  { full_name, email, role: 'proctor' | 'admin', password } */
export async function POST(req: Request) {
  let db;
  try { db = adminClient(); } catch (e) { return json({ error: (e as Error).message }, 500); }
  const admin = await requireAdmin(req, db);
  if (admin instanceof Response) return admin;
  const b = await body<{ full_name?: string; email?: string; role?: string; password?: string }>(req);
  const name = (b?.full_name ?? '').trim(), email = (b?.email ?? '').trim().toLowerCase(), role = b?.role, password = b?.password ?? '';
  const problems = [!name && 'name is missing', !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && 'email is not valid', role !== 'proctor' && role !== 'admin' && 'role must be proctor or admin', ...passwordProblems(password, email)].filter(Boolean);
  if (problems.length) return json({ error: problems.join('; ') }, 400);
  const { data: learner } = await db.from('learners').select('user_id').eq('email', email).maybeSingle();
  if (learner) return json({ error: 'This email belongs to a learner.' }, 409);

  const created = await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name, role } });
  if (created.error || !created.data.user) return json({ error: authMessage(created.error?.message ?? 'Account not created') }, 400);
  const { error } = await db.from('staff').insert({ user_id: created.data.user.id, full_name: name, email, role, must_change_password: true });
  if (error) { await db.auth.admin.deleteUser(created.data.user.id); return json({ error: error.message }, 400); }
  await audit(db, admin, 'user.create', email, role);
  return json({ user_id: created.data.user.id });
}
