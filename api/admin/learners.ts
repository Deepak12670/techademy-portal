import { adminClient, audit, authMessage, body, json, requireAdmin } from '../_lib/admin.js';
import { learnerProblems, normaliseLearner, type LearnerInput } from '../../shared/learners.js';

interface Result { email: string; learner_id: string; status: 'created' | 'updated' | 'error'; user_id?: string; error?: string }

/**
 * POST /api/admin/learners  { learners: LearnerInput[], resetExisting?: boolean }
 * Creates learner accounts (email + password, confirmed, no email sent) or updates the
 * details of learners already registered. At most 200 per request.
 */
export async function POST(req: Request) {
  let db;
  try { db = adminClient(); } catch (e) { return json({ error: (e as Error).message }, 500); }
  const admin = await requireAdmin(req, db);
  if (admin instanceof Response) return admin;
  const input = await body<{ learners?: Partial<LearnerInput>[]; resetExisting?: boolean }>(req);
  const list = (input?.learners ?? []).map((l) => normaliseLearner(l));
  if (!list.length) return json({ error: 'No learners in the request.' }, 400);
  if (list.length > 200) return json({ error: 'Send at most 200 learners per request.' }, 400);

  const emails = list.map((l) => l.email);
  const [{ data: known }, { data: staff }] = await Promise.all([
    db.from('learners').select('user_id, email, learner_id').in('email', emails),
    db.from('staff').select('email').in('email', emails),
  ]);
  const byEmail = new Map((known ?? []).map((k) => [k.email as string, k]));
  const staffEmails = new Set((staff ?? []).map((s) => s.email as string));
  const results: Result[] = [];

  for (const l of list) {
    const r: Result = { email: l.email, learner_id: l.learner_id, status: 'error' };
    const existing = byEmail.get(l.email);
    const problems = learnerProblems(l, !existing || !!input?.resetExisting);
    if (problems.length) { results.push({ ...r, error: problems.join('; ') }); continue; }
    if (staffEmails.has(l.email)) { results.push({ ...r, error: 'This email belongs to a staff account.' }); continue; }
    const row = { learner_id: l.learner_id, full_name: l.full_name, email: l.email, phone: l.phone, batch: l.batch };

    if (existing) {
      const { error } = await db.from('learners').update(row).eq('user_id', existing.user_id);
      if (error) { results.push({ ...r, error: /learner_id/.test(error.message) ? 'This Learner ID is used by another learner.' : error.message }); continue; }
      if (input?.resetExisting && l.password) {
        const pw = await db.auth.admin.updateUserById(existing.user_id, { password: l.password });
        if (pw.error) { results.push({ ...r, error: authMessage(pw.error.message) }); continue; }
        await db.from('learners').update({ must_change_password: true }).eq('user_id', existing.user_id);
      }
      results.push({ ...r, status: 'updated', user_id: existing.user_id });
      continue;
    }

    const created = await db.auth.admin.createUser({ email: l.email, password: l.password, email_confirm: true, user_metadata: { full_name: l.full_name, role: 'learner' } });
    if (created.error || !created.data.user) { results.push({ ...r, error: authMessage(created.error?.message ?? 'Account not created') }); continue; }
    const id = created.data.user.id;
    const { error } = await db.from('learners').insert({ user_id: id, ...row, must_change_password: true });
    if (error) {
      await db.auth.admin.deleteUser(id); // keep Auth and the learner list in step
      results.push({ ...r, error: /learner_id/.test(error.message) ? 'This Learner ID is used by another learner.' : error.message });
      continue;
    }
    results.push({ ...r, status: 'created', user_id: id });
  }

  const created = results.filter((x) => x.status === 'created').length, updated = results.filter((x) => x.status === 'updated').length;
  await audit(db, admin, 'learners.import', `${created} created, ${updated} updated`, `${results.length - created - updated} failed`);
  return json({ results });
}
