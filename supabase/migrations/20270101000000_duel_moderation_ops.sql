-- =====================================================================
-- Dueliverse moderation — operational completeness (T&S item #3).
-- Builds on what already ships: report_duel / report_duel_as_voter (auto-hide →
-- under_review), the resolve-duel-report EF + moderation.html console (list /
-- uphold=disqualify+removed+ban offender / dismiss), and moderation_status
-- exclusion across duel_vote_queue / duel_spectator_queue / duel_public_view /
-- get-playback-url. This migration adds the missing operational layers:
--   E. moderation_actions   — append-only audit of every moderation decision.
--   C. duel_appeals         — a duelist's path to contest a removal (+ a
--                             user-facing submit RPC; staff resolve in the EF).
--   D. false-report penalty — report_strikes / report_suspended_until on voters,
--                             a set-based penalize helper, and a suspension gate
--                             in BOTH report RPCs so suspended accounts can't file.
--   F. duel_reveal          — exclude 'removed' duels from the reveal (non-staff).
-- (A operator queue + B SLA surfacing land in the EF + console, which read these.)
-- Tournament project oxzuavpyoetchwebdejp only. No Membership touch.
-- =====================================================================

-- ---- E · moderation audit log ---------------------------------------
create table if not exists public.moderation_actions (
  id                 uuid primary key default gen_random_uuid(),
  duel_id            uuid references public.duels(id) on delete set null,
  report_id          uuid references public.duel_reports(id) on delete set null,
  appeal_id          uuid,                         -- FK added after duel_appeals exists
  actor_auth_user_id uuid,                         -- staff who acted (null = system/cron)
  action             text not null,                -- remove | restore | dismiss | penalize_reporters | appeal_accept | appeal_reject | appeal_submit
  detail             jsonb,
  created_at         timestamptz not null default now()
);
create index if not exists moderation_actions_duel_idx on public.moderation_actions(duel_id, created_at desc);
create index if not exists moderation_actions_created_idx on public.moderation_actions(created_at desc);
alter table public.moderation_actions enable row level security;
-- Readable by staff only (no end-user access); writes go through SECURITY DEFINER / service role.
drop policy if exists moderation_actions_staff_read on public.moderation_actions;
create policy moderation_actions_staff_read on public.moderation_actions
  for select to authenticated using (nmao.is_staff());

-- ---- C · appeals ----------------------------------------------------
create table if not exists public.duel_appeals (
  id              uuid primary key default gen_random_uuid(),
  duel_id         uuid not null references public.duels(id) on delete cascade,
  competitor_id   uuid not null references public.competitors(id) on delete cascade,  -- the appellant
  note            text,                                   -- duelist's reason (preset+free, adult/guardian submits)
  status          text not null default 'pending' check (status in ('pending','accepted','rejected')),
  resolved_by     uuid,
  resolved_at     timestamptz,
  resolution_note text,
  created_at      timestamptz not null default now()
);
create index if not exists duel_appeals_status_idx on public.duel_appeals(status) where status = 'pending';
create index if not exists duel_appeals_duel_idx on public.duel_appeals(duel_id);
-- one OPEN appeal per duel per appellant
create unique index if not exists duel_appeals_open_uidx
  on public.duel_appeals(duel_id, competitor_id) where status = 'pending';
alter table public.duel_appeals enable row level security;
grant select on public.duel_appeals to authenticated;
-- appellant (or their guardian) + staff can read; writes via RPC / service role.
drop policy if exists duel_appeals_read on public.duel_appeals;
create policy duel_appeals_read on public.duel_appeals
  for select to authenticated
  using (nmao.is_staff() or competitor_id in (select nmao.competitor_ids()));

alter table public.moderation_actions
  drop constraint if exists moderation_actions_appeal_fk;
alter table public.moderation_actions
  add constraint moderation_actions_appeal_fk
  foreign key (appeal_id) references public.duel_appeals(id) on delete set null;

