import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Backend selection.
 * - demo: no env vars → in-browser store + simulated candidates (src/lib/store.ts).
 * - supabase: VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY set → the anon key is
 *   used with Row Level Security; all privileged work runs in SQL functions
 *   (security definer) or Edge Functions holding the service-role key server-side.
 */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const BACKEND_MODE: 'demo' | 'supabase' = url && anon ? 'supabase' : 'demo';

export const supabase: SupabaseClient | null = BACKEND_MODE === 'supabase' ? createClient(url!, anon!) : null;

/* Thin typed wrappers around the server-side RPCs defined in the migration.
 * The UI currently drives the demo store; these are the production calls
 * each demo action maps to (see README "Wiring Supabase"). */
export const api = {
  signInStaffWithGoogle: () => supabase!.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin, queryParams: { hd: '*' } } }),
  learnerSignIn: (email: string, examCode: string) => supabase!.functions.invoke('learner-sign-in', { body: { email, examCode } }),
  startAttempt: (attemptId: string) => supabase!.rpc('start_attempt', { p_attempt: attemptId }),
  saveAnswer: (attemptId: string, questionId: string, options: string[]) => supabase!.rpc('save_answer', { p_attempt: attemptId, p_question: questionId, p_options: options }),
  submitAttempt: (attemptId: string) => supabase!.rpc('submit_attempt', { p_attempt: attemptId }),
  logEvent: (attemptId: string, type: string, durationSec: number, snapshotPath?: string) => supabase!.rpc('log_event', { p_attempt: attemptId, p_type: type, p_duration: durationSec, p_snapshot: snapshotPath ?? null }),
  decide: (attemptId: string, decision: string, reason: string, note: string) => supabase!.rpc('record_decision', { p_attempt: attemptId, p_decision: decision, p_reason: reason, p_note: note }),
  remaining: (attemptId: string) => supabase!.rpc('remaining_seconds', { p_attempt: attemptId }),
  liveChannel: (examId: string) => supabase!.channel(`exam:${examId}`),
};
