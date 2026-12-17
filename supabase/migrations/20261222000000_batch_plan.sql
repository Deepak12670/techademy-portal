-- Techademy part 7: the proctor plans a batch's exam (Batches → open a batch).
-- Run after 20261221000000_batch_schedule.sql. Safe to run more than once.
--
--   exams.slots      time slots on the exam day, each with the learners who sit in it:
--                    [{"id","label","start":"09:00","end":"10:30","learnerIds":[uuid,...]}]
--                    empty = one window for the whole batch, as before
--   exams.time_zone  the time zone the times are in (the proctor's device), so the database
--                    can check a learner starts inside their own slot
--   plan_exam()      saves the day, window or slots, exam length, pass mark and rules in one go
--   attempts trigger a learner of a slotted exam can start only in their own slot

alter table exams add column if not exists slots jsonb not null default '[]';
alter table exams add column if not exists time_zone text;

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
      where (k in ('webcam', 'microphone', 'fullscreen', 'screenShare') and jsonb_typeof(v) = 'boolean')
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

revoke all on function plan_exam(text, jsonb) from public, anon;
grant execute on function plan_exam(text, jsonb) to authenticated;

-- a learner of a slotted exam starts only in their own slot (1 minute early is fine)
create or replace function check_exam_slot() returns trigger language plpgsql security definer set search_path = public as $$
declare e exams; s jsonb; t timestamp;
begin
  if old.status = 'not_started' and new.status = 'in_progress' then
    select * into e from exams where id = new.exam_id;
    if jsonb_array_length(coalesce(e.slots, '[]'::jsonb)) > 0 then
      select x into s from jsonb_array_elements(e.slots) x where x->'learnerIds' ? new.learner::text limit 1;
      if s is null then raise exception 'You have no slot for this exam. Ask your proctor.'; end if;
      if e.time_zone is not null then
        t := now() at time zone e.time_zone;
        if t < e.exam_date + (s->>'start')::time - interval '1 minute' then raise exception 'Your slot (%) opens at %.', s->>'label', s->>'start'; end if;
        if t > e.exam_date + (s->>'end')::time then raise exception 'Your slot (%) ended at %.', s->>'label', s->>'end'; end if;
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists exam_slot_on_start on attempts;
create trigger exam_slot_on_start before update of status on attempts for each row execute function check_exam_slot();
