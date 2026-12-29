-- =====================================================================
-- Make voting REAL — first-class voter identity (spectators can vote).
-- =====================================================================
-- The §A cutover, reworked to be strictly BACKWARD-COMPATIBLE and LOW-RISK:
--   • public.cast_duel_vote(competitor...) is NOT touched → Compete unaffected.
--   • voter_stats is NOT touched (no PK restructure) → Compete's stats path and
--     voter_leaderboard are byte-for-byte unchanged. Spectators simply don't get
--     a voter_stats row in v1 (spectator ranking is a later enhancement).
--   • Everything here is additive: backfill, a nullable column, a partial index,
--     and NEW functions. One-vote-per-duel is preserved across BOTH vote paths.
--
-- Product rules (Brad, 2026-12-28): spectator votes are tallied SEPARATELY from
-- competitor votes but COUNT EQUALLY toward the result; a spectator's vote counts
-- only once their email is CONFIRMED. The spectator/competitor split is inherent
-- in voter_competitor_id (null = spectator), so no weighting and no extra column.
--
-- ⚠️ COPPA: this does NOT expose any video. duel_spectator_queue returns
-- challenger_video/opponent_video = NULL (same as duel_public_view). Showing real
-- clips to spectators is gated on the consent flow + a storage policy (separate
-- work) — until then the app shows a placeholder. Vote RECORDING is real now.
-- =====================================================================

-- ---- 1 · backfill voters + duel_votes.voter_id (additive) ------------
insert into public.voters (auth_user_id, competitor_id)
select c.auth_user_id, c.id
from public.competitors c
where c.auth_user_id is not null
on conflict (auth_user_id) do nothing;

update public.voters v
set competitor_id = c.id
from public.competitors c
where c.auth_user_id = v.auth_user_id and v.competitor_id is null;

update public.duel_votes dv
set voter_id = v.id
from public.voters v
where v.competitor_id = dv.voter_competitor_id and dv.voter_id is null;

-- ---- 2 · let spectators (no competitor) exist in duel_votes ----------
alter table public.duel_votes alter column voter_competitor_id drop not null;

-- one vote per duel per voter — guards spectator + cross-path double votes.
-- (The original unique(duel_id, voter_competitor_id) stays and still guards the
--  Compete/competitor path, so both paths are covered.)
create unique index if not exists duel_votes_duel_voter_uidx
  on public.duel_votes(duel_id, voter_id) where voter_id is not null;

-- ---- 3 · resolve the caller's voter, create-on-first-vote -----------
create or replace function nmao.resolve_voter()
returns uuid
language plpgsql security definer set search_path to 'public'
as $$
declare uid uuid := auth.uid(); vid uuid; cid uuid;
begin
  if uid is null then raise exception 'sign in to vote' using errcode = '42501'; end if;
  select id into vid from voters where auth_user_id = uid;
  if vid is not null then return vid; end if;
  select id into cid from competitors where auth_user_id = uid limit 1;
  insert into voters (auth_user_id, competitor_id) values (uid, cid)
    on conflict (auth_user_id) do update set auth_user_id = excluded.auth_user_id
  returning id into vid;
  return vid;
end $$;

-- ---- 4 · the voter-based vote path (spectators welcome) --------------
create or replace function public.cast_duel_vote_as_voter(p_duel_id uuid, p_choice text, p_watched_seconds integer)
returns void
language plpgsql security definer set search_path to 'public'
as $$
declare d duels; v_id uuid; v_cid uuid; v_min int;
begin
  if p_choice not in ('challenger','opponent') then
    raise exception 'invalid choice' using errcode = '22023';
  end if;
  v_min := nmao.duel_cfg_int('duel_watch_to_vote_seconds', 15);   -- honors the MC setting
  if coalesce(p_watched_seconds, 0) < v_min then
    raise exception 'watch at least % seconds before voting', v_min using errcode = 'P0001';
  end if;

  v_id := nmao.resolve_voter();
  select competitor_id into v_cid from voters where id = v_id;

  -- SPECTATOR (no competitor): vote counts only once email is confirmed.
  if v_cid is null then
    if (select email_confirmed_at from auth.users where id = auth.uid()) is null then
      raise exception 'Confirm your email to vote.' using errcode = 'P0001';
    end if;
  end if;

  select * into d from duels where id = p_duel_id;
  if not found then raise exception 'duel not found' using errcode = '23503'; end if;
  if d.status <> 'voting' or d.moderation_status <> 'ok' then
    raise exception 'this duel is not open for voting' using errcode = 'P0001';
  end if;

  -- a competitor can't vote on a duel they're in (spectators unaffected)
  if v_cid is not null and v_cid in (d.challenger_id, d.opponent_id) then
    raise exception 'you cannot vote on your own duel' using errcode = 'P0001';
  end if;

  -- the entered-voter gate is a COMPETITOR integrity feature; spectators bypass it
  -- (free voter-first product). Default-off anyway; see competitor_can_vote().
  if v_cid is not null and not nmao.competitor_can_vote(v_cid) then
    raise exception 'Enter a tournament to unlock duel voting.' using errcode = 'P0001';
  end if;

  begin
    insert into duel_votes (duel_id, voter_competitor_id, voter_id, choice, watched)
    values (p_duel_id, v_cid, v_id, p_choice, true);     -- voter_competitor_id null = spectator (separate tally, equal count)
  exception when unique_violation then
    raise exception 'you have already voted on this duel' using errcode = 'P0001';
  end;

  -- competitor voters keep their voter_stats (unchanged table); spectators defer.
  if v_cid is not null then
    insert into voter_stats (competitor_id, votes_cast, streak, last_vote_date)
    values (v_cid, 1, 1, current_date)
    on conflict (competitor_id) do update set
      votes_cast = voter_stats.votes_cast + 1,
      streak = case
        when voter_stats.last_vote_date = current_date     then voter_stats.streak
        when voter_stats.last_vote_date = current_date - 1 then voter_stats.streak + 1
        else 1 end,
      last_vote_date = current_date;
  end if;
