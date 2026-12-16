-- Techademy assessments & proctoring: database schema for Supabase.
--
-- Principles
--   * The browser only holds the anon key. Every table has row level security.
--   * Accounts are created by an admin (Vercel API function with the service
--     role key). There is no public sign-up and no password-reset email.
--     Passwords live only in Supabase Auth, never in these tables.
--   * Learners never read the answer key. Timing, grading, auto-submit and
--     proctor actions run in SECURITY DEFINER functions on the database clock.
--   * Snapshots are private Storage objects; a daily job deletes them after 30 days.

create extension if not exists pgcrypto;

-- ------------------------------------------------------------------- types
create type app_role as enum ('learner', 'proctor', 'admin');
create type exam_status as enum ('draft', 'scheduled', 'live', 'closed');
create type attempt_status as enum ('not_started', 'in_progress', 'submitted', 'disconnected', 'terminated');
create type decision_value as enum ('cleared', 'malpractice', 'further_review');

-- ------------------------------------------------------------------ people
-- The learner record, exactly as the learner list is supplied:
--   Learner ID, Full name, Email (login ID), Phone (10 digits), Batch,
--   Password (Supabase Auth only), Photo (optional).
create table learners (
  user_id uuid primary key references auth.users on delete cascade,
  learner_id text not null unique check (length(trim(learner_id)) between 1 and 40),   -- as printed on the ID card
  full_name text not null check (length(trim(full_name)) between 1 and 120),          -- as on the ID card
  email text not null unique check (email = lower(email) and email like '%_@_%.__%'),  -- the login ID
  phone text not null check (phone ~ '^[0-9]{10}$'),
  batch text not null check (length(trim(batch)) between 1 and 40),
  photo_path text,                                   -- object in the private "learner-photos" bucket
  must_change_password boolean not null default true,
  avatar_hue int not null default floor(random() * 360),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on learners (batch);

create table staff (
  user_id uuid primary key references auth.users on delete cascade,
  full_name text not null,
  email text not null unique check (email = lower(email)),
  role app_role not null check (role in ('proctor', 'admin')),
  must_change_password boolean not null default true,
  created_at timestamptz not null default now()
);

create or replace function auth_role() returns app_role language sql stable security definer set search_path = public as $$
  select coalesce((select role from staff where user_id = auth.uid()),
                  (select 'learner'::app_role from learners where user_id = auth.uid()))
$$;
create or replace function is_staff() returns boolean language sql stable as $$ select auth_role() in ('proctor', 'admin') $$;
create or replace function is_admin() returns boolean language sql stable as $$ select auth_role() = 'admin' $$;
create or replace function my_name() returns text language sql stable security definer set search_path = public as $$
  select coalesce((select full_name from staff where user_id = auth.uid()), (select full_name from learners where user_id = auth.uid()), 'System')
$$;

-- --------------------------------------------------------------- questions
create table questions (
  id text primary key,
  domain text not null,
  type text not null check (type in ('single', 'multi')),
  marks int not null default 1 check (marks > 0),
  difficulty text not null default 'Medium' check (difficulty in ('Easy', 'Medium', 'Hard')),
  text text not null,
  code jsonb,                       -- {lang, body}
  options jsonb not null,           -- [{id, text}]
  select_count int,
  created_at timestamptz not null default now()
);
-- kept apart: no policy lets a learner read it
create table answer_key (
  question_id text primary key references questions on delete cascade,
  correct text[] not null
);

-- ------------------------------------------------------------------- exams
create table exams (
  id text primary key,
  code text not null,
  title text not null,
  batch text not null,
  exam_date date not null,
  window_start time not null,
  window_end time not null,
  duration_min int not null check (duration_min between 1 and 600),
  question_ids text[] not null default '{}',
  shuffle boolean not null default true,
  rules jsonb not null default '{"webcam":true,"microphone":true,"fullscreen":true,"tabSwitchLimit":5,"snapshotSeconds":150,"noiseThreshold":45,"lookAwaySeconds":6}',
  status exam_status not null default 'draft',
  results_released boolean not null default false,
  pass_mark int not null default 70 check (pass_mark between 0 and 100),
  created_at timestamptz not null default now()
);
create table exam_proctors (
  exam_id text references exams on delete cascade,
  proctor_id uuid references staff on delete cascade,
  primary key (exam_id, proctor_id)
);

-- ---------------------------------------------------------------- attempts
create table attempts (
  id uuid primary key default gen_random_uuid(),
  exam_id text not null references exams on delete cascade,
  learner uuid not null references learners on delete cascade,
  attempt_no int not null default 1,
  status attempt_status not null default 'not_started',
  started_at timestamptz,
  submitted_at timestamptz,
  submit_reason text,
  extra_sec int not null default 0,
  paused_ms bigint not null default 0,
  paused_at timestamptz,
  question_order text[] not null default '{}',
  current_index int not null default 0,
  marked text[] not null default '{}',
  score int,
  flagged boolean not null default false,
  identity jsonb not null default '{"status":"not_checked","simulated":false}',
  camera text not null default 'off' check (camera in ('on', 'off', 'blocked')),
  mic text not null default 'off' check (mic in ('on', 'off', 'blocked')),
  face text not null default 'unknown' check (face in ('ok', 'none', 'multiple', 'away', 'unknown')),
  last_activity text not null default 'Not started',
  last_activity_at timestamptz not null default now(),
  last_seen_at timestamptz,                       -- heartbeat from the learner's browser
  live_snap_path text,                            -- latest periodic snapshot (Storage)
  live_snap_at timestamptz,
  termination_reason text,
  unique (exam_id, learner, attempt_no)
);
create index on attempts (exam_id);
create index on attempts (learner);

create table answers (
  attempt_id uuid references attempts on delete cascade,
  question_id text references questions,
  selected text[] not null,
  saved_at timestamptz not null default now(),
  primary key (attempt_id, question_id)
);

-- one row per attempt: what the learner agreed to before starting
create table consents (
  attempt_id uuid primary key references attempts on delete cascade,
  learner uuid not null references learners on delete cascade,
  version text not null,
  statement text not null,
  monitoring boolean not null,
  privacy boolean not null,
  ai_assistant boolean not null default false,
  user_agent text,
  accepted_at timestamptz not null default now(),
  check (monitoring and privacy)
);

create table events (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references attempts on delete cascade,
  type text not null check (type in ('multiple_faces','no_face','looking_away','tab_switch','fullscreen_exit','mic_off','camera_off','voice','inactivity','network_lost','copy_paste','identity_mismatch')),
  at timestamptz not null default now(),
  duration_sec int not null default 0,
  severity text not null check (severity in ('critical', 'high', 'medium', 'low')),
  simulated boolean not null default false,
  reviewed boolean not null default false,
  snapshot_path text
);
create index on events (attempt_id, at);

-- every stored image: the 30-day purge works from this table
create table snapshots (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references attempts on delete cascade,
  path text not null unique,                      -- "<attempt_id>/<file>.jpg" in bucket "snapshots"
  kind text not null check (kind in ('live', 'periodic', 'event', 'identity')),
  taken_at timestamptz not null default now()
);
create index on snapshots (taken_at);

create table notes (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references attempts on delete cascade,
  author uuid not null default auth.uid() references staff,
  author_name text not null default my_name(),
  text text not null check (length(text) between 1 and 2000),
  at timestamptz not null default now()
);

create table decisions (           -- append-only; the latest row wins
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references attempts on delete cascade,
  value decision_value not null,
  reason text not null,
  note text not null default '',
  decided_by uuid not null references staff,
  decided_by_name text not null,
  at timestamptz not null default now()
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  exam_id text not null references exams on delete cascade,
  attempt_id uuid references attempts on delete cascade,      -- null = announcement to the whole exam
  sender uuid default auth.uid(),
  from_role text not null check (from_role in ('learner', 'proctor', 'system')),
  from_name text not null,
  kind text not null default 'message' check (kind in ('message', 'warning', 'announcement')),
  text text not null check (length(text) between 1 and 2000),
  at timestamptz not null default now(),
  read_by_learner boolean not null default false,
  read_by_proctor boolean not null default false,
  needs_ack boolean not null default false,
  acked boolean not null default false,
  auto boolean not null default false,
  ai boolean not null default false,
  in_reply_to uuid references messages on delete set null
);
create index on messages (exam_id, at);
create unique index one_auto_reply on messages (in_reply_to) where auto;

create table settings (
  id int primary key default 1 check (id = 1),
  weights jsonb
);
insert into settings (id) values (1);

create table audit (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  actor uuid default auth.uid(),
  actor_name text not null default my_name(),
  role text not null default coalesce(auth_role()::text, 'system'),
  action text not null,
  target text not null,
  detail text
);
create index on audit (at desc);

-- --------------------------------------------------------------- helpers
create or replace function proctors_exam(e text) returns boolean language sql stable security definer set search_path = public as $$
  select is_admin() or exists (select 1 from exam_proctors where exam_id = e and proctor_id = auth.uid())
$$;
create or replace function owns_attempt(a uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from attempts where id = a and learner = auth.uid())
$$;
create or replace function can_see_attempt(a uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from attempts t where t.id = a and (t.learner = auth.uid() or proctors_exam(t.exam_id)))
$$;
create or replace function log_audit(p_action text, p_target text, p_detail text default null) returns void
language sql security definer set search_path = public as $$
  insert into audit (action, target, detail) values (p_action, p_target, p_detail)
$$;
create or replace function touch_updated_at() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create trigger learners_touch before update on learners for each row execute function touch_updated_at();

-- ------------------------------------------------------------------ RLS
alter table learners enable row level security;
alter table staff enable row level security;
alter table questions enable row level security;
alter table answer_key enable row level security;
alter table exams enable row level security;
alter table exam_proctors enable row level security;
alter table attempts enable row level security;
alter table answers enable row level security;
alter table consents enable row level security;
alter table events enable row level security;
alter table snapshots enable row level security;
alter table notes enable row level security;
alter table decisions enable row level security;
alter table messages enable row level security;
alter table settings enable row level security;
alter table audit enable row level security;

-- people: a learner sees only their own record; staff see everyone. Accounts
-- are created by the admin API (service role); admins may edit details here.
create policy "learner reads self" on learners for select to authenticated using (user_id = auth.uid() or is_staff());
create policy "admin edits learners" on learners for update to authenticated using (is_admin()) with check (is_admin());
create policy "admin deletes learners" on learners for delete to authenticated using (is_admin());
create policy "staff read staff" on staff for select to authenticated using (user_id = auth.uid() or is_staff());
create policy "admin edits staff" on staff for update to authenticated using (is_admin()) with check (is_admin());

-- questions: staff read all; a learner reads only the questions of their own running or finished paper
create policy "read questions" on questions for select to authenticated using (
  is_staff() or exists (select 1 from attempts a where a.learner = auth.uid() and a.status <> 'not_started' and questions.id = any(a.question_order)));
create policy "admin writes questions" on questions for all to authenticated using (is_admin()) with check (is_admin());
create policy "staff read key" on answer_key for select to authenticated using (is_staff());
create policy "admin writes key" on answer_key for all to authenticated using (is_admin()) with check (is_admin());

create policy "read exams" on exams for select to authenticated using (
  is_staff() or (status <> 'draft' and batch = (select batch from learners where user_id = auth.uid())));
create policy "admin writes exams" on exams for all to authenticated using (is_admin()) with check (is_admin());
create policy "staff read assignments" on exam_proctors for select to authenticated using (is_staff());
create policy "admin writes assignments" on exam_proctors for all to authenticated using (is_admin()) with check (is_admin());

-- attempts and everything under them change only through the functions below
create policy "read attempts" on attempts for select to authenticated using (learner = auth.uid() or proctors_exam(exam_id));
create policy "read answers" on answers for select to authenticated using (can_see_attempt(attempt_id));
create policy "read consents" on consents for select to authenticated using (can_see_attempt(attempt_id));
create policy "proctor reads events" on events for select to authenticated using (
  exists (select 1 from attempts a where a.id = attempt_id and proctors_exam(a.exam_id)));
create policy "learner reads own events" on events for select to authenticated using (owns_attempt(attempt_id));
create policy "read snapshots" on snapshots for select to authenticated using (
  exists (select 1 from attempts a where a.id = attempt_id and proctors_exam(a.exam_id)));
create policy "proctor reads notes" on notes for select to authenticated using (
  exists (select 1 from attempts a where a.id = attempt_id and proctors_exam(a.exam_id)));
create policy "proctor adds notes" on notes for insert to authenticated with check (
  author = auth.uid() and exists (select 1 from attempts a where a.id = attempt_id and proctors_exam(a.exam_id)));
create policy "proctor reads decisions" on decisions for select to authenticated using (
  exists (select 1 from attempts a where a.id = attempt_id and proctors_exam(a.exam_id)));

create policy "read messages" on messages for select to authenticated using (
  proctors_exam(exam_id) or owns_attempt(attempt_id)
  or (attempt_id is null and exists (select 1 from attempts a where a.exam_id = messages.exam_id and a.learner = auth.uid())));
create policy "learner writes" on messages for insert to authenticated with check (
  sender = auth.uid() and from_role = 'learner' and kind = 'message' and not auto and not ai and owns_attempt(attempt_id)
  and from_name = my_name());
create policy "proctor writes" on messages for insert to authenticated with check (
  sender = auth.uid() and from_role = 'proctor' and not auto and proctors_exam(exam_id) and from_name = my_name());

create policy "staff read settings" on settings for select to authenticated using (true);
create policy "admin writes settings" on settings for update to authenticated using (is_admin()) with check (is_admin());
create policy "admin reads audit" on audit for select to authenticated using (is_admin());
create policy "staff write audit" on audit for insert to authenticated with check (is_staff() and actor = auth.uid());

-- ------------------------------------------------------ server functions
create or replace function server_now() returns timestamptz language sql stable as $$ select now() $$;

-- remaining time from the database clock
create or replace function remaining_seconds(p_attempt uuid) returns int language plpgsql stable security definer set search_path = public as $$
declare a attempts; e exams; used numeric;
begin
  select * into a from attempts where id = p_attempt;
  if a.id is null or not (a.learner = auth.uid() or proctors_exam(a.exam_id) or auth.uid() is null) then raise exception 'forbidden'; end if;
  select * into e from exams where id = a.exam_id;
  if a.started_at is null then return e.duration_min * 60; end if;
  used := extract(epoch from (coalesce(a.submitted_at, now()) - a.started_at))
          - (a.paused_ms + coalesce(extract(epoch from now() - a.paused_at) * 1000, 0)) / 1000.0;
  return greatest(0, floor(e.duration_min * 60 + a.extra_sec - used));
end $$;

-- a learner's attempts for every published exam of their batch (created on first sign-in)
create or replace function ensure_my_attempts() returns void language plpgsql security definer set search_path = public as $$
declare l learners;
begin
  select * into l from learners where user_id = auth.uid();
  if l.user_id is null then return; end if;
  insert into attempts (exam_id, learner)
    select e.id, l.user_id from exams e
    where e.batch = l.batch and e.status <> 'draft'
      and not exists (select 1 from attempts a where a.exam_id = e.id and a.learner = l.user_id)
  on conflict do nothing;
end $$;

-- consent for one attempt; start_attempt refuses without it
create or replace function record_consent(p_attempt uuid, p_version text, p_statement text, p_ai boolean, p_user_agent text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not owns_attempt(p_attempt) then raise exception 'forbidden'; end if;
  insert into consents (attempt_id, learner, version, statement, monitoring, privacy, ai_assistant, user_agent)
    values (p_attempt, auth.uid(), p_version, p_statement, true, true, coalesce(p_ai, false), left(p_user_agent, 300))
  on conflict (attempt_id) do update set version = excluded.version, statement = excluded.statement,
    ai_assistant = excluded.ai_assistant, user_agent = excluded.user_agent, accepted_at = now();
  perform log_audit('consent.accept', p_attempt::text, p_version || case when p_ai then ' +ai' else '' end);
end $$;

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
      question_order = case when e.shuffle then (select array_agg(q order by random()) from unnest(e.question_ids) q) else e.question_ids end,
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

create or replace function save_answer(p_attempt uuid, p_question text, p_options text[]) returns void language plpgsql security definer set search_path = public as $$
declare a attempts;
begin
  select * into a from attempts where id = p_attempt;
  if a.id is null or a.learner <> auth.uid() then raise exception 'forbidden'; end if;
  if a.status not in ('in_progress', 'disconnected') or a.paused_at is not null then raise exception 'not accepting answers'; end if;
  if remaining_seconds(p_attempt) <= -15 then raise exception 'time is up'; end if;   -- small grace for network delay
  if not p_question = any(a.question_order) then raise exception 'question not in paper'; end if;
  insert into answers (attempt_id, question_id, selected) values (p_attempt, p_question, coalesce(p_options, '{}'))
    on conflict (attempt_id, question_id) do update set selected = excluded.selected, saved_at = now();
  update attempts set status = 'in_progress', last_seen_at = now(),
    last_activity = 'Answering question ' || (array_position(a.question_order, p_question)), last_activity_at = now() where id = p_attempt;
end $$;

-- grading against the key the learner never sees
create or replace function grade_attempt(p_attempt uuid) returns int language sql stable security definer set search_path = public as $$
  select case when sum(q.marks) > 0 then round(100.0 * coalesce(sum(q.marks) filter (
           where s.selected is not null and s.selected @> k.correct and k.correct @> s.selected), 0) / sum(q.marks))::int else 0 end
  from attempts a cross join lateral unnest(a.question_order) qid
  join questions q on q.id = qid
  left join answer_key k on k.question_id = qid
  left join answers s on s.attempt_id = a.id and s.question_id = qid
  where a.id = p_attempt
$$;

create or replace function close_attempt(p_attempt uuid, p_reason text, p_detail text) returns attempts
language plpgsql security definer set search_path = public as $$
declare a attempts; terminated boolean := p_reason = 'proctor';
begin
  update attempts set status = case when terminated then 'terminated'::attempt_status else 'submitted' end,
    submitted_at = now(), submit_reason = p_reason, paused_ms = paused_ms + coalesce(extract(epoch from now() - paused_at) * 1000, 0)::bigint,
    paused_at = null, score = grade_attempt(p_attempt), termination_reason = case when terminated then p_detail else termination_reason end,
    last_activity = case p_reason when 'proctor' then 'Ended by proctor' when 'timeout' then 'Auto-submitted (time up)'
      when 'auto_rules' then 'Auto-submitted (rules)' else 'Exam submitted' end, last_activity_at = now()
  where id = p_attempt and status not in ('submitted', 'terminated') returning * into a;
  if a.id is not null then
    perform log_audit(case when terminated then 'attempt.terminate' else 'attempt.submit' end, p_attempt::text, coalesce(p_detail, p_reason));
  end if;
  return a;
end $$;
revoke execute on function close_attempt(uuid, text, text) from public, anon, authenticated;

create or replace function submit_attempt(p_attempt uuid, p_reason text default 'learner') returns void language plpgsql security definer set search_path = public as $$
declare a attempts;
begin
  select * into a from attempts where id = p_attempt for update;
  if a.id is null or a.learner <> auth.uid() then raise exception 'forbidden'; end if;
  if p_reason not in ('learner', 'timeout') then raise exception 'bad reason'; end if;
  if p_reason = 'timeout' and remaining_seconds(p_attempt) > 5 then raise exception 'time is not up'; end if;
  perform close_attempt(p_attempt, p_reason, null);
end $$;

-- learner's browser reports what it sees; the database applies the exam rules.
-- Returns the number of tab switches so far and whether the attempt was auto-submitted.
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
    select count(*) into n from events where attempt_id = p_attempt and type = 'tab_switch';
    if lim > 0 and n >= lim and a.status in ('in_progress', 'disconnected') then
      perform close_attempt(p_attempt, 'auto_rules', n || ' tab switches (limit ' || lim || ')');
      closed := true;
    end if;
  end if;
  return jsonb_build_object('tab_switches', n, 'limit', lim, 'auto_submitted', closed);
end $$;

-- small state the learner's browser keeps current (heartbeat, device status, position)
create or replace function update_attempt_state(p_attempt uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare a attempts;
begin
  select * into a from attempts where id = p_attempt;
  if a.id is null or a.learner <> auth.uid() then raise exception 'forbidden'; end if;
  if p ? 'live_snap_path' and split_part(p->>'live_snap_path', '/', 1) <> p_attempt::text then raise exception 'bad snapshot path'; end if;
  update attempts set
    last_seen_at = now(),
    status = case when a.status = 'disconnected' and coalesce((p->>'online')::boolean, true) then 'in_progress'
                  when a.status = 'in_progress' and (p->>'online')::boolean = false then 'disconnected' else status end,
    current_index = coalesce((p->>'current_index')::int, current_index),
    marked = coalesce((select array_agg(x) from jsonb_array_elements_text(p->'marked') x), case when p ? 'marked' then '{}' else marked end),
    camera = coalesce(p->>'camera', camera),
    mic = coalesce(p->>'mic', mic),
    face = coalesce(p->>'face', face),
    -- the check-in photo; once a proctor has decided (verified / mismatch) the learner cannot change it
    identity = case when p ? 'identity' and coalesce(a.identity->>'status', 'not_checked') in ('not_checked', 'pending') then
      jsonb_build_object('status', case when p->'identity'->>'status' in ('pending', 'mismatch') then p->'identity'->>'status' else 'pending' end,
                         'path', p->'identity'->>'path', 'simulated', false) else identity end,
    live_snap_path = coalesce(p->>'live_snap_path', live_snap_path),
    live_snap_at = case when p ? 'live_snap_path' then now() else live_snap_at end,
    last_activity = coalesce(left(p->>'last_activity', 80), last_activity),
    last_activity_at = case when p ? 'last_activity' then now() else last_activity_at end
  where id = p_attempt;
end $$;

-- an image the learner's browser uploaded to Storage
create or replace function register_snapshot(p_attempt uuid, p_path text, p_kind text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not owns_attempt(p_attempt) or split_part(p_path, '/', 1) <> p_attempt::text then raise exception 'forbidden'; end if;
  insert into snapshots (attempt_id, path, kind) values (p_attempt, p_path, p_kind) on conflict (path) do update set taken_at = now();
end $$;

-- the automatic answer the learner's page posts when no proctor has replied (labelled "Auto-reply")
create or replace function auto_reply(p_message uuid, p_text text, p_ai boolean) returns void language plpgsql security definer set search_path = public as $$
declare m messages; pname text;
begin
  select * into m from messages where id = p_message;
  if m.id is null or m.from_role <> 'learner' or not owns_attempt(m.attempt_id) then raise exception 'forbidden'; end if;
  if m.read_by_proctor or exists (select 1 from messages r where r.attempt_id = m.attempt_id and r.from_role = 'proctor' and not r.auto and r.at > m.at) then return; end if;
  select s.full_name into pname from exam_proctors p join staff s on s.user_id = p.proctor_id where p.exam_id = m.exam_id order by s.full_name limit 1;
  insert into messages (exam_id, attempt_id, sender, from_role, from_name, kind, text, read_by_learner, read_by_proctor, auto, ai, in_reply_to)
    values (m.exam_id, m.attempt_id, null, 'proctor', coalesce(pname, 'Proctor'), 'message', left(p_text, 2000), false, false, true, coalesce(p_ai, false), m.id)
  on conflict do nothing;
end $$;

create or replace function mark_read(p_ids uuid[], p_who text) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_who = 'learner' then
    update messages m set read_by_learner = true where id = any(p_ids) and (owns_attempt(m.attempt_id)
      or (m.attempt_id is null and exists (select 1 from attempts a where a.exam_id = m.exam_id and a.learner = auth.uid())));
  elsif p_who = 'proctor' then
    update messages m set read_by_proctor = true where id = any(p_ids) and proctors_exam(m.exam_id);
  end if;
end $$;

create or replace function ack_message(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  update messages set acked = true, read_by_learner = true where id = p_id and owns_attempt(attempt_id);
end $$;

create or replace function review_events(p_ids uuid[], p_reviewed boolean) returns void language plpgsql security definer set search_path = public as $$
begin
  update events ev set reviewed = p_reviewed where id = any(p_ids)
    and exists (select 1 from attempts a where a.id = ev.attempt_id and proctors_exam(a.exam_id));
  perform log_audit('event.review', array_length(p_ids, 1) || ' event(s)');
end $$;

create or replace function proctor_action(p_attempt uuid, p_action text, p_value int default null, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare a attempts;
begin
  select * into a from attempts where id = p_attempt for update;
  if a.id is null or not proctors_exam(a.exam_id) then raise exception 'forbidden'; end if;
  case p_action
    when 'pause' then update attempts set paused_at = now(), last_activity = 'Timer paused by proctor' where id = p_attempt and paused_at is null;
    when 'resume' then update attempts set paused_ms = paused_ms + (extract(epoch from now() - paused_at) * 1000)::bigint, paused_at = null,
                         last_activity = 'Timer resumed' where id = p_attempt and paused_at is not null;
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

create or replace function record_decision(p_attempt uuid, p_value decision_value, p_reason text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare a attempts;
begin
  select * into a from attempts where id = p_attempt;
  if a.id is null or not proctors_exam(a.exam_id) then raise exception 'forbidden'; end if;
  if a.status not in ('submitted', 'terminated') then raise exception 'attempt still running'; end if;
  insert into decisions (attempt_id, value, reason, note, decided_by, decided_by_name) values (p_attempt, p_value, p_reason, coalesce(p_note, ''), auth.uid(), my_name());
  perform log_audit('decision.' || p_value, p_attempt::text, p_reason);
end $$;

-- closes attempts whose time ran out while the learner was away (called by staff pages and the daily job)
create or replace function close_expired_attempts() returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if auth.uid() is not null and not is_staff() then raise exception 'forbidden'; end if;
  for r in select id from attempts where status in ('in_progress', 'disconnected') and paused_at is null loop
    if remaining_seconds(r.id) <= 0 then perform close_attempt(r.id, 'timeout', 'time ran out'); n := n + 1; end if;
  end loop;
  return n;
end $$;

-- first sign-in: the learner or staff member has just set their own password
create or replace function password_changed() returns void language sql security definer set search_path = public as $$
  update learners set must_change_password = false where user_id = auth.uid();
  update staff set must_change_password = false where user_id = auth.uid();
  insert into audit (action, target) values ('auth.password_change', coalesce(auth.jwt()->>'email', ''));
$$;

-- learner results: only when released, never while a malpractice decision stands
create or replace function my_results() returns table (attempt_id uuid, exam_id text, submitted_at timestamptz, score int, result_state text)
language sql stable security definer set search_path = public as $$
  select a.id, a.exam_id, a.submitted_at,
    case when e.results_released and coalesce(d.value, 'cleared') <> 'malpractice' then a.score end,
    case when coalesce(d.value, 'cleared') = 'malpractice' then 'withheld' when e.results_released then 'released' else 'pending' end
  from attempts a join exams e on e.id = a.exam_id
  left join lateral (select value from decisions x where x.attempt_id = a.id order by at desc limit 1) d on true
  where a.learner = auth.uid() and a.status in ('submitted', 'terminated')
$$;

create or replace function staff_scores(p_exam text default null) returns table (attempt_id uuid, score int) language sql stable security definer set search_path = public as $$
  select a.id, a.score from attempts a where is_staff() and proctors_exam(a.exam_id) and (p_exam is null or a.exam_id = p_exam)
$$;

-- ------------------------------------------------------ storage & realtime
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('snapshots', 'snapshots', false, 524288, array['image/jpeg', 'image/png', 'image/webp']),
       ('learner-photos', 'learner-photos', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- snapshots/<attempt_id>/<file>: the learner writes their own, proctors of the exam read them.
-- <attempt_id>/live.jpg is overwritten every 20 s for the proctor's live grid.
create or replace function snapshot_owner_ok(p_name text) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from attempts where id::text = split_part(p_name, '/', 1) and learner = auth.uid() and status in ('not_started', 'in_progress', 'disconnected'))
$$;
create policy "learner uploads own snapshots" on storage.objects for insert to authenticated
  with check (bucket_id = 'snapshots' and snapshot_owner_ok(name));
create policy "learner reads own live tile" on storage.objects for select to authenticated
  using (bucket_id = 'snapshots' and snapshot_owner_ok(name) and name like '%/live.jpg');
create policy "learner replaces own live tile" on storage.objects for update to authenticated
  using (bucket_id = 'snapshots' and snapshot_owner_ok(name) and name like '%/live.jpg')
  with check (bucket_id = 'snapshots' and snapshot_owner_ok(name) and name like '%/live.jpg');
create policy "proctor reads snapshots" on storage.objects for select to authenticated
  using (bucket_id = 'snapshots' and exists (select 1 from attempts a where a.id::text = (storage.foldername(name))[1] and proctors_exam(a.exam_id)));
-- learner-photos/<user_id>.<ext>: admin uploads; staff and the learner can read
create policy "admin manages learner photos" on storage.objects for all to authenticated
  using (bucket_id = 'learner-photos' and is_admin()) with check (bucket_id = 'learner-photos' and is_admin());
create policy "read learner photos" on storage.objects for select to authenticated
  using (bucket_id = 'learner-photos' and (is_staff() or split_part(name, '.', 1) = auth.uid()::text));

alter publication supabase_realtime add table attempts, events, messages, exams, notes, decisions;

-- ------------------------------------------------------ privileges (keep last)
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

