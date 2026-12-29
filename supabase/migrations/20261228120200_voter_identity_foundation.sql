-- =====================================================================
-- Duel Track B (3/4) — FIRST-CLASS VOTER identity (foundation only).
-- Design: docs/DUEL-BUILD-BLUEPRINT.md §2.3.
--
-- Goal: a pure spectator (not a competitor) can vote, build streaks/accuracy,
-- and climb the voter leaderboard — the "attractive even to only voters" scale
-- lever. Today voting is competitor-bound: duel_votes.voter_competitor_id →
-- competitors, voter_stats keyed by competitor_id, and cast_duel_vote writes them.
--
-- ⚠️ THIS MIGRATION IS ADDITIVE AND NON-BREAKING. It does NOT touch the live
-- voting path — cast_duel_vote, voter_stats PK, duel_votes.voter_competitor_id,
-- and voter_leaderboard all keep working unchanged. It only lays the foundation
-- (a voters identity + nullable parallel columns) so the RPC CUTOVER (see §A) can
-- be done later as its own tested pass against Compete, not blindly here.
-- =====================================================================

begin;

-- A voter is an auth user who MAY also be a competitor. competitor_id is optional
-- so spectators exist without ever performing.
create table if not exists public.voters (
  id             uuid primary key default gen_random_uuid(),
  auth_user_id   uuid unique,
  competitor_id  uuid references public.competitors(id) on delete set null,
  display_handle text,
  created_at     timestamptz not null default now()
);
create index if not exists idx_voters_competitor on public.voters(competitor_id);

alter table public.voters enable row level security;
-- No anon/authenticated policy = deny-all to those roles; EF/service-managed.
revoke all on public.voters from anon, authenticated;

-- Parallel nullable links for the future cutover. NULL until §A runs; the live
-- competitor-bound columns remain the source of truth meanwhile.
alter table public.duel_votes  add column if not exists voter_id uuid references public.voters(id) on delete cascade;
alter table public.voter_stats add column if not exists voter_id uuid references public.voters(id) on delete cascade;

commit;

-- =====================================================================
-- §A  CUTOVER TODO (own migration, tested against Compete — do NOT do blindly):
--   1. Backfill: one voters row per existing competitor (auth_user_id +
--      competitor_id from competitors), and set duel_votes.voter_id /
--      voter_stats.voter_id from those.
--   2. Rewrite cast_duel_vote to resolve the caller's voter (create-on-first-vote
--      for a spectator with no competitor), and write voter_stats by voter_id.
--   3. Make voter_stats dual-readable during transition; then flip its key to
--      voter_id and relax duel_votes' competitor FK/unique to (duel_id, voter_id).
--   4. voter_leaderboard reads voters (so spectators appear), masking name via
--      nmao.display_name only when the voter is also a competitor.
--   Keep duel's one-vote-per-duel guarantee throughout (unique on duel_id+voter).
-- =====================================================================
