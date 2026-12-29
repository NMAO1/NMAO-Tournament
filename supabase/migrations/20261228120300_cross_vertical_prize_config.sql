-- =====================================================================
-- Duel Track B (4/4) — cross-vertical PRIZE config (shape only, Stage-4 stub).
-- Design: docs/DUEL-BUILD-BLUEPRINT.md §2.4.
--
-- The Stage-4 vision: intermingle verticals (martial arts vs dance vs …) for
-- massive prizes. You can't rank a kata against a ballet solo on raw performance,
-- so the fair method is: seed by NORMALIZED standing (ELO is vertical-neutral —
-- top-of-pool is comparable across disciplines) and RESOLVE by crowd vote among
-- each vertical's champions. This table codifies that shape NOW so it isn't a
-- retrofit; the engine is NOT built or wired here.
-- =====================================================================

begin;

create table if not exists public.cross_vertical_prizes (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  status          text not null default 'draft'
                    check (status in ('draft', 'seeding', 'voting', 'complete', 'cancelled')),
  disciplines     text[] not null default '{}',             -- which verticals compete (disciplines.code)
  seed_method     text not null default 'normalized_standing'
                    check (seed_method in ('normalized_standing', 'crowd_vote', 'manual')),
  seed_percentile numeric,                                   -- e.g. top 1% of each discipline by rating
  resolve_method  text not null default 'crowd_vote'
                    check (resolve_method in ('crowd_vote', 'judge', 'hybrid')),
  prize_pool_cents int,                                      -- sponsor-funded
  config          jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);

alter table public.cross_vertical_prizes enable row level security;
revoke all on public.cross_vertical_prizes from anon, authenticated;
-- STUB: no engine, no wiring. Shape-only so Stage 4 isn't a schema rewrite.

commit;
