-- Techademy, part 2: every question format, the coding platform, marking, and proctor-allowed resume.
-- Run after 20261216000000_techademy.sql (Supabase > SQL Editor, or `npm run db:push`). Safe to run again.

-- ------------------------------------------------------------- questions
-- formats: single, multi, truefalse, fill, numeric, descriptive, coding
alter table questions drop constraint if exists questions_type_check;
alter table questions add constraint questions_type_check
  check (type in ('single', 'multi', 'truefalse', 'fill', 'numeric', 'descriptive', 'coding'));
alter table questions add column if not exists coding jsonb;                 -- {languages: [], starter: {lang: code}, samples: [{input, output}]}
alter table questions add column if not exists word_limit int;
alter table questions add column if not exists created_by uuid default auth.uid() references staff on delete set null;

-- the key: option ids, accepted answers (fill), [value, tolerance] (numeric); hidden tests (coding); model answer
alter table answer_key alter column correct set default '{}';
alter table answer_key add column if not exists tests jsonb not null default '[]';
alter table answer_key add column if not exists model_answer text;

-- marks per answer: automatic (objective questions, code runner) or by a proctor (descriptive, coding)
alter table answers add column if not exists awarded numeric(6, 2);
alter table answers add column if not exists auto_result jsonb;              -- {passed, total, engine, at, detail}
alter table answers add column if not exists feedback text;
alter table answers add column if not exists marked_by text;
alter table answers add column if not exists marked_at timestamptz;

alter table attempts add column if not exists grading_pending boolean not null default false;
alter table attempts add column if not exists resume_requested_at timestamptz;
alter table attempts add column if not exists resume_note text;
alter table attempts add column if not exists resume_pending boolean not null default false;
alter table attempts add column if not exists resume_count int not null default 0;
alter table attempts add column if not exists tab_offset int not null default 0;

-- proctors may add questions; each edits their own, admins edit all. The key stays hidden from learners.
drop policy if exists "admin writes questions" on questions;
drop policy if exists "staff add questions" on questions;
drop policy if exists "staff edit questions" on questions;
drop policy if exists "staff delete questions" on questions;
create policy "staff add questions" on questions for insert to authenticated
  with check (is_admin() or (is_staff() and created_by = auth.uid()));
create policy "staff edit questions" on questions for update to authenticated
  using (is_admin() or (is_staff() and created_by = auth.uid())) with check (is_admin() or (is_staff() and created_by = auth.uid()));
create policy "staff delete questions" on questions for delete to authenticated
  using (is_admin() or (is_staff() and created_by = auth.uid() and not exists (select 1 from exams e where questions.id = any(e.question_ids))));
drop policy if exists "admin writes key" on answer_key;
drop policy if exists "staff write key" on answer_key;
create policy "staff write key" on answer_key for all to authenticated
  using (is_admin() or exists (select 1 from questions q where q.id = question_id and q.created_by = auth.uid() and is_staff()))
  with check (is_admin() or exists (select 1 from questions q where q.id = question_id and q.created_by = auth.uid() and is_staff()));

-- ---------------------------------------------------------------- grading
create or replace function is_answered(p_type text, p_sel text[]) returns boolean language sql immutable as $$
  select case when p_type = 'coding' then coalesce(length(btrim(p_sel[2])), 0) > 0
              else exists (select 1 from unnest(coalesce(p_sel, '{}')) x where btrim(x) <> '') end
$$;

-- objective questions only (descriptive and coding are marked separately)
create or replace function answer_correct(p_type text, p_correct text[], p_sel text[]) returns boolean language plpgsql immutable as $$
declare v text; want text; tol text;
begin
  if coalesce(array_length(p_sel, 1), 0) = 0 or coalesce(array_length(p_correct, 1), 0) = 0 then return false; end if;
  if p_type = 'fill' then
    return exists (select 1 from unnest(p_correct) c
      where lower(regexp_replace(btrim(c), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(p_sel[1]), '\s+', ' ', 'g')));
  elsif p_type = 'numeric' then
    v := btrim(p_sel[1]); want := btrim(p_correct[1]); tol := coalesce(nullif(btrim(p_correct[2]), ''), '0');
    if v !~ '^-?\d+(\.\d+)?$' or want !~ '^-?\d+(\.\d+)?$' or tol !~ '^\d+(\.\d+)?$' then return false; end if;
    return abs(v::numeric - want::numeric) <= tol::numeric + 0.000000001;
  end if;
  return p_sel @> p_correct and p_correct @> p_sel;   -- single, multi, truefalse: the same set of options
end $$;

