-- =====================================================================
-- Dueliverse operator console — Voting & integrity tab backend.
-- A cross-duel voting overview (tallies + competitor-vs-spectator split +
-- extended flag) and the entered-voter gate state. Read-only; staff-gated.
-- Per-duel drill-down reuses the existing admin_duel_vote_breakdown(uuid).
-- =====================================================================

create or replace function public.admin_voting_integrity(p_limit int default 60)
returns table (id uuid, challenger text, opponent text, status text,
  total int, challenger_votes int, opponent_votes int,
  competitor_votes int, spectator_votes int,
  extended boolean, closes_vote_at timestamptz, resolved_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_staff();
  return query
    select d.id, (cc.first_name || ' ' || cc.last_name), (oc.first_name || ' ' || oc.last_name), d.status,
      (select count(*) from duel_votes v where v.duel_id = d.id)::int,
      (select count(*) from duel_votes v where v.duel_id = d.id and v.choice = 'challenger')::int,
      (select count(*) from duel_votes v where v.duel_id = d.id and v.choice = 'opponent')::int,
      (select count(*) from duel_votes v where v.duel_id = d.id and v.voter_competitor_id is not null)::int,
      (select count(*) from duel_votes v where v.duel_id = d.id and v.voter_competitor_id is null)::int,
      d.extended, d.closes_vote_at, d.resolved_at, d.created_at
    from duels d
    join competitors cc on cc.id = d.challenger_id
    join competitors oc on oc.id = d.opponent_id
    where d.status in ('voting','complete','no_contest')
    order by case d.status when 'voting' then 0 else 1 end, coalesce(d.resolved_at, d.created_at) desc
    limit greatest(1, least(300, coalesce(p_limit, 60)));
end $$;
revoke all on function public.admin_voting_integrity(int) from public, anon;
grant execute on function public.admin_voting_integrity(int) to authenticated;

-- Current entered-voter gate state (duel_vote_gate_enabled in app_settings).
create or replace function public.admin_duel_vote_gate()
returns boolean language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_staff();
  return coalesce((select (av.value #>> '{}')::boolean from app_settings av
                   where av.key = 'duel_vote_gate_enabled'), false);
end $$;
revoke all on function public.admin_duel_vote_gate() from public, anon;
grant execute on function public.admin_duel_vote_gate() to authenticated;
