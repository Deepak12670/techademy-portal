-- Techademy migration 3: every paper puts the MCQs first and the coding questions after them.
-- Run after the first two migrations. Safe to run again.

create or replace function start_attempt(p_attempt uuid) returns attempts language plpgsql security definer set search_path = public as $$
declare a attempts; e exams;
begin
  select * into a from attempts where id = p_attempt for update;
  if a.id is null or a.learner <> auth.uid() then raise exception 'forbidden'; end if;
  select * into e from exams where id = a.exam_id;
  if e.status <> 'live' then raise exception 'This exam is not open.'; end if;
  if a.status in ('submitted', 'terminated') then raise exception 'This attempt is already closed.'; end if;
  if not exists (select 1 from consents where attempt_id = p_attempt) then raise exception 'Consent is required before starting.'; end if;
  if a.status = 'not_started' then
    update attempts set status = 'in_progress', started_at = now(), last_seen_at = now(), current_index = 0,
      camera = 'on', mic = case when (e.rules->>'microphone')::boolean then 'on' else 'off' end,
      -- MCQs first (shuffled when the exam shuffles), then the coding questions
      question_order = coalesce((
        select array_agg(x.qid order by x.is_code, case when e.shuffle then random() else x.ord end)
        from (select u.qid, u.ord::float8 as ord, coalesce(q.type = 'coding', false) as is_code
              from unnest(e.question_ids) with ordinality as u(qid, ord) left join questions q on q.id = u.qid) x
      ), '{}'),
      last_activity = 'Started exam', last_activity_at = now()
    where id = p_attempt returning * into a;
    perform log_audit('attempt.start', p_attempt::text);
  else
    update attempts set status = 'in_progress', last_seen_at = now(), last_activity = 'Reconnected', last_activity_at = now()
      where id = p_attempt returning * into a;
    perform log_audit('attempt.resume', p_attempt::text);
  end if;
  return a;
end $$;
