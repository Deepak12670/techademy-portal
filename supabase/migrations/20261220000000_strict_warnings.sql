-- Techademy migration 5: strict warnings. Every rule break (multiple faces, no face, looking away, tab switch,
-- leaving full screen, talking, copy/paste, camera, microphone or screen share off) is a warning to the learner,
-- counted together. At the exam's warning limit (rules.tabSwitchLimit, 5 by default) the exam closes.
-- The same kind of break counts at most once every 10 seconds (each tab switch counts). Run after the first four migrations. Safe to run again.

alter table events add column if not exists warning boolean not null default false;
grant select (warning) on events to authenticated;

create or replace function is_warning_type(p_type text) returns boolean language sql immutable as $$
  select p_type in ('multiple_faces', 'no_face', 'looking_away', 'tab_switch', 'fullscreen_exit', 'voice', 'copy_paste', 'camera_off', 'mic_off', 'screen_share_off')
$$;

-- events recorded before this migration count as they would have
update events set warning = true where not warning and not simulated and is_warning_type(type);

create or replace function log_event(p_attempt uuid, p_type text, p_duration int, p_severity text, p_snapshot text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare a attempts; e exams; n int := 0; lim int; closed boolean := false; warn boolean := false;
begin
  select * into a from attempts where id = p_attempt for update;
  if a.id is null or a.learner <> auth.uid() then raise exception 'forbidden'; end if;
  if p_snapshot is not null and split_part(p_snapshot, '/', 1) <> p_attempt::text then raise exception 'bad snapshot path'; end if;
  -- a warning when the exam is running and the same kind was not warned in the last 10 seconds
  warn := is_warning_type(p_type) and a.status in ('in_progress', 'disconnected') and a.paused_at is null
    and (p_type = 'tab_switch' or not exists (select 1 from events where attempt_id = p_attempt and type = p_type and warning and at > now() - interval '10 seconds'));
  insert into events (attempt_id, type, duration_sec, severity, snapshot_path, simulated, warning)
    values (p_attempt, p_type, greatest(0, coalesce(p_duration, 0)), p_severity, p_snapshot, false, warn);
  update attempts set last_seen_at = now(), last_activity_at = now(),
    face = case p_type when 'multiple_faces' then 'multiple' when 'no_face' then 'none' when 'looking_away' then 'away' else face end,
    camera = case when p_type = 'camera_off' then 'off' else camera end,
    mic = case when p_type = 'mic_off' then 'off' else mic end
  where id = p_attempt;
  select * into e from exams where id = a.exam_id;
  lim := coalesce((e.rules->>'tabSwitchLimit')::int, 0);
  -- tab_offset: warnings forgiven when a proctor let the learner resume with a fresh count
  select count(*) - a.tab_offset into n from events where attempt_id = p_attempt and warning;
  if warn and lim > 0 and n >= lim then
    perform close_attempt(p_attempt, 'auto_rules', n || ' warnings (limit ' || lim || ')');
    closed := true;
  end if;
  return jsonb_build_object('warning', warn, 'warnings', n, 'tab_switches', n, 'limit', lim, 'auto_submitted', closed);
end $$;

create or replace function allow_resume(p_attempt uuid, p_extra_min int default 0, p_reset_tabs boolean default false, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare a attempts; e exams; left_sec numeric; warns int; extra int := coalesce(p_extra_min, 0);
begin
  select * into a from attempts where id = p_attempt for update;
  if a.id is null or not proctors_exam(a.exam_id) then raise exception 'forbidden'; end if;
  if a.status not in ('submitted', 'terminated') then raise exception 'The exam is still running, so there is nothing to resume.'; end if;
  select * into e from exams where id = a.exam_id;
  if e.status <> 'live' then raise exception 'The exam is not open. Set it to live before letting the learner continue.'; end if;
  if extra not between 0 and 180 then raise exception 'Extra time must be 0-180 minutes.'; end if;
  left_sec := e.duration_min * 60 + a.extra_sec - (extract(epoch from a.submitted_at - a.started_at) - a.paused_ms / 1000.0);
  if left_sec + extra * 60 < 60 then raise exception 'No time was left when the exam stopped. Add extra time to let the learner continue.'; end if;
  select count(*) into warns from events where attempt_id = p_attempt and warning;
  update attempts set status = 'in_progress', resume_pending = true, paused_at = coalesce(submitted_at, now()), submitted_at = null,
    submit_reason = null, score = null, grading_pending = false, termination_reason = null, extra_sec = extra_sec + extra * 60,
    tab_offset = case when p_reset_tabs then warns else tab_offset end, resume_count = resume_count + 1,
    resume_requested_at = null, resume_note = null, last_activity = 'Resume allowed by proctor', last_activity_at = now()
  where id = p_attempt;
  insert into messages (exam_id, attempt_id, sender, from_role, from_name, kind, text, read_by_learner, read_by_proctor)
    values (a.exam_id, p_attempt, auth.uid(), 'proctor', my_name(), 'message',
            'You can continue your exam from where you stopped. Press "Resume exam" when you are ready; your timer starts again then.'
            || case when extra > 0 then ' ' || extra || ' extra minutes were added.' else '' end
            || case when p_reset_tabs then ' Your warning count was reset.' else '' end, false, true);
  perform log_audit('attempt.resume_allowed', p_attempt::text,
    concat_ws('; ', case when extra > 0 then '+' || extra || ' min' end, case when p_reset_tabs then 'warning count reset' end, nullif(btrim(coalesce(p_note, '')), '')));
end $$;

grant execute on function is_warning_type(text) to authenticated, service_role;

select 'Techademy part 5 (strict warnings) installed' as result;