-- ---- D · false-report penalty columns -------------------------------
alter table public.voters add column if not exists report_strikes int not null default 0;
alter table public.voters add column if not exists report_suspended_until timestamptz;

-- Set-based penalty: +1 strike to every DISTINCT voter with a PENDING report on
-- the duel, escalating a reporting suspension by the strike ladder (3→7d, 5→30d,
-- 8+→~10y). Service-role only (called by the resolve-duel-report EF on a
-- restore-as-false-reports decision). Returns the number penalized.
create or replace function public.admin_penalize_duel_reporters(p_duel_id uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with r as (
    select distinct reporter_voter_id as vid
    from duel_reports
    where duel_id = p_duel_id and status = 'pending' and reporter_voter_id is not null
  ), upd as (
    update voters v set
      report_strikes = v.report_strikes + 1,
      report_suspended_until = case
        when v.report_strikes + 1 >= 8 then now() + interval '3650 days'
        when v.report_strikes + 1 >= 5 then now() + interval '30 days'
        when v.report_strikes + 1 >= 3 then now() + interval '7 days'
        else v.report_suspended_until end
    from r where v.id = r.vid
    returning v.id
  )
  select count(*) into n from upd;
  return coalesce(n, 0);
end $$;
revoke all on function public.admin_penalize_duel_reporters(uuid) from public, anon, authenticated;
grant execute on function public.admin_penalize_duel_reporters(uuid) to service_role;

-- helper: is the current user's voter under a reporting suspension?
create or replace function nmao.report_suspended() returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from voters v
    where v.auth_user_id = auth.uid() and v.report_suspended_until is not null
      and v.report_suspended_until > now()
  );
$$;

