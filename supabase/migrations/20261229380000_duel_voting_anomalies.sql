-- =====================================================================
-- Dueliverse Voting & integrity — anomaly signals.
-- Extends admin_voting_integrity with two computable-from-data signals:
--   • unwatched  — votes recorded without watch-to-vote confirmation (watched=false)
--   • peak_minute — the most votes that landed in any single one-minute bucket
--                   (a burst spike can indicate automated / coordinated voting)
-- (A true video-reuse dedup needs a video-hash pipeline that is not built yet;
--  this surfaces the vote-side anomalies we can compute today.)
-- Return-type change → DROP first. Staff-gated; appended columns keep the page
-- working (PostgREST keys by column name).
-- =====================================================================

drop function if exists public.admin_voting_integrity(int);
create or replace function public.admin_voting_integrity(p_limit int default 60)
returns table (id uuid, challenger text, opponent text, status text,
  total int, challenger_votes int, opponent_votes int,
  competitor_votes int, spectator_votes int,
  extended boolean, closes_vote_at timestamptz, resolved_at timestamptz, created_at timestamptz,
  unwatched int, peak_minute int)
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
      d.extended, d.closes_vote_at, d.resolved_at, d.created_at,
      (select count(*) from duel_votes v where v.duel_id = d.id and v.watched = false)::int,
      coalesce((select max(cnt) from (
         select count(*) cnt from duel_votes v where v.duel_id = d.id
         group by date_trunc('minute', v.created_at)) s), 0)::int
    from duels d
    join competitors cc on cc.id = d.challenger_id
    join competitors oc on oc.id = d.opponent_id
    where d.status in ('voting','complete','no_contest')
    order by case d.status when 'voting' then 0 else 1 end, coalesce(d.resolved_at, d.created_at) desc
    limit greatest(1, least(300, coalesce(p_limit, 60)));
end $$;
revoke all on function public.admin_voting_integrity(int) from public, anon;
grant execute on function public.admin_voting_integrity(int) to authenticated;
