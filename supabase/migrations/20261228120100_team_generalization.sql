-- =====================================================================
-- Duel Track B (2/4) — generalize "school" → "team / org" with a discipline.
-- Design: docs/DUEL-BUILD-BLUEPRINT.md §2.2.
--
-- Additive + safe for Compete. The `schools` table stays (every FK, RLS helper,
-- and app reference keeps working); we broaden its MEANING: a team is a dojo /
-- studio / club / school / independent in some discipline. Competitors still
-- belong via competitors.school_id — the vision's "must belong to a team" is
-- already enforced by that FK; this just lets a team be non-martial-arts.
-- =====================================================================

begin;

alter table public.schools
  add column if not exists discipline_code text references public.disciplines(code) default 'martial_arts',
  add column if not exists team_type text default 'dojo'
    check (team_type in ('dojo', 'studio', 'club', 'school', 'independent', 'other'));

-- Backfill existing schools to the martial-arts dojo they already are.
update public.schools set discipline_code = 'martial_arts' where discipline_code is null;
update public.schools set team_type = 'dojo' where team_type is null;

create index if not exists idx_schools_discipline on public.schools(discipline_code);

commit;
