-- =====================================================================
-- Close the voter loop: "your verdicts" + live-urgency countdown source.
-- =====================================================================
-- Voters watch, unlock, and vote — but nothing told them whether their pick
-- won. This adds the payoff half of the loop:
--   1. my_duel_settled_votes() — every duel this voter voted on that has since
--      settled, newest first, with the voter's pick, the crowned winner, and
--      whether they "called it". Voter-keyed (works for pure spectators).
--   2. duel_spectator_queue() gains closes_vote_at so the Arena can show a live
--      "voting closes in …" countdown (broadcast urgency). Additive trailing
--      column; existing callers ignore it.
-- Both read-only, SECURITY DEFINER, authenticated-only (anon → 42501).
-- Correctness mirrors my_duel_voter_stats (20261230030000): a pick is "correct"
-- when winner_id matches the competitor the voter chose; no_contest/draw have a
-- null winner and count as neither.
-- =====================================================================

-- ---- 1 · the voter's settled verdicts --------------------------------
create or replace function public.my_duel_settled_votes(p_limit integer default 30)
returns table(
  duel_id uuid, duel_type text,
  my_choice text,
  winner_side text,          -- 'challenger' | 'opponent' | null (no_contest/draw)
  called_it boolean,         -- matched the winner; null when there is no winner
  settled_at timestamptz,
  vote_count bigint,
  challenger_id uuid, challenger_name text, challenger_school text,
  opponent_id   uuid, opponent_name   text, opponent_school   text
)
language sql stable security definer set search_path to 'public'
as $$
  with me as (
    select v.id as voter_id from voters v where v.auth_user_id = auth.uid()
  )
  select
    d.id, d.type,
    dv.choice,
    case when d.winner_id = d.challenger_id then 'challenger'
         when d.winner_id = d.opponent_id  then 'opponent'
         else null end,
    case when d.winner_id is null then null
         else d.winner_id = (case when dv.choice = 'challenger' then d.challenger_id else d.opponent_id end)
         end,
    coalesce(d.closes_vote_at, d.created_at),
    (select count(*) from duel_votes x where x.duel_id = d.id),
    ch.id, nmao.display_name(ch.first_name, ch.last_name), coalesce(chs.name, ''),
    op.id, nmao.display_name(op.first_name, op.last_name), coalesce(ops.name, '')
  from me
  join duel_votes dv on dv.voter_id = me.voter_id
  join duels d       on d.id = dv.duel_id
  join competitors ch on ch.id = d.challenger_id
  join competitors op on op.id = d.opponent_id
  left join schools chs on chs.id = ch.school_id
  left join schools ops on ops.id = op.school_id
  where d.status in ('complete', 'no_contest')
  order by coalesce(d.closes_vote_at, d.created_at) desc
  limit greatest(1, least(coalesce(p_limit, 30), 100));
$$;

revoke all on function public.my_duel_settled_votes(integer) from public, anon;
grant execute on function public.my_duel_settled_votes(integer) to authenticated;

-- ---- 2 · add closes_vote_at to the spectator queue (drop+recreate) ---
-- Changing the TABLE signature needs a drop first.
drop function if exists public.duel_spectator_queue(integer, text);

create or replace function public.duel_spectator_queue(p_limit integer default 20, p_search text default null)
returns table(
  duel_id uuid, duel_type text, vote_count bigint,
  challenger_id uuid, challenger_name text, challenger_school text, challenger_video text,
  opponent_id   uuid, opponent_name   text, opponent_school   text, opponent_video   text,
  closes_vote_at timestamptz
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
    op.id, nmao.display_name(op.first_name, op.last_name), coalesce(ops.name, ''), null::text,
    d.closes_vote_at
  from duels d
  join competitors ch on ch.id = d.challenger_id
  join competitors op on op.id = d.opponent_id
  left join schools chs on chs.id = ch.school_id
  left join schools ops on ops.id = op.school_id
  where d.status = 'voting' and d.moderation_status = 'ok'
    and (p_search is null or ch.first_name ilike '%'||p_search||'%' or op.first_name ilike '%'||p_search||'%'
         or chs.name ilike '%'||p_search||'%' or ops.name ilike '%'||p_search||'%')
    and not exists (select 1 from me where me.competitor_id in (d.challenger_id, d.opponent_id))
    and not exists (select 1 from me join duel_votes dv on dv.voter_id = me.voter_id and dv.duel_id = d.id)
  order by d.created_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;

revoke all on function public.duel_spectator_queue(integer, text) from public;
grant execute on function public.duel_spectator_queue(integer, text) to authenticated;
