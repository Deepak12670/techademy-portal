-- CloudCert Pro · production schema for Supabase (free plan)
-- Run with: supabase db push   (or paste into the SQL editor)
-- Principles:
--   * The browser only ever holds the anon key. Every table has RLS on.
--   * Learners never read answer keys; grading, timing and submission run in
--     SECURITY DEFINER functions that use the database clock (now()).
--   * Decisions and proctor actions are append-only audit rows.

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------- roles
create type app_role as enum ('learner', 'proctor', 'admin');
create type exam_status as enum ('draft', 'scheduled', 'live', 'closed');
create type attempt_status as enum ('not_started', 'in_progress', 'submitted', 'disconnected', 'terminated');
create type decision_value as enum ('cleared', 'malpractice', 'further_review');

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text not null,
  email text not null unique,
  role app_role not null default 'learner',
  candidate_id text unique,
  batch text,
  reference_photo_path text,          -- storage path, bucket "identity" (private)
  face_descriptor real[],             -- optional, computed in browser at enrolment
  created_at timestamptz not null default now()
);

create or replace function auth_role() returns app_role language sql stable security definer set search_path = public as
$$ select role from profiles where id = auth.uid() $$;

-- ------------------------------------------------------------- questions
create table questions (
  id text primary key,
  domain text not null,
  qtype text not null check (qtype in ('single', 'multi')),
  marks int not null default 1,
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard')),
  body text not null,
  code_lang text, code_body text,
  options jsonb not null,             -- [{id:'A', text:'…'}]
  select_count int
);
-- answer keys live apart; no policy grants learners SELECT
create table question_keys (
  question_id text primary key references questions on delete cascade,
  correct text[] not null
);

-- ----------------------------------------------------------------- exams
create table exams (
  id text primary key,
  code text not null,
  title text not null,
  batch text not null,
  exam_date date not null,
  window_start time not null,
  window_end time not null,
  duration_min int not null check (duration_min > 0),
  question_ids text[] not null default '{}',
  shuffle boolean not null default true,
  rules jsonb not null,               -- {webcam, microphone, fullscreen, tabSwitchLimit, snapshotSeconds, noiseThreshold, lookAwaySeconds}
  status exam_status not null default 'draft',
  pass_mark int not null default 70,
  results_released boolean not null default false,
  created_by uuid references profiles
);

create table proctor_assignments (
  exam_id text references exams on delete cascade,
  proctor_id uuid references profiles on delete cascade,
  primary key (exam_id, proctor_id)
);

-- per-learner exam codes (hashed); shown on the learner's schedule
create table exam_access_codes (
  exam_id text references exams on delete cascade,
  learner_id uuid references profiles on delete cascade,
  code_hash text not null,
  primary key (exam_id, learner_id)
);

-- -------------------------------------------------------------- attempts
create table attempts (
  id uuid primary key default gen_random_uuid(),
  exam_id text not null references exams,
  learner_id uuid not null references profiles,
  attempt_no int not null default 1,
  status attempt_status not null default 'not_started',
  question_order text[] not null default '{}',
  started_at timestamptz,
  submitted_at timestamptz,
  paused_at timestamptz,
  paused_ms bigint not null default 0,
  extra_sec int not null default 0,
  score int,
  flagged boolean not null default false,
  identity_status text not null default 'not_checked',
  identity_photo_path text,
  consent_version text, consent_at timestamptz,
  termination_reason text,
  last_activity text, last_activity_at timestamptz,
  unique (exam_id, learner_id, attempt_no)
);

create table answers (
  attempt_id uuid references attempts on delete cascade,
  question_id text references questions,
  selected text[] not null default '{}',
  is_correct boolean,                 -- filled at submission
  time_spent_sec int not null default 0,
  saved_at timestamptz not null default now(),
  primary key (attempt_id, question_id)
);

create table proctor_events (
  id bigint generated always as identity primary key,
  attempt_id uuid not null references attempts on delete cascade,
  event_type text not null,
  at timestamptz not null default now(),
  duration_sec int not null default 0,
  severity text not null,
  snapshot_path text,                 -- storage path or Drive link
  reviewed_by uuid references profiles,
  reviewed_at timestamptz
);
create index on proctor_events (attempt_id, at);

create table proctor_notes (
  id bigint generated always as identity primary key,
  attempt_id uuid references attempts on delete cascade,
  author uuid references profiles default auth.uid(),
  body text not null,
  at timestamptz not null default now()
);

create table review_decisions (      -- append-only; latest row wins
  id bigint generated always as identity primary key,
  attempt_id uuid not null references attempts on delete cascade,
  decision decision_value not null,
  reason text not null,
  note text,
  decided_by uuid not null references profiles default auth.uid(),
  decided_at timestamptz not null default now(),
  check (decision <> 'malpractice' or length(coalesce(note, '')) >= 15)
);

