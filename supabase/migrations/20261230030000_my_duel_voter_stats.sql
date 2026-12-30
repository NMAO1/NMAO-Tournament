-- =====================================================================
-- my_duel_voter_stats() — self-serve voter stats for the Dueliverse Profile.
-- =====================================================================
-- The competitor-keyed voter_stats table (dueling_core) holds a row only for
-- voters who are ALSO competitors; pure spectators get none (see the voter-
-- voting cutover, 20261228160000). The Dueliverse Profile is voter-first, so
-- this reads straight from duel_votes by voter_id and works for everyone:
--   • votes_cast — every vote this voter has cast (both paths)
--   • day_streak — consecutive calendar days (UTC) ending today or yesterday
--   • correct / qualified / accuracy — "Called it": on settled duels with a
--     crowned winner, how often the voter's pick matched the winner
-- Read-only and defensive: unlike nmao.resolve_voter() it does NOT create a
-- voter row, and a voter who has never voted gets a clean zero bundle.
-- authenticated-only (no anon); anon → 42501.
-- =====================================================================
create or replace function public.my_duel_voter_stats()
returns jsonb
language plpgsql stable security definer set search_path to 'public'
as $$
declare
  uid        uuid := auth.uid();
  vid        uuid;
  cid        uuid;
  v_votes    int := 0;
  v_correct  int := 0;
  v_qualified int := 0;
  v_streak   int := 0;
  v_last     date;
begin
  if uid is null then raise exception 'sign in' using errcode = '42501'; end if;

  select id, competitor_id into vid, cid from voters where auth_user_id = uid;

  -- No voter row yet → they have never voted; return a clean zero bundle.
  if vid is null then
    return jsonb_build_object(
      'votes_cast', 0, 'day_streak', 0, 'correct', 0,
      'qualified', 0, 'accuracy', null, 'is_competitor', cid is not null);
  end if;

  select count(*) into v_votes from duel_votes where voter_id = vid;

  -- "Called it": settled duels with a crowned winner that this voter voted on,
  -- and how many of those picks matched the winner (draws/no_contest excluded
  -- since winner_id is null there).
  select
    count(*) filter (
      where d.winner_id = case when dv.choice = 'challenger' then d.challenger_id else d.opponent_id end),
    count(*)
  into v_correct, v_qualified
  from duel_votes dv
  join duels d on d.id = dv.duel_id
  where dv.voter_id = vid
    and d.status = 'complete'
    and d.winner_id is not null;

  -- Daily streak: length of the contiguous run of voting days ending at the
  -- most recent vote date (gap-and-islands over distinct UTC dates).
  with days as (
    select distinct (dv.created_at at time zone 'UTC')::date as d
    from duel_votes dv where dv.voter_id = vid
  ),
  ranked as (
    select d, row_number() over (order by d desc) as rn from days
  )
  select count(*) into v_streak
  from ranked
  where d = (select max(d) from days) - (rn - 1)::int;

  -- A streak only counts as "current" if the last vote was today or yesterday.
  select max((dv.created_at at time zone 'UTC')::date) into v_last
  from duel_votes dv where dv.voter_id = vid;
  if v_last is null or v_last < current_date - 1 then v_streak := 0; end if;

  return jsonb_build_object(
    'votes_cast', v_votes,
    'day_streak', coalesce(v_streak, 0),
    'correct', v_correct,
    'qualified', v_qualified,
    'accuracy', case when v_qualified > 0 then round(v_correct::numeric / v_qualified * 100) else null end,
    'is_competitor', cid is not null
  );
end $$;

revoke all on function public.my_duel_voter_stats() from public, anon;
grant execute on function public.my_duel_voter_stats() to authenticated;