-- Recomputes the score: objective answers are marked here; descriptive / coding use the stored marks.
-- Unmarked descriptive / coding answers leave the score provisional (grading_pending).
create or replace function regrade(p_attempt uuid) returns int language plpgsql security definer set search_path = public as $$
declare r record; total numeric := 0; got numeric := 0; pending boolean := false; ok boolean; sc int;
begin
  for r in
    select q.id, q.type, q.marks, k.correct, s.selected, s.awarded, s.attempt_id is not null as has_row
    from attempts a cross join lateral unnest(a.question_order) qid
    join questions q on q.id = qid
    left join answer_key k on k.question_id = qid
    left join answers s on s.attempt_id = a.id and s.question_id = qid
    where a.id = p_attempt
  loop
    total := total + r.marks;
    if r.type in ('descriptive', 'coding') then
      if r.has_row and is_answered(r.type, r.selected) then
        if r.awarded is null then pending := true; else got := got + least(r.awarded, r.marks); end if;
      end if;
    elsif r.has_row then
      ok := answer_correct(r.type, r.correct, r.selected);
      update answers set awarded = case when ok then r.marks else 0 end where attempt_id = p_attempt and question_id = r.id;
      if ok then got := got + r.marks; end if;
    end if;
  end loop;
  sc := case when total > 0 then round(100 * got / total)::int else 0 end;
  update attempts set score = sc, grading_pending = pending where id = p_attempt;
  return sc;
end $$;

create or replace function close_attempt(p_attempt uuid, p_reason text, p_detail text) returns attempts
language plpgsql security definer set search_path = public as $$
declare a attempts; terminated boolean := p_reason = 'proctor';
begin
  update attempts set status = case when terminated then 'terminated'::attempt_status else 'submitted' end,
    submitted_at = now(), submit_reason = p_reason, paused_ms = paused_ms + coalesce(extract(epoch from now() - paused_at) * 1000, 0)::bigint,
    paused_at = null, resume_pending = false, termination_reason = case when terminated then p_detail else termination_reason end,
    last_activity = case p_reason when 'proctor' then 'Ended by proctor' when 'timeout' then 'Auto-submitted (time up)'
      when 'auto_rules' then 'Auto-submitted (rules)' else 'Exam submitted' end, last_activity_at = now()
  where id = p_attempt and status not in ('submitted', 'terminated') returning * into a;
  if a.id is not null then
    perform regrade(p_attempt);
    select * into a from attempts where id = p_attempt;
    perform log_audit(case when terminated then 'attempt.terminate' else 'attempt.submit' end, p_attempt::text, coalesce(p_detail, p_reason));
  end if;
  return a;
end $$;

create or replace function save_answer(p_attempt uuid, p_question text, p_options text[]) returns void language plpgsql security definer set search_path = public as $$
declare a attempts;
begin
  select * into a from attempts where id = p_attempt;
  if a.id is null or a.learner <> auth.uid() then raise exception 'forbidden'; end if;
  if a.status not in ('in_progress', 'disconnected') or a.paused_at is not null then raise exception 'not accepting answers'; end if;
  if remaining_seconds(p_attempt) <= -15 then raise exception 'time is up'; end if;   -- small grace for network delay
  if not p_question = any(a.question_order) then raise exception 'question not in paper'; end if;
  if coalesce(length(array_to_string(p_options, '')), 0) > 100000 then raise exception 'answer is too long (100,000 characters at most)'; end if;
  insert into answers (attempt_id, question_id, selected) values (p_attempt, p_question, coalesce(p_options, '{}'))
    on conflict (attempt_id, question_id) do update set selected = excluded.selected, saved_at = now(),
      awarded = null, auto_result = null, feedback = null, marked_by = null, marked_at = null;
  update attempts set status = 'in_progress', last_seen_at = now(),
    last_activity = 'Answering question ' || (array_position(a.question_order, p_question)), last_activity_at = now() where id = p_attempt;
end $$;

-- a proctor (or admin) marks a descriptive or coding answer
create or replace function mark_answer(p_attempt uuid, p_question text, p_awarded numeric, p_feedback text default null) returns int
language plpgsql security definer set search_path = public as $$
declare a attempts; q questions;
begin
  select * into a from attempts where id = p_attempt;
  if a.id is null or not proctors_exam(a.exam_id) then raise exception 'forbidden'; end if;
  if a.status not in ('submitted', 'terminated') then raise exception 'Answers are marked after the exam is submitted.'; end if;
  select * into q from questions where id = p_question and p_question = any(a.question_order);
  if q.id is null then raise exception 'question not in paper'; end if;
  if q.type not in ('descriptive', 'coding') then raise exception 'This question is marked automatically.'; end if;
  if p_awarded is null or p_awarded < 0 or p_awarded > q.marks then raise exception 'Marks must be between 0 and %', q.marks; end if;
  update answers set awarded = p_awarded, feedback = nullif(btrim(coalesce(p_feedback, '')), ''), marked_by = my_name(), marked_at = now()
    where attempt_id = p_attempt and question_id = p_question;
  if not found then raise exception 'There is no answer to mark (an unanswered question scores 0).'; end if;
  perform log_audit('answer.mark', p_attempt::text, p_question || ': ' || p_awarded || '/' || q.marks);
  return regrade(p_attempt);