create table chat_messages (
  id bigint generated always as identity primary key,
  exam_id text not null references exams,
  attempt_id uuid references attempts,  -- null = announcement
  sender uuid not null references profiles default auth.uid(),
  kind text not null check (kind in ('message', 'warning', 'announcement')),
  body text not null check (length(body) between 1 and 1000),
  needs_ack boolean not null default false,
  acked_at timestamptz,
  read_by_learner_at timestamptz,
  read_by_proctor_at timestamptz,
  at timestamptz not null default now()
);

create table risk_settings (
  id int primary key default 1 check (id = 1),
  weights jsonb not null,
  updated_by uuid references profiles, updated_at timestamptz default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid default auth.uid(),
  action text not null,
  target text not null,
  detail text
);

-- ----------------------------------------------------------- helpers
create or replace function is_staff() returns boolean language sql stable as $$ select auth_role() in ('proctor', 'admin') $$;
create or replace function proctors_exam(e text) returns boolean language sql stable security definer set search_path = public as
$$ select auth_role() = 'admin' or exists (select 1 from proctor_assignments where exam_id = e and proctor_id = auth.uid()) $$;
create or replace function owns_attempt(a uuid) returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from attempts where id = a and learner_id = auth.uid()) $$;
create or replace function log_audit(p_action text, p_target text, p_detail text default null) returns void language sql security definer set search_path = public as
$$ insert into audit_log(action, target, detail) values (p_action, p_target, p_detail) $$;

-- ------------------------------------------------------------------ RLS
alter table profiles enable row level security;
alter table questions enable row level security;
alter table question_keys enable row level security;
alter table exams enable row level security;
alter table proctor_assignments enable row level security;
alter table exam_access_codes enable row level security;
alter table attempts enable row level security;
alter table answers enable row level security;
alter table proctor_events enable row level security;
alter table proctor_notes enable row level security;
alter table review_decisions enable row level security;
alter table chat_messages enable row level security;
alter table risk_settings enable row level security;
alter table audit_log enable row level security;

create policy "own profile or staff" on profiles for select using (id = auth.uid() or is_staff());
create policy "admin manages profiles" on profiles for all using (auth_role() = 'admin') with check (auth_role() = 'admin');

-- learners read only questions of their own in-progress attempt
create policy "staff read questions" on questions for select using (is_staff());
create policy "learner reads assigned questions" on questions for select using (
  exists (select 1 from attempts a where a.learner_id = auth.uid() and a.status = 'in_progress' and questions.id = any(a.question_order)));
create policy "admin writes questions" on questions for all using (auth_role() = 'admin') with check (auth_role() = 'admin');
create policy "admin only keys" on question_keys for all using (auth_role() = 'admin') with check (auth_role() = 'admin');

create policy "read exams" on exams for select using (is_staff() or batch = (select batch from profiles where id = auth.uid()));
create policy "admin writes exams" on exams for all using (auth_role() = 'admin') with check (auth_role() = 'admin');
create policy "staff read assignments" on proctor_assignments for select using (is_staff());
create policy "admin writes assignments" on proctor_assignments for all using (auth_role() = 'admin') with check (auth_role() = 'admin');
-- exam_access_codes: no policies -> only security definer functions read it

-- attempts: no direct writes from clients; all changes via functions below
create policy "learner reads own attempt" on attempts for select using (learner_id = auth.uid());
create policy "proctor reads assigned" on attempts for select using (proctors_exam(exam_id));

create policy "learner reads own answers" on answers for select using (owns_attempt(attempt_id));
create policy "proctor reads answers" on answers for select using (exists (select 1 from attempts a where a.id = attempt_id and proctors_exam(a.exam_id)));

create policy "proctor reads events" on proctor_events for select using (exists (select 1 from attempts a where a.id = attempt_id and proctors_exam(a.exam_id)));
create policy "proctor reviews events" on proctor_events for update using (exists (select 1 from attempts a where a.id = attempt_id and proctors_exam(a.exam_id)));

create policy "proctor notes" on proctor_notes for all using (exists (select 1 from attempts a where a.id = attempt_id and proctors_exam(a.exam_id)))
  with check (author = auth.uid());
create policy "proctor reads decisions" on review_decisions for select using (exists (select 1 from attempts a where a.id = attempt_id and proctors_exam(a.exam_id)));
-- decisions are inserted only through record_decision()

create policy "chat read" on chat_messages for select using (
  proctors_exam(exam_id)
  or owns_attempt(attempt_id)
  or (attempt_id is null and exists (select 1 from attempts a where a.exam_id = chat_messages.exam_id and a.learner_id = auth.uid())));
