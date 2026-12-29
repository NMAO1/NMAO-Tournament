-- =====================================================================
-- Duel — public, anon-readable single-duel view for the web share/watch page
-- (duel/web/watch.html). The anon, single-duel analogue of the authenticated
-- public.duel_vote_queue (20260813000000_dueling_rpcs.sql).
--
-- SAFETY / COPPA:
--   * Names are MASKED server-side (first name + last initial) so a full last
--     name never leaves the DB for an anonymous viewer.
--   * Video fields return NULL. The entry-videos bucket is PRIVATE (minors;
--     20260810200000_entry_videos_bucket.sql) and duels.*_video are object
--     paths, not playable URLs. Public clip display is gated on the public-
--     display consent (see docs/DUEL-CONSENT-MODERATION-MODEL.md). Until that
--     gate is live, clips stay app-only and the page shows a placeholder.
--     When public display is consented, this is the one place to return a
--     short-lived signed URL (or an EF wrapper) instead of NULL.
--   * Only duels that are open for voting or complete, and moderation-ok, are
--     ever exposed. Anything else returns no row → the page shows "not available".
-- =====================================================================

begin;

create or replace function public.duel_public_view(p_duel_id uuid)
returns table (
  challenger_name  text,
  challenger_team  text,
  challenger_video text,
  opponent_name    text,
  opponent_team    text,
  opponent_video   text,
  challenger_votes bigint,
  opponent_votes   bigint,
  status           text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    -- first name + last initial, e.g. "Ava K." (defence-in-depth; the client masks too)
    trim(ch.first_name || case when nullif(ch.last_name, '') is not null
                               then ' ' || upper(left(ch.last_name, 1)) || '.' else '' end),
    chs.name,
    null::text,  -- COPPA: clips app-only until the public-display consent gate is live
    trim(op.first_name || case when nullif(op.last_name, '') is not null
                               then ' ' || upper(left(op.last_name, 1)) || '.' else '' end),
    ops.name,
    null::text,
    (select count(*) from duel_votes v where v.duel_id = d.id and v.choice = 'challenger'),
    (select count(*) from duel_votes v where v.duel_id = d.id and v.choice = 'opponent'),
    d.status
  from duels d
  join competitors ch on ch.id = d.challenger_id
  join competitors op on op.id = d.opponent_id
  left join schools chs on chs.id = ch.school_id
  left join schools ops on ops.id = op.school_id
  where d.id = p_duel_id
    and d.status in ('voting', 'complete')
    and d.moderation_status = 'ok';
$$;

-- Anon (the public web page) + authenticated may read a single public duel view.
revoke all on function public.duel_public_view(uuid) from public;
grant execute on function public.duel_public_view(uuid) to anon, authenticated;

commit;