-- ---- D · gate the report RPCs on suspension (re-create latest bodies) -
create or replace function public.report_duel_as_voter(p_duel_id uuid, p_target text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_reason text := coalesce(nullif(btrim(p_reason), ''), 'unspecified'); v_voter uuid;
begin
  if auth.uid() is null then raise exception 'sign in to report' using errcode = '42501'; end if;
  if v_reason not in ('wrong_password','inappropriate','not_martial_arts','harassment','other') then
    raise exception 'invalid reason' using errcode = '22023';
  end if;
  if not exists (select 1 from duels where id = p_duel_id) then
    raise exception 'duel not found' using errcode = '23503';
  end if;
  if (select email_confirmed_at from auth.users where id = auth.uid()) is null then
    raise exception 'Confirm your email to report.' using errcode = 'P0001';
  end if;
  if nmao.report_suspended() then
    raise exception 'Reporting is temporarily disabled on your account due to repeated dismissed reports.' using errcode = 'P0001';
  end if;

  v_voter := nmao.resolve_voter();

  if exists (select 1 from duel_reports
              where duel_id = p_duel_id and reporter_voter_id = v_voter and reason = v_reason) then
    return;  -- dedupe: one report per reporter per duel per reason
  end if;

  insert into duel_reports (duel_id, reporter_voter_id, target, reason)
  values (p_duel_id, v_voter,
          case when p_target in ('challenger','opponent','other') then p_target else 'other' end,
          v_reason);
  perform nmao.maybe_hide_reported_duel(p_duel_id, v_reason);
end $$;
revoke all on function public.report_duel_as_voter(uuid, text, text) from public, anon;
grant execute on function public.report_duel_as_voter(uuid, text, text) to authenticated;

create or replace function public.report_duel(p_duel_id uuid, p_reporter uuid, p_target text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_reason text := coalesce(nullif(btrim(p_reason), ''), 'unspecified');
begin
  if p_reporter not in (select nmao.competitor_ids()) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from duels where id = p_duel_id) then
    raise exception 'duel not found' using errcode = '23503';
  end if;
  if nmao.report_suspended() then
    raise exception 'Reporting is temporarily disabled on your account due to repeated dismissed reports.' using errcode = 'P0001';
  end if;
  if exists (select 1 from duel_reports
              where duel_id = p_duel_id and reporter_competitor_id = p_reporter and reason = v_reason) then
    return;  -- dedupe
  end if;
  insert into duel_reports (duel_id, reporter_competitor_id, target, reason)
  values (p_duel_id, p_reporter,
          case when p_target in ('challenger','opponent','other') then p_target else 'other' end,
          v_reason);
  perform nmao.maybe_hide_reported_duel(p_duel_id, v_reason);
end $$;
revoke all on function public.report_duel(uuid, uuid, text, text) from public, anon;
grant execute on function public.report_duel(uuid, uuid, text, text) to authenticated;

-- ---- C · duelist-facing appeal submission ---------------------------
-- A participant (or their guardian) whose duel is hidden/removed can appeal.
create or replace function public.submit_duel_appeal(p_duel_id uuid, p_note text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare d duels; v_cid uuid; v_appeal uuid;
begin
  if auth.uid() is null then raise exception 'sign in' using errcode = '42501'; end if;
  select * into d from duels where id = p_duel_id;
  if not found then raise exception 'duel not found' using errcode = '23503'; end if;

  -- the appellant must be a participant (or guardian of one)
  select cid into v_cid from (
    select c as cid from (values (d.challenger_id), (d.opponent_id)) v(c)
    where c in (select nmao.competitor_ids())
  ) q limit 1;
  if v_cid is null then
    raise exception 'Only a participant can appeal this duel.' using errcode = '42501';
  end if;
  if d.moderation_status not in ('removed','under_review') then
    raise exception 'This duel is not under moderation.' using errcode = 'P0001';
  end if;

  insert into duel_appeals (duel_id, competitor_id, note)
  values (p_duel_id, v_cid, nullif(btrim(coalesce(p_note, '')), ''))
  on conflict (duel_id, competitor_id) where (status = 'pending')
    do update set note = excluded.note, created_at = now()
  returning id into v_appeal;

  insert into moderation_actions (duel_id, appeal_id, actor_auth_user_id, action, detail)
  values (p_duel_id, v_appeal, auth.uid(), 'appeal_submit', jsonb_build_object('competitor_id', v_cid));
  return v_appeal;
end $$;
revoke all on function public.submit_duel_appeal(uuid, text) from public, anon;
grant execute on function public.submit_duel_appeal(uuid, text) to authenticated;

-- ---- F · exclude removed duels from the reveal (non-staff) -----------
create or replace function public.duel_reveal(p_duel_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public'
as $function$
declare d duels; v_face jsonb; ch_v int; op_v int; ch_b int; op_b int;
begin
  select * into d from duels where id = p_duel_id;
  if not found then raise exception 'duel not found' using errcode = '23503'; end if;
  if d.moderation_status = 'removed' and not nmao.is_staff() then
    raise exception 'this duel has been removed' using errcode = 'P0001';
  end if;
  if d.status not in ('complete','no_contest') and not nmao.is_staff() then
    raise exception 'the tally is hidden until this duel closes' using errcode = 'P0001';
  end if;
  select count(*) filter (where choice = 'challenger'),
         count(*) filter (where choice = 'opponent'),
         count(distinct voter_competitor_id) filter (where choice = 'challenger'),
         count(distinct voter_competitor_id) filter (where choice = 'opponent')
    into ch_v, op_v, ch_b, op_b
    from duel_votes where duel_id = p_duel_id;
  v_face := public.duel_faceoff(p_duel_id);
  return v_face || jsonb_build_object(
    'result', d.result, 'winner_id', d.winner_id, 'resolved_at', d.resolved_at,
    'challenger_votes', ch_v, 'opponent_votes', op_v, 'total_votes', coalesce(ch_v,0) + coalesce(op_v,0),
    'challenger_backers', ch_b, 'opponent_backers', op_b,
    'challenger_rating_before', d.challenger_rating_before, 'challenger_rating_after', d.challenger_rating_after,
    'opponent_rating_before', d.opponent_rating_before, 'opponent_rating_after', d.opponent_rating_after
  );
end;
$function$;
grant execute on function public.duel_reveal(uuid) to authenticated;
