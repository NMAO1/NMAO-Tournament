-- =====================================================================
-- Duel Track B (1/4) — the DISCIPLINE dimension (the vertical: martial arts,
-- dance, music, gymnastics, …). Build vertical-agnostic now, launch martial-
-- arts-only. Design: docs/DUEL-BUILD-BLUEPRINT.md §2.1.
--
-- Additive + safe for Compete. NOTE on naming: event_types already has a column
-- `discipline` meaning the MARTIAL-ARTS intra-vertical axis (forms|weapons). That
-- stays. This file adds a TOP-LEVEL vertical as `discipline_code` → disciplines.
-- So an event is (discipline_code='martial_arts', discipline='forms'); a future
-- dance event would be (discipline_code='dance', discipline=<its own axis>).
-- =====================================================================

begin;

create table if not exists public.disciplines (
  code       text primary key,
  name       text not null,
  active     boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- Stage 1 seeds ONLY martial arts. Stages 2+ add rows (dance, music, gymnastics…).
insert into public.disciplines (code, name, sort_order) values
  ('martial_arts', 'Martial Arts', 0)
on conflict (code) do nothing;

alter table public.disciplines enable row level security;
drop policy if exists disciplines_read on public.disciplines;
create policy disciplines_read on public.disciplines for select using (true);
grant select on public.disciplines to authenticated, anon;

-- Tag events with their vertical. Column gets 'martial_arts' as the backfilled
-- default for every existing row (Postgres fills on add-with-default).
alter table public.event_types
  add column if not exists discipline_code text references public.disciplines(code) default 'martial_arts';
update public.event_types set discipline_code = 'martial_arts' where discipline_code is null;

commit;
