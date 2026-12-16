import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Backend selection.
 * - supabase: VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY are set (the hosted portal).
 *   The browser holds only the anon key; row level security and database functions
 *   decide what each signed-in user may read and do. Account creation, passwords and
 *   the snapshot clean-up run in Vercel functions (/api) with the service-role key,
 *   which never reaches the browser.
 * - demo: no env vars (the single-file preview). Data lives in this browser and
 *   48 candidates are simulated; the UI labels it as a demo.
 */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const BACKEND_MODE: 'demo' | 'supabase' = url && anon ? 'supabase' : 'demo';

export const supabase: SupabaseClient | null = BACKEND_MODE === 'supabase'
  ? createClient(url!, anon!, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })
  : null;
