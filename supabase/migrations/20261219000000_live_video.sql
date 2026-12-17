-- Techademy migration 4: live video. The proctor watches each learner's camera and screen live.
-- The video goes straight from the learner's browser to the proctor's browser (WebRTC); the database only
-- carries the short connection messages. Run after the first three migrations. Safe to run again.

-- connection messages between one learner and one viewer (proctor or admin)
create table if not exists live_signals (
  id bigint generated always as identity primary key,
  attempt_id uuid not null references attempts on delete cascade,
  session text not null check (length(session) between 8 and 64),
  viewer uuid not null,
  kind text not null check (kind in ('request', 'offer', 'answer', 'close')),
  body text check (length(body) <= 60000),
  created_at timestamptz not null default now()
);
create index if not exists live_signals_attempt on live_signals (attempt_id, id);

alter table live_signals enable row level security;
-- the learner sees the messages for their own attempt; a viewer sees the messages of their own sessions
drop policy if exists live_signals_read on live_signals;
create policy live_signals_read on live_signals for select to authenticated
  using (owns_attempt(attempt_id) or (viewer = auth.uid() and exists (select 1 from attempts t where t.id = attempt_id and proctors_exam(t.exam_id))));
-- written only through live_signal()
revoke insert, update, delete on live_signals from anon, authenticated;
grant select on live_signals to authenticated;

create or replace function live_signal(p_attempt uuid, p_session text, p_kind text, p_body text default null)
returns void language plpgsql security definer set search_path = public as $$
declare a attempts; v uuid;
begin
  select * into a from attempts where id = p_attempt;
  if a.id is null then raise exception 'forbidden'; end if;
  if p_kind in ('request', 'answer') or (p_kind = 'close' and a.learner <> auth.uid()) then
    -- a proctor of this exam, or an admin, asks to watch, or answers the learner's offer
    if not proctors_exam(a.exam_id) then raise exception 'forbidden'; end if;
    v := auth.uid();
  elsif p_kind in ('offer', 'close') then
    -- the learner sends their video offer to the viewer who asked for it
    if a.learner <> auth.uid() then raise exception 'forbidden'; end if;
    select viewer into v from live_signals where attempt_id = p_attempt and session = p_session and kind = 'request' order by id desc limit 1;
    if v is null then raise exception 'no such session'; end if;
  else
    raise exception 'bad kind';
  end if;
  insert into live_signals (attempt_id, session, viewer, kind, body) values (p_attempt, p_session, v, p_kind, p_body);
  -- keep the table small: connection messages are only needed for a few seconds
  delete from live_signals where created_at < now() - interval '10 minutes';
end $$;
revoke execute on function live_signal(uuid, text, text, text) from public, anon;
grant execute on function live_signal(uuid, text, text, text) to authenticated;

-- a new proctoring event: the learner stopped sharing their screen
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.events'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%tab_switch%';
  if c is not null then execute format('alter table events drop constraint %I', c); end if;
end $$;
alter table events add constraint events_type_check check (type in ('multiple_faces','no_face','looking_away','tab_switch','fullscreen_exit',
  'mic_off','camera_off','voice','inactivity','network_lost','copy_paste','identity_mismatch','screen_share_off'));

-- connection messages arrive within a second
do $$ begin
  alter publication supabase_realtime add table live_signals;
exception when duplicate_object or undefined_object then null; end $$;

select 'Techademy part 4 (live video) installed' as result;
