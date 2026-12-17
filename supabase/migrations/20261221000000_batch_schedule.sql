-- Techademy part 6: proctors schedule their exams for a batch (Batches page).
-- Run after 20261220000000_strict_warnings.sql. Safe to run more than once.
--
-- A proctor may set the batch, the day and the window (opens / closes) of an exam they are
-- assigned to, only while it is a draft or scheduled. The exam becomes "scheduled".
-- Opening it (live) and closing it stay with the admin, as before.

create or replace function schedule_exam(p_exam text, p_batch text, p_date date, p_start time, p_end time)
returns exams language plpgsql security definer set search_path = public as $$
declare e exams;
begin
  select * into e from exams where id = p_exam for update;
  if e.id is null or not (is_staff() and proctors_exam(p_exam)) then raise exception 'You can only schedule exams you proctor.'; end if;
  if e.status not in ('draft', 'scheduled') then raise exception 'This exam is already live or closed, so its time cannot change.'; end if;
  if coalesce(trim(p_batch), '') = '' then raise exception 'Choose a batch.'; end if;
  if p_date is null or p_start is null or p_end is null then raise exception 'Enter the date and both times.'; end if;
  if p_end <= p_start then raise exception 'The exam must close after it opens.'; end if;
  if extract(epoch from (p_end - p_start)) / 60 < e.duration_min then
    raise exception 'The window must be at least % minutes, the length of the exam.', e.duration_min;
  end if;
  -- times are the proctor's local clock; allow a day either side of the database's date
  if p_date < current_date - 1 then raise exception 'Choose a time in the future.'; end if;

  update exams set batch = trim(p_batch), exam_date = p_date, window_start = p_start, window_end = p_end, status = 'scheduled'
    where id = p_exam returning * into e;
  insert into audit (action, target, detail)
    values ('exam.schedule', p_exam, trim(p_batch) || ' · ' || p_date || ' ' || to_char(p_start, 'HH24:MI') || '–' || to_char(p_end, 'HH24:MI'));
  return e;
end $$;

revoke all on function schedule_exam(text, text, date, time, time) from public, anon;
grant execute on function schedule_exam(text, text, date, time, time) to authenticated;
