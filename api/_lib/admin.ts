import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Server-side Supabase client with the service-role key. Runs only in Vercel
 * functions: the key comes from the SUPABASE_SERVICE_ROLE_KEY environment
 * variable and is never sent to a browser.
 */
export function adminClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Server is not configured: set SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY in Vercel.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

export interface Caller { id: string; name: string; email: string }

/** The request must carry the access token of a signed-in administrator. */
export async function requireAdmin(req: Request, db: SupabaseClient): Promise<Caller | Response> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Sign in first.' }, 401);
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return json({ error: 'Your session has expired. Sign in again.' }, 401);
  const { data: staff } = await db.from('staff').select('full_name, email, role').eq('user_id', data.user.id).maybeSingle();
  if (staff?.role !== 'admin') return json({ error: 'Only administrators can do this.' }, 403);
  return { id: data.user.id, name: staff.full_name, email: staff.email };
}

export async function audit(db: SupabaseClient, by: Caller | null, action: string, target: string, detail?: string, role = 'admin') {
  await db.from('audit').insert({ actor: by?.id ?? null, actor_name: by?.name ?? 'System', role: by ? role : 'system', action, target, detail: detail ?? null });
}

/** Any signed-in user, from the Bearer token. */
export async function requireUser(req: Request, db: SupabaseClient): Promise<{ id: string; email: string } | Response> {
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ error: 'Sign in first.' }, 401);
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return json({ error: 'Your session has expired. Sign in again.' }, 401);
  return { id: data.user.id, email: data.user.email ?? '' };
}

export interface AttemptRow { id: string; exam_id: string; learner: string; live_snap_path: string | null; identity: unknown }

/**
 * Deletes one attempt with everything in it (answers, events, consent, notes, decisions, messages, snapshot rows
 * and Storage files) and creates a fresh, unstarted one. Returns the new attempt's id and the number of files removed.
 */
export async function wipeAttempt(db: SupabaseClient, a: AttemptRow): Promise<{ newId?: string; removed: number; failures: string[]; error?: string }> {
  const [{ data: snaps }, { data: evs }] = await Promise.all([
    db.from('snapshots').select('path').eq('attempt_id', a.id),
    db.from('events').select('snapshot_path').eq('attempt_id', a.id).not('snapshot_path', 'is', null),
  ]);
  // Storage files first (deleting rows in storage.objects with SQL would leave the files behind)
  const paths = [...new Set([
    ...(snaps ?? []).map((s) => s.path as string),
    ...(evs ?? []).map((x) => x.snapshot_path as string),
    a.live_snap_path,
    (a.identity as { path?: string } | null)?.path ?? null,
  ].filter((p): p is string => !!p))];
  const failures: string[] = [];
  for (let i = 0; i < paths.length; i += 100) {
    const rm = await db.storage.from('snapshots').remove(paths.slice(i, i + 100));
    if (rm.error) failures.push(rm.error.message);
  }
  // the attempt row; answers, events, consent, snapshots, notes, decisions and messages go with it (on delete cascade)
  const del = await db.from('attempts').delete().eq('id', a.id);
  if (del.error) return { removed: paths.length, failures, error: del.error.message };
  // a fresh attempt now, so the exam shows "Begin check-in" straight away
  const ins = await db.from('attempts').insert({ exam_id: a.exam_id, learner: a.learner }).select('id').single();
  return { newId: ins.data?.id as string | undefined, removed: paths.length, failures };
}

export async function body<T>(req: Request): Promise<T | null> {
  try { return (await req.json()) as T; } catch { return null; }
}

/** Plain-language messages for errors Supabase Auth returns. */
export function authMessage(m: string) {
  if (/already been registered|already exists/i.test(m)) return 'An account with this email already exists.';
  if (/password/i.test(m)) return 'Password rejected: ' + m;
  return m;
}
