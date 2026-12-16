-- Run once in Supabase > SQL Editor if you ran the migration before this fix (sign-in said
-- "This login has no portal account"). Safe to run again.

-- New Supabase projects no longer expose new tables to the API automatically, so grant access
-- explicitly. Row level security still decides which rows each person sees; the revokes below trim it.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;
revoke execute on function close_attempt(uuid, text, text) from public, anon, authenticated;

-- learners must not read their own score before results are released
revoke select on attempts from anon, authenticated;
grant select (id, exam_id, learner, attempt_no, status, started_at, submitted_at, submit_reason, extra_sec, paused_ms, paused_at,
  question_order, current_index, marked, flagged, identity, camera, mic, face, last_activity, last_activity_at, last_seen_at,
  live_snap_path, live_snap_at, termination_reason) on attempts to authenticated;
-- Nobody but the functions above writes attempts, answers, events, consents, snapshots or decisions.
revoke insert, update, delete on attempts, answers, events, consents, snapshots, decisions from anon, authenticated;
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon;


select 'access fixed' as result;
