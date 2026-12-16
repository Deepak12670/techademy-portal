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

export async function audit(db: SupabaseClient, by: Caller | null, action: string, target: string, detail?: string) {
  await db.from('audit').insert({ actor: by?.id ?? null, actor_name: by?.name ?? 'System', role: by ? 'admin' : 'system', action, target, detail: detail ?? null });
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
