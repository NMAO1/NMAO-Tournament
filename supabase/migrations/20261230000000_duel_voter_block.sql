-- ============================================================
--  Dueliverse spectator BLOCK (Apple Guideline 1.2 / Play UGC).
--  The existing block (20260820100000) is competitor-keyed and filters the
--  competitor vote queue. Dueliverse spectators vote with a VOTER identity and
--  no competitor id, so blocking there needs to be voter-keyed. This adds a
--  voter→duelist block list + RPCs, and makes duel_spectator_queue block-aware:
--  a blocked duelist's duels never appear in that voter's Arena feed.
--  Reporting already exists (report_duel_as_voter); this is the "block abusive
--  users" leg of the 1.2 requirement. Personal filter only — no moderation
--  effect, no notification to the blocked person.
-- ============================================================

create table if not exists public.blocked_duelists (
  voter_id              uuid not null references public.voters(id) on delete cascade,
  blocked_competitor_id uuid not null references public.competitors(id) on delete cascade,
  created_at            timestamptz not null default now(),
  primary key (voter_id, blocked_competitor_id)
);
create index if not exists blocked_duelists_voter_idx on public.blocked_duelists(voter_id);
alter table public.blocked_duelists enable row level security;
drop policy if exists blocked_duelists_read on public.blocked_duelists;
create policy blocked_duelists_read on public.blocked_duelists for select to authenticated
  using (voter_id in (select v.id from public.voters v where v.auth_user_id = auth.uid()));
-- writes go only through the SECURITY DEFINER RPCs below

-- ---- block a duelist (as the signed-in spectator/voter) ----
create or replace function public.block_duelist_as_voter(p_blocked uuid)
returns void language plpgsql security definer set search_path = public as $$
declare vid uuid := nmao.resolve_voter();
begin
  if not exists (select 1 from competitors where id = p_blocked) then
    raise exception 'duelist not found' using errcode = '23503';
  end if;
  -- don't let a competitor-voter block themselves out of their own feed
  if exists (select 1 from voters v where v.id = vid and v.competitor_id = p_blocked) then
    raise exception 'cannot block yourself' using errcode = '22023';
  end if;
  insert into blocked_duelists (voter_id, blocked_competitor_id)
    values (vid, p_blocked) on conflict do nothing;
end $$;
revoke all on function public.block_duelist_as_voter(uuid) from public, anon;
grant execute on function public.block_duelist_as_voter(uuid) to authenticated;

create or replace function public.unblock_duelist_as_voter(p_blocked uuid)
returns void language plpgsql security definer set search_path = public as $$
declare vid uuid := nmao.resolve_voter();
begin
  delete from blocked_duelists where voter_id = vid and blocked_competitor_id = p_blocked;
end $$;
revoke all on function public.unblock_duelist_as_voter(uuid) from public, anon;
grant execute on function public.unblock_duelist_as_voter(uuid) to authenticated;

create or replace function public.my_blocked_duelists()
returns table (competitor_id uuid, name text, school text)
language sql stable security definer set search_path = public as $$
  select c.id, nmao.display_name(c.first_name, c.last_name), s.name
  from blocked_duelists b
  join voters v on v.id = b.voter_id and v.auth_user_id = auth.uid()
  join competitors c on c.id = b.blocked_competitor_id
  left join schools s on s.id = c.school_id
  order by c.first_name;
$$;
revoke all on function public.my_blocked_duelists() from public, anon;
grant execute on function public.my_blocked_duelists() to authenticated;

-- ---- re-assert duel_spectator_queue, now block-aware ----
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
    -- NEW: hide any duel with a duelist this voter has blocked
    and not exists (select 1 from me join blocked_duelists bd on bd.voter_id = me.voter_id
      where bd.blocked_competitor_id in (d.challenger_id, d.opponent_id))
  order by d.created_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 50));
$$;
revoke all on function public.duel_spectator_queue(integer, text) from public, anon;
grant execute on function public.duel_spectator_queue(integer, text) to authenticated;
