-- =====================================================================
-- Dueliverse operator console — Live duels tab backend.
-- Read RPCs to list duels + the matchmaking queue, and staff-gated wrappers
-- over the existing lifecycle engine (nmao.close_duel_voting / forfeit_duel /
-- settle_duel / sweep_duels) so an operator can act from Mission Control.
-- All staff-gated via public._require_staff(); never anon. Tournament project.
-- =====================================================================

-- ---- reads -----------------------------------------------------------
create or replace function public.admin_list_duels(p_status text default null, p_limit int default 120)
returns table (
  id uuid, type text, status text, moderation_status text,
  challenger text, opponent text,
  votes int, challenger_votes int, opponent_votes int,
  challenger_uploaded boolean, opponent_uploaded boolean,
  opens_vote_at timestamptz, closes_vote_at timestamptz,
  response_deadline timestamptz, upload_deadline timestamptz,
  winner text, result text, resolved_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_staff();
  return query
    select d.id, d.type, d.status, d.moderation_status,
      (cc.first_name || ' ' || cc.last_name), (oc.first_name || ' ' || oc.last_name),
      (select count(*) from duel_votes v where v.duel_id = d.id)::int,
      (select count(*) from duel_votes v where v.duel_id = d.id and v.choice = 'challenger')::int,
      (select count(*) from duel_votes v where v.duel_id = d.id and v.choice = 'opponent')::int,
      (d.challenger_video is not null), (d.opponent_video is not null),
      d.opens_vote_at, d.closes_vote_at, d.response_deadline, d.upload_deadline,
      (wc.first_name || ' ' || wc.last_name), d.result, d.resolved_at, d.created_at
    from duels d
    join competitors cc on cc.id = d.challenger_id
    join competitors oc on oc.id = d.opponent_id
    left join competitors wc on wc.id = d.winner_id
    where (p_status is null or d.status = p_status)
    order by
      case d.status when 'voting' then 0 when 'live' then 1 when 'accepted' then 2
                    when 'pending' then 3 else 9 end,
      d.created_at desc
    limit greatest(1, least(500, coalesce(p_limit, 120)));
end $$;
revoke all on function public.admin_list_duels(text, int) from public, anon;
grant execute on function public.admin_list_duels(text, int) to authenticated;

create or replace function public.admin_duel_queue()
returns table (competitor text, event text, declared_rank text, age_bracket text,
               rating int, is_test boolean, waiting_since timestamptz, expires_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_staff();
  return query
    select (c.first_name || ' ' || c.last_name), q.event, q.declared_rank, q.age_bracket,
           q.rating, q.is_test, q.created_at, q.expires_at
    from duel_queue q join competitors c on c.id = q.competitor_id
    order by q.event, q.created_at;
end $$;
revoke all on function public.admin_duel_queue() from public, anon;
grant execute on function public.admin_duel_queue() to authenticated;

-- ---- operator actions (wrap the engine, staff-gated) -----------------
create or replace function public.admin_close_duel_voting(p_duel uuid)
returns text language plpgsql volatile security definer set search_path = public as $$
begin perform _require_staff(); return nmao.close_duel_voting(p_duel); end $$;
revoke all on function public.admin_close_duel_voting(uuid) from public, anon;
grant execute on function public.admin_close_duel_voting(uuid) to authenticated;

create or replace function public.admin_forfeit_duel(p_duel uuid)
returns text language plpgsql volatile security definer set search_path = public as $$
begin perform _require_staff(); return nmao.forfeit_duel(p_duel); end $$;
revoke all on function public.admin_forfeit_duel(uuid) from public, anon;
grant execute on function public.admin_forfeit_duel(uuid) to authenticated;

create or replace function public.admin_settle_duel(p_duel uuid, p_result text)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  perform _require_staff();
  if p_result not in ('challenger','opponent','draw','no_contest') then
    raise exception 'bad result: %', p_result;
  end if;
  perform nmao.settle_duel(p_duel, p_result, true, true);
end $$;
revoke all on function public.admin_settle_duel(uuid, text) from public, anon;
grant execute on function public.admin_settle_duel(uuid, text) to authenticated;

create or replace function public.admin_sweep_duels()
returns int language plpgsql volatile security definer set search_path = public as $$
begin perform _require_staff(); return nmao.sweep_duels(); end $$;
revoke all on function public.admin_sweep_duels() from public, anon;
grant execute on function public.admin_sweep_duels() to authenticated;