create policy "learner asks proctor" on chat_messages for insert with check (sender = auth.uid() and kind = 'message' and owns_attempt(attempt_id));
create policy "proctor sends" on chat_messages for insert with check (sender = auth.uid() and proctors_exam(exam_id));
create policy "chat read receipts" on chat_messages for update using (proctors_exam(exam_id) or owns_attempt(attempt_id));

create policy "staff read settings" on risk_settings for select using (is_staff());
create policy "admin writes settings" on risk_settings for all using (auth_role() = 'admin') with check (auth_role() = 'admin');
create policy "admin reads audit" on audit_log for select using (auth_role() = 'admin');

-- ----------------------------------------------------- server functions
-- remaining time from the database clock
create or replace function remaining_seconds(p_attempt uuid) returns int language plpgsql stable security definer set search_path = public as $$
declare a attempts; e exams; used numeric;
begin
  select * into a from attempts where id = p_attempt;
  if not (a.learner_id = auth.uid() or proctors_exam(a.exam_id)) then raise exception 'forbidden'; end if;
  select * into e from exams where id = a.exam_id;
  if a.started_at is null then return e.duration_min * 60; end if;
  used := extract(epoch from (coalesce(a.submitted_at, now()) - a.started_at))
          - (a.paused_ms + coalesce(extract(epoch from now() - a.paused_at) * 1000, 0)) / 1000.0;
  return greatest(0, floor(e.duration_min * 60 + a.extra_sec - used));
end $$;

create or replace function start_attempt(p_attempt uuid, p_consent_version text default 'v1') returns attempts language plpgsql security definer set search_path = public as $$
declare a attempts; e exams; local_now timestamp := now() at time zone 'Asia/Kolkata';  -- set to your exam timezone
begin
  select * into a from attempts where id = p_attempt for update;
  if a.learner_id <> auth.uid() then raise exception 'forbidden'; end if;
  select * into e from exams where id = a.exam_id;
  if e.status <> 'live' or local_now::date <> e.exam_date or local_now::time not between e.window_start and e.window_end then
    raise exception 'exam window is closed'; end if;
  if a.status in ('submitted', 'terminated') then raise exception 'attempt closed'; end if;
  if a.status = 'not_started' then
    update attempts set status = 'in_progress', started_at = now(), consent_version = p_consent_version, consent_at = now(),
      question_order = case when e.shuffle then (select array_agg(q order by random()) from unnest(e.question_ids) q) else e.question_ids end
    where id = p_attempt returning * into a;
    perform log_audit('attempt.start', p_attempt::text);
  else
    update attempts set status = 'in_progress', last_activity = 'Reconnected', last_activity_at = now() where id = p_attempt returning * into a;
    perform log_audit('attempt.resume', p_attempt::text);
  end if;
  return a;
end $$;

create or replace function save_answer(p_attempt uuid, p_question text, p_options text[], p_time_spent int default 0) returns void language plpgsql security definer set search_path = public as $$
declare a attempts;
begin
  select * into a from attempts where id = p_attempt;
  if a.learner_id <> auth.uid() or a.status <> 'in_progress' or a.paused_at is not null then raise exception 'not accepting answers'; end if;
  if remaining_seconds(p_attempt) <= 0 then raise exception 'time is up'; end if;
  if not p_question = any(a.question_order) then raise exception 'question not in paper'; end if;
  insert into answers(attempt_id, question_id, selected, time_spent_sec) values (p_attempt, p_question, p_options, p_time_spent)
    on conflict (attempt_id, question_id) do update set selected = excluded.selected, time_spent_sec = answers.time_spent_sec + excluded.time_spent_sec, saved_at = now();
  update attempts set last_activity = 'Answering', last_activity_at = now() where id = p_attempt;
end $$;

create or replace function submit_attempt(p_attempt uuid, p_reason text default 'learner') returns int language plpgsql security definer set search_path = public as $$
declare a attempts; got int; total int;
begin
  select * into a from attempts where id = p_attempt for update;
  if not (a.learner_id = auth.uid() or proctors_exam(a.exam_id)) then raise exception 'forbidden'; end if;
  if a.status in ('submitted', 'terminated') then return a.score; end if;
  update answers s set is_correct = (select s.selected @> k.correct and k.correct @> s.selected from question_keys k where k.question_id = s.question_id)
    where s.attempt_id = p_attempt;
  select coalesce(sum(q.marks) filter (where s.is_correct), 0), coalesce(sum(q.marks), 0) into got, total
    from unnest(a.question_order) qid join questions q on q.id = qid left join answers s on s.attempt_id = p_attempt and s.question_id = qid;
  update attempts set status = case when p_reason = 'proctor' then 'terminated'::attempt_status else 'submitted' end,
    submitted_at = now(), paused_at = null, score = case when total > 0 then round(100.0 * got / total) else 0 end
    where id = p_attempt returning * into a;
  perform log_audit(case when p_reason = 'proctor' then 'attempt.terminate' else 'attempt.submit' end, p_attempt::text, p_reason);
  return a.score;