end $$;

-- the code runner (server, service role) stores the hidden-test result; a proctor's own marks are kept
create or replace function set_code_result(p_attempt uuid, p_question text, p_passed int, p_total int, p_engine text, p_detail jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare q questions;
begin
  select * into q from questions where id = p_question;
  if q.id is null or q.type <> 'coding' then raise exception 'not a coding question'; end if;
  update answers set auto_result = jsonb_build_object('passed', p_passed, 'total', p_total, 'engine', p_engine, 'at', now(), 'detail', coalesce(p_detail, '[]')),
    awarded = case when marked_by is null then round(q.marks * p_passed::numeric / greatest(p_total, 1), 2) else awarded end
  where attempt_id = p_attempt and question_id = p_question;
  return regrade(p_attempt);
end $$;

-- marks are for staff; learners see only their released total (my_results)
create or replace function staff_answer_marks() returns table (attempt_id uuid, question_id text, awarded numeric, auto_result jsonb, feedback text, marked_by text, marked_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.attempt_id, s.question_id, s.awarded, s.auto_result, s.feedback, s.marked_by, s.marked_at
  from answers s join attempts a on a.id = s.attempt_id where is_staff() and proctors_exam(a.exam_id)
$$;

create or replace function my_results() returns table (attempt_id uuid, exam_id text, submitted_at timestamptz, score int, result_state text)
language sql stable security definer set search_path = public as $$
  select a.id, a.exam_id, a.submitted_at,
    case when e.results_released and not a.grading_pending and coalesce(d.value, 'cleared') <> 'malpractice' then a.score end,
    case when coalesce(d.value, 'cleared') = 'malpractice' then 'withheld'
         when e.results_released and a.grading_pending then 'marking'
         when e.results_released then 'released' else 'pending' end
  from attempts a join exams e on e.id = a.exam_id
  left join lateral (select value from decisions x where x.attempt_id = a.id order by at desc limit 1) d on true
  where a.learner = auth.uid() and a.status in ('submitted', 'terminated')
$$;

-- --------------------------------------------------- tab switches + resume
create or replace function log_event(p_attempt uuid, p_type text, p_duration int, p_severity text, p_snapshot text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a attempts; e exams; n int := 0; lim int; closed boolean := false;
begin
  select * into a from attempts where id = p_attempt for update;
  if a.id is null or a.learner <> auth.uid() then raise exception 'forbidden'; end if;
  if p_snapshot is not null and split_part(p_snapshot, '/', 1) <> p_attempt::text then raise exception 'bad snapshot path'; end if;
  insert into events (attempt_id, type, duration_sec, severity, snapshot_path, simulated)
    values (p_attempt, p_type, greatest(0, coalesce(p_duration, 0)), p_severity, p_snapshot, false);
  update attempts set last_seen_at = now(), last_activity_at = now(),
    face = case p_type when 'multiple_faces' then 'multiple' when 'no_face' then 'none' when 'looking_away' then 'away' else face end,
    camera = case when p_type = 'camera_off' then 'off' else camera end,
    mic = case when p_type = 'mic_off' then 'off' else mic end
  where id = p_attempt;
  select * into e from exams where id = a.exam_id;
  lim := coalesce((e.rules->>'tabSwitchLimit')::int, 0);
  if p_type = 'tab_switch' then
    select count(*) - a.tab_offset into n from events where attempt_id = p_attempt and type = 'tab_switch';
    if lim > 0 and n >= lim and a.status in ('in_progress', 'disconnected') and a.paused_at is null then
      perform close_attempt(p_attempt, 'auto_rules', n || ' tab switches (limit ' || lim || ')');
      closed := true;
    end if;
  end if;
  return jsonb_build_object('tab_switches', n, 'limit', lim, 'auto_submitted', closed);
end $$;

-- the learner asks to continue after the exam stopped (submitted by mistake, auto-submitted, ended, time ran out)
create or replace function request_resume(p_attempt uuid, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare a attempts;
begin
  select * into a from attempts where id = p_attempt for update;
  if a.id is null or a.learner <> auth.uid() then raise exception 'forbidden'; end if;
  if a.status not in ('submitted', 'terminated') then raise exception 'Your exam is still open.'; end if;
  if a.resume_requested_at > now() - interval '1 minute' then return; end if;
  update attempts set resume_requested_at = now(), resume_note = left(nullif(btrim(coalesce(p_note, '')), ''), 500) where id = p_attempt;
  insert into messages (exam_id, attempt_id, sender, from_role, from_name, kind, text, read_by_learner, read_by_proctor)
    values (a.exam_id, p_attempt, auth.uid(), 'learner', my_name(), 'message',
            'Request to resume my exam' || coalesce(': ' || left(nullif(btrim(coalesce(p_note, '')), ''), 500), '.'), true, false);
  perform log_audit('attempt.resume_request', p_attempt::text, left(p_note, 200));
end $$;

-- a proctor lets the learner continue where they stopped: same answers, same question, the time that was left
-- (plus any extra minutes). The clock stays frozen until the learner presses "Resume exam".
create or replace function allow_resume(p_attempt uuid, p_extra_min int default 0, p_reset_tabs boolean default false, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare a attempts; e exams; left_sec numeric; tabs int; extra int := coalesce(p_extra_min, 0);
begin
  select * into a from attempts where id = p_attempt for update;
  if a.id is null or not proctors_exam(a.exam_id) then raise exception 'forbidden'; end if;
  if a.status not in ('submitted', 'terminated') then raise exception 'The exam is still running, so there is nothing to resume.'; end if;
  select * into e from exams where id = a.exam_id;
  if e.status <> 'live' then raise exception 'The exam is not open. Set it to live before letting the learner continue.'; end if;
  if extra not between 0 and 180 then raise exception 'Extra time must be 0-180 minutes.'; end if;
  left_sec := e.duration_min * 60 + a.extra_sec - (extract(epoch from a.submitted_at - a.started_at) - a.paused_ms / 1000.0);
  if left_sec + extra * 60 < 60 then raise exception 'No time was left when the exam stopped. Add extra time to let the learner continue.'; end if;
  select count(*) into tabs from events where attempt_id = p_attempt and type = 'tab_switch';
  update attempts set status = 'in_progress', resume_pending = true, paused_at = coalesce(submitted_at, now()), submitted_at = null,
    submit_reason = null, score = null, grading_pending = false, termination_reason = null, extra_sec = extra_sec + extra * 60,
    tab_offset = case when p_reset_tabs then tabs else tab_offset end, resume_count = resume_count + 1,
    resume_requested_at = null, resume_note = null, last_activity = 'Resume allowed by proctor', last_activity_at = now()
  where id = p_attempt;
  insert into messages (exam_id, attempt_id, sender, from_role, from_name, kind, text, read_by_learner, read_by_proctor)
    values (a.exam_id, p_attempt, auth.uid(), 'proctor', my_name(), 'message',
            'You can continue your exam from where you stopped. Press "Resume exam" when you are ready; your timer starts again then.'
            || case when extra > 0 then ' ' || extra || ' extra minutes were added.' else '' end
            || case when p_reset_tabs then ' Your tab-switch count was reset.' else '' end, false, true);
  perform log_audit('attempt.resume_allowed', p_attempt::text,
    concat_ws('; ', case when extra > 0 then '+' || extra || ' min' end, case when p_reset_tabs then 'tab count reset' end, nullif(btrim(coalesce(p_note, '')), '')));
end $$;

-- the learner presses "Resume exam": the clock starts again from where it stopped
create or replace function resume_attempt(p_attempt uuid) returns void language plpgsql security definer set search_path = public as $$
declare a attempts;
begin
  select * into a from attempts where id = p_attempt for update;
  if a.id is null or a.learner <> auth.uid() then raise exception 'forbidden'; end if;
  if not a.resume_pending then return; end if;
  update attempts set paused_ms = paused_ms + coalesce(extract(epoch from now() - paused_at) * 1000, 0)::bigint, paused_at = null,
    resume_pending = false, last_seen_at = now(), last_activity = 'Resumed the exam', last_activity_at = now()
  where id = p_attempt;
  perform log_audit('attempt.resumed', p_attempt::text);
end $$;

-- a proctor's own pause / resume never releases a "waiting for the learner to resume" hold
create or replace function proctor_action(p_attempt uuid, p_action text, p_value int default null, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare a attempts;
begin
  select * into a from attempts where id = p_attempt for update;
  if a.id is null or not proctors_exam(a.exam_id) then raise exception 'forbidden'; end if;
  case p_action
    when 'pause' then update attempts set paused_at = now(), last_activity = 'Timer paused by proctor' where id = p_attempt and paused_at is null;
    when 'resume' then update attempts set paused_ms = paused_ms + (extract(epoch from now() - paused_at) * 1000)::bigint, paused_at = null,
                         last_activity = 'Timer resumed' where id = p_attempt and paused_at is not null and not resume_pending;
    when 'extra_time' then
      if coalesce(p_value, 0) not between 1 and 120 then raise exception 'extra time must be 1-120 minutes'; end if;
      update attempts set extra_sec = extra_sec + p_value * 60 where id = p_attempt;
    when 'flag' then update attempts set flagged = true where id = p_attempt;
    when 'unflag' then update attempts set flagged = false where id = p_attempt;
    when 'identity_verified' then update attempts set identity = identity || '{"status":"verified"}' where id = p_attempt;
    when 'identity_mismatch' then
      update attempts set identity = identity || '{"status":"mismatch"}' where id = p_attempt;
      insert into events (attempt_id, type, severity, snapshot_path) values (p_attempt, 'identity_mismatch', 'critical', a.identity->>'path');
    when 'terminate' then
      if coalesce(length(trim(p_reason)), 0) < 5 then raise exception 'a reason is required'; end if;
      perform close_attempt(p_attempt, 'proctor', p_reason);
      return;
    else raise exception 'unknown action';
  end case;
  perform log_audit(case p_action when 'resume' then 'attempt.resume_timer' else 'attempt.' || p_action end, p_attempt::text,
                    coalesce(p_reason, case when p_value is not null then '+' || p_value || ' min' end));
end $$;

-- a proctor adds questions to an exam they proctor, before it goes live
create or replace function add_questions_to_exam(p_exam text, p_ids text[]) returns int language plpgsql security definer set search_path = public as $$
declare e exams; added text[];
begin
  select * into e from exams where id = p_exam for update;
  if e.id is null or not proctors_exam(p_exam) then raise exception 'forbidden'; end if;
  if e.status not in ('draft', 'scheduled') then raise exception 'Questions can only be added before the exam goes live.'; end if;
  select coalesce(array_agg(x), '{}') into added from (select distinct x from unnest(p_ids) x
    where not x = any(e.question_ids) and exists (select 1 from questions where id = x)) t;
  update exams set question_ids = question_ids || added where id = p_exam;
  perform log_audit('exam.add_questions', p_exam, coalesce(array_length(added, 1), 0) || ' question(s)');
  return coalesce(array_length(added, 1), 0);
end $$;

-- ------------------------------------------------------------ privileges
-- learners never read marks, so the marks columns of answers are not readable directly (staff use staff_answer_marks)
revoke select on answers from anon, authenticated;
grant select (attempt_id, question_id, selected, saved_at) on answers to authenticated;
grant select (grading_pending, resume_requested_at, resume_note, resume_pending, resume_count, tab_offset) on attempts to authenticated;
grant select, insert, update, delete on questions, answer_key to authenticated;
grant all on questions, answer_key, answers, attempts to service_role;

-- functions: nothing for anonymous visitors; grading internals only for the server (service role)
revoke execute on function is_answered(text, text[]), answer_correct(text, text[], text[]), regrade(uuid), close_attempt(uuid, text, text),
  save_answer(uuid, text, text[]), mark_answer(uuid, text, numeric, text), set_code_result(uuid, text, int, int, text, jsonb), staff_answer_marks(),
  my_results(), log_event(uuid, text, int, text, text), request_resume(uuid, text), allow_resume(uuid, int, boolean, text), resume_attempt(uuid),
  proctor_action(uuid, text, int, text), add_questions_to_exam(text, text[]) from public, anon;
revoke execute on function regrade(uuid), set_code_result(uuid, text, int, int, text, jsonb), close_attempt(uuid, text, text) from authenticated;
grant execute on function regrade(uuid), set_code_result(uuid, text, int, int, text, jsonb), close_attempt(uuid, text, text) to service_role;
grant execute on function is_answered(text, text[]), answer_correct(text, text[], text[]), save_answer(uuid, text, text[]), mark_answer(uuid, text, numeric, text),
  staff_answer_marks(), my_results(), log_event(uuid, text, int, text, text), request_resume(uuid, text), allow_resume(uuid, int, boolean, text),
  resume_attempt(uuid), proctor_action(uuid, text, int, text), add_questions_to_exam(text, text[]) to authenticated, service_role;

-- the question bank updates live for every proctor
do $$ begin
  alter publication supabase_realtime add table questions;
exception when duplicate_object or undefined_object then null; end $$;

select 'Techademy part 2 installed' as result;