end $$;

revoke all on function public.cast_duel_vote_as_voter(uuid, text, integer) from public;
grant execute on function public.cast_duel_vote_as_voter(uuid, text, integer) to authenticated;

-- ---- 5 · spectator vote feed (no competitor needed) -----------------
-- Open-for-voting duels for a signed-in voter. Masked names; videos NULL (COPPA
-- — see header). Excludes duels the caller already voted on, and (if the caller
-- is a competitor) their own duels. Does NOT create a voter row (read-only).
create or replace function public.duel_spectator_queue(p_limit integer default 20, p_search text default null)
returns table(
  duel_id uuid, duel_type text, vote_count bigint,
  challenger_id uuid, challenger_name text, challenger_school text, challenger_video text,
  opponent_id   uuid, opponent_name   text, opponent_school   text, opponent_video   text
)
language sql stable security definer set search_path to 'public'
as $$
  with me as (
    select v.id as voter_id, v.competitor_id
    from voters v where v.auth_user_id = auth.uid()
  )
  select
    d.id, d.type,
    (select count(*) from duel_votes dv where dv.duel_id = d.id),
    ch.id, nmao.display_name(ch.first_name, ch.last_name), coalesce(chs.name, ''), null::text,
    op.id, nmao.display_name(op.first_name, op.last_name), coalesce(ops.name, ''), null::text
  from duels d
  join competitors ch on ch.id = d.challenger_id
  join competitors op on op.id = d.opponent_id
  left join schools chs on chs.id = ch.school_id
  left join schools ops on ops.id = op.school_id
  where d.status = 'voting' and d.moderation_status = 'ok'
    and (p_search is null or ch.first_name ilike '%'||p_search||'%' or op.first_name ilike '%'||p_search||'%'
         or chs.name ilike '%'||p_search||'%' or ops.name ilike '%'||p_search||'%')
    -- not the caller's own duel (when they're a competitor)
    and not exists (select 1 from me where me.competitor_id in (d.challenger_id, d.opponent_id))
    -- not already voted by this voter
    and not exists (select 1 from me join duel_votes dv on dv.voter_id = me.voter_id and dv.duel_id = d.id)
  order by d.created_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;

revoke all on function public.duel_spectator_queue(integer, text) from public;
grant execute on function public.duel_spectator_queue(integer, text) to authenticated;

-- ---- 6 · operator integrity view: spectator vs competitor split -----
create or replace function public.admin_duel_vote_breakdown(p_duel_id uuid)
returns jsonb
language plpgsql security definer set search_path to 'public'
as $$
begin
  perform public._require_staff();
  return (
    select jsonb_build_object(
      'challenger', jsonb_build_object(
        'spectator', count(*) filter (where choice = 'challenger' and voter_competitor_id is null),
        'competitor', count(*) filter (where choice = 'challenger' and voter_competitor_id is not null)),
      'opponent', jsonb_build_object(
        'spectator', count(*) filter (where choice = 'opponent' and voter_competitor_id is null),
        'competitor', count(*) filter (where choice = 'opponent' and voter_competitor_id is not null)),
      'total', count(*)
    )
    from duel_votes where duel_id = p_duel_id
  );
end $$;

grant execute on function public.admin_duel_vote_breakdown(uuid) to authenticated;