end $$;

create or replace function log_event(p_attempt uuid, p_type text, p_duration int, p_severity text, p_snapshot text default null) returns void language plpgsql security definer set search_path = public as $$
declare a attempts; e exams; n int;
begin
  select * into a from attempts where id = p_attempt;
  if a.learner_id <> auth.uid() then raise exception 'forbidden'; end if;
  insert into proctor_events(attempt_id, event_type, duration_sec, severity, snapshot_path) values (p_attempt, p_type, greatest(0, p_duration), p_severity, p_snapshot);
  update attempts set last_activity = p_type, last_activity_at = now() where id = p_attempt;
  select * into e from exams where id = a.exam_id;
  if p_type = 'tab_switch' and (e.rules->>'tabSwitchLimit')::int > 0 then
    select count(*) into n from proctor_events where attempt_id = p_attempt and event_type = 'tab_switch';
    if n >= (e.rules->>'tabSwitchLimit')::int then perform submit_attempt(p_attempt, 'auto_rules'); end if;
  end if;
end $$;

create or replace function proctor_action(p_attempt uuid, p_action text, p_value int default null, p_reason text default null) returns void language plpgsql security definer set search_path = public as $$
declare a attempts;
begin
  select * into a from attempts where id = p_attempt for update;
  if not proctors_exam(a.exam_id) then raise exception 'forbidden'; end if;
  case p_action
    when 'pause' then update attempts set paused_at = now() where id = p_attempt and paused_at is null;
    when 'resume' then update attempts set paused_ms = paused_ms + extract(epoch from now() - paused_at) * 1000, paused_at = null where id = p_attempt and paused_at is not null;
    when 'extra_time' then update attempts set extra_sec = extra_sec + p_value * 60 where id = p_attempt;
    when 'flag' then update attempts set flagged = true where id = p_attempt;
    when 'unflag' then update attempts set flagged = false where id = p_attempt;
    when 'terminate' then
      if coalesce(length(p_reason), 0) < 10 then raise exception 'a reason is required'; end if;
      update attempts set termination_reason = p_reason where id = p_attempt;
      perform submit_attempt(p_attempt, 'proctor');
    else raise exception 'unknown action';
  end case;
  perform log_audit('attempt.' || p_action, p_attempt::text, coalesce(p_reason, p_value::text));
end $$;

create or replace function record_decision(p_attempt uuid, p_decision decision_value, p_reason text, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare a attempts;
begin
  select * into a from attempts where id = p_attempt;
  if not proctors_exam(a.exam_id) then raise exception 'forbidden'; end if;
  if a.status not in ('submitted', 'terminated') then raise exception 'attempt still running'; end if;
  insert into review_decisions(attempt_id, decision, reason, note) values (p_attempt, p_decision, p_reason, p_note);
  perform log_audit('decision.' || p_decision, p_attempt::text, p_reason);
end $$;

-- learner results: only when released, never for malpractice
create or replace view my_results with (security_invoker = on) as
  select a.id, a.exam_id, e.title, a.submitted_at,
    case when e.results_released and coalesce(d.decision, 'cleared') <> 'malpractice' then a.score end as score,
    case when coalesce(d.decision, 'cleared') = 'malpractice' then 'withheld' when e.results_released then 'released' else 'pending' end as result_state
  from attempts a join exams e on e.id = a.exam_id
  left join lateral (select decision from review_decisions r where r.attempt_id = a.id order by decided_at desc limit 1) d on true
  where a.learner_id = auth.uid();

-- ------------------------------------------------ storage & realtime
insert into storage.buckets (id, name, public) values ('live-snapshots', 'live-snapshots', false), ('identity', 'identity', false) on conflict do nothing;
-- live-snapshots/<exam>/<attempt>/latest.jpg is overwritten every ~20 s (< 20 KB); evidence goes to Drive via Apps Script.
create policy "learner writes own live snapshot" on storage.objects for insert to authenticated
  with check (bucket_id = 'live-snapshots' and owns_attempt(((storage.foldername(name))[2])::uuid));
create policy "learner overwrites own live snapshot" on storage.objects for update to authenticated
  using (bucket_id = 'live-snapshots' and owns_attempt(((storage.foldername(name))[2])::uuid));
create policy "proctor reads live snapshots" on storage.objects for select to authenticated
  using (bucket_id = 'live-snapshots' and proctors_exam((storage.foldername(name))[1]));

alter publication supabase_realtime add table attempts, proctor_events, chat_messages;

-- 30-day retention for evidence metadata (schedule with pg_cron, free on Supabase)
-- select cron.schedule('purge-evidence', '0 3 * * *', $$update proctor_events set snapshot_path = null where at < now() - interval '30 days'$$);
