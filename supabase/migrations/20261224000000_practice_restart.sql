-- Techademy part 9: practice restart (a learner restarts a practice exam from the first step).
-- Run after 20261223000000_plan_copy.sql. Safe to run more than once.
--
-- The rule lives in exams.rules.practiceRestart (true = allowed). The restart itself runs on the server
-- (api/learner/restart), which checks the rule, the owner and that the exam is live, then deletes the attempt
-- with its answers, events and snapshots and creates a fresh one. Here plan_exam() learns the new rule, so a
-- proctor can switch it on or off in Batches → Exam rules.

create or replace function plan_exam(p_exam text, p_plan jsonb)
returns exams language plpgsql security definer set search_path = public as $$
declare
  e exams; b text; d date; dur int; pass int; r jsonb; lim int; tz text;
  slots jsonb := coalesce(p_plan->'slots', '[]'::jsonb); norm jsonb := '[]'::jsonb;
  s jsonb; st time; en time; ws time; we time; lid text; seen text[] := '{}'; labels text[] := '{}'; ids jsonb; n int := 0;
begin
  select * into e from exams where id = p_exam for update;
  if e.id is null or not (is_staff() and proctors_exam(p_exam)) then raise exception 'You can only plan exams you proctor.'; end if;
  if e.status not in ('draft', 'scheduled') then raise exception 'This exam is already live or closed, so it cannot change.'; end if;
  if jsonb_typeof(slots) <> 'array' then raise exception 'Slots must be a list.'; end if;

  b := trim(coalesce(p_plan->>'batch', e.batch));
  if b = '' then raise exception 'Choose a batch.'; end if;
  d := coalesce(nullif(p_plan->>'date', '')::date, e.exam_date);
  dur := coalesce(nullif(p_plan->>'durationMin', '')::int, e.duration_min);
  if dur not between 1 and 600 then raise exception 'The exam length must be 1 to 600 minutes.'; end if;
  pass := coalesce(nullif(p_plan->>'passMark', '')::int, e.pass_mark);
  if pass not between 0 and 100 then raise exception 'The pass mark must be 0 to 100.'; end if;

  -- only these rules may be changed here; anything else in p_plan->'rules' is ignored
  r := e.rules;
  if p_plan ? 'rules' then
    r := r || coalesce((select jsonb_object_agg(k, v) from jsonb_each(p_plan->'rules') as x(k, v)
      where (k in ('webcam', 'microphone', 'fullscreen', 'screenShare', 'practiceRestart') and jsonb_typeof(v) = 'boolean')
         or (k = 'tabSwitchLimit' and jsonb_typeof(v) = 'number')), '{}'::jsonb);
  end if;
  lim := (r->>'tabSwitchLimit')::int;
  if lim is null or lim not between 1 and 20 then raise exception 'The warning limit must be 1 to 20.'; end if;

  if jsonb_array_length(slots) = 0 then
    ws := coalesce(nullif(p_plan->>'windowStart', '')::time, e.window_start);
    we := coalesce(nullif(p_plan->>'windowEnd', '')::time, e.window_end);
    if we <= ws then raise exception 'The exam must close after it opens.'; end if;
    if extract(epoch from (we - ws)) / 60 < dur then raise exception 'The window must be at least % minutes, the length of the exam.', dur; end if;
  else
    if jsonb_array_length(slots) > 20 then raise exception 'At most 20 slots.'; end if;
    for s in select * from jsonb_array_elements(slots) loop
      n := n + 1;
      if coalesce(trim(s->>'label'), '') = '' then raise exception 'Slot % needs a name.', n; end if;
      if trim(s->>'label') = any(labels) then raise exception 'Two slots are called "%".', trim(s->>'label'); end if;
      labels := labels || trim(s->>'label');
      st := (s->>'start')::time; en := (s->>'end')::time;
      if st is null or en is null then raise exception 'Slot "%" needs a start and an end time.', trim(s->>'label'); end if;
      if en <= st then raise exception 'Slot "%" must end after it starts.', trim(s->>'label'); end if;
      if extract(epoch from (en - st)) / 60 < dur then raise exception 'Slot "%" must be at least % minutes, the length of the exam.', trim(s->>'label'), dur; end if;
      ids := '[]'::jsonb;
      for lid in select jsonb_array_elements_text(coalesce(s->'learnerIds', '[]'::jsonb)) loop
        if lid = any(seen) then raise exception 'A learner is in two slots.'; end if;
        if not exists (select 1 from learners where user_id::text = lid and batch = b) then raise exception 'Slot "%" has a learner who is not in batch %.', trim(s->>'label'), b; end if;
        seen := seen || lid; ids := ids || to_jsonb(lid);
      end loop;
      norm := norm || jsonb_build_object('id', coalesce(nullif(s->>'id', ''), gen_random_uuid()::text), 'label', trim(s->>'label'),
        'start', to_char(st, 'HH24:MI'), 'end', to_char(en, 'HH24:MI'), 'learnerIds', ids);
      ws := least(coalesce(ws, st), st); we := greatest(coalesce(we, en), en);
    end loop;
  end if;

  -- times are the proctor's local clock; allow a day either side of the database's date
  if (d, ws) is distinct from (e.exam_date, e.window_start) and d < current_date - 1 then raise exception 'Choose a time in the future.'; end if;

  tz := coalesce(nullif(p_plan->>'timeZone', ''), e.time_zone);
  if tz is not null then
    begin perform now() at time zone tz; exception when others then raise exception 'Unknown time zone %.', tz; end;
  end if;

  update exams set batch = b, exam_date = d, window_start = ws, window_end = we, duration_min = dur, pass_mark = pass,
    rules = r, slots = norm, time_zone = tz, status = 'scheduled'
    where id = p_exam returning * into e;
  insert into audit (action, target, detail) values ('exam.plan', p_exam,
    b || ' · ' || d || ' ' || to_char(ws, 'HH24:MI') || '–' || to_char(we, 'HH24:MI')
      || case when jsonb_array_length(norm) > 0 then ' · ' || jsonb_array_length(norm) || ' slots' else '' end);
  return e;
end $$;

grant execute on function plan_exam(text, jsonb) to authenticated;

-- the two practice exams of the sample data allow it
update exams set rules = rules || '{"practiceRestart": true}' where id in ('EX-2412', 'EX-2440') and not (rules ? 'practiceRestart');
