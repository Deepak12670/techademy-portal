-- Techademy part 8: plan an exam for any batch from an existing one (Batches → Plan exam).
-- Run after 20261222000000_batch_plan.sql. Safe to run more than once.
--
--   copy_exam()  a proctor copies any exam (live, closed or not theirs) into a new draft exam for a
--                batch: same questions, length, rules and pass mark. The proctor is assigned to the copy,
--                then plans its day and slots with plan_exam().
--   trigger      when an exam moves to another batch, unstarted attempts of the old batch are removed.

create or replace function copy_exam(p_source text, p_batch text)
returns exams language plpgsql security definer set search_path = public as $$
declare src exams; e exams; b text := trim(coalesce(p_batch, '')); nid text;
begin
  if not is_staff() then raise exception 'Only proctors and admins can plan exams.'; end if;
  select * into src from exams where id = p_source;
  if src.id is null then raise exception 'There is no exam %.', p_source; end if;
  if b = '' then raise exception 'Choose a batch.'; end if;
  if not exists (select 1 from learners where batch = b) and not exists (select 1 from exams where batch = b) then
    raise exception 'There is no batch %.', b;
  end if;

  perform pg_advisory_xact_lock(hashtext('copy_exam'));
  select 'EX-' || (coalesce(max(substring(id from '^EX-(\d+)$')::int), 2400) + 1) into nid from exams;

  insert into exams (id, code, title, batch, exam_date, window_start, window_end, duration_min, question_ids, shuffle, rules, status, results_released, pass_mark, slots, time_zone)
    values (nid, src.code, src.title, b, greatest(current_date + 7, src.exam_date), src.window_start, src.window_end, src.duration_min,
            src.question_ids, src.shuffle, src.rules, 'draft', false, src.pass_mark, '[]', src.time_zone)
    returning * into e;
  -- the proctor who copies it plans it; an admin's copy keeps the original's proctors
  if is_admin() then
    insert into exam_proctors (exam_id, proctor_id) select nid, proctor_id from exam_proctors where exam_id = p_source on conflict do nothing;
  else
    insert into exam_proctors (exam_id, proctor_id) values (nid, auth.uid()) on conflict do nothing;
  end if;
  insert into audit (action, target, detail) values ('exam.copy', nid, 'from ' || p_source || ' for ' || b);
  return e;
end $$;

revoke all on function copy_exam(text, text) from public, anon;
grant execute on function copy_exam(text, text) to authenticated;

-- an exam moved to another batch: learners of the old batch who have not started lose it
create or replace function drop_moved_attempts() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.batch is distinct from old.batch then
    delete from attempts a where a.exam_id = new.id and a.status = 'not_started'
      and not exists (select 1 from learners l where l.user_id = a.learner and l.batch = new.batch);
  end if;
  return new;
end $$;

drop trigger if exists exam_batch_moved on exams;
create trigger exam_batch_moved after update of batch on exams for each row execute function drop_moved_attempts();
