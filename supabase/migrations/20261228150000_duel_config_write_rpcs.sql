-- =====================================================================
-- Duel Mission Control — write path (operator-gated) + settings infra.
-- =====================================================================
-- Makes the duel-config console (mission-control/duel-config.html) actually
-- configurable. ADDITIVE + behavior-neutral: every seeded default equals the
-- value currently hardcoded, so nothing changes until an operator edits it.
--
-- Operator gate: reuse the console's existing pattern — public._require_staff()
-- (staff row for auth.uid()). Same gate the existing admin_save_event_type /
-- admin_save_age_bracket writers use, which this console reuses for panels 1 & 2.
--
-- SCOPE NOTE — what is LIVE now vs. stored-only:
--   LIVE now (take effect immediately):
--     • weekly duel cap        — nmao.duel_weekly_cap() now reads the setting;
--                                every request_* caller uses it via v_cap.
--     • vote-entry gate        — nmao.competitor_can_vote() already reads
--                                duel_vote_gate_enabled / _window_rounds live;
--                                this just adds the writer.
--     • discipline on/off      — disciplines.active, writer below.
--     • events / age brackets  — existing admin_save_* RPCs (panels 1 & 2).
--   STORED-ONLY for now (writer + seed exist; engine still reads the literal):
--     • duel_watch_to_vote_seconds — literal 15 in public.cast_duel_vote()
--     • duel_response_hours        — literal '48 hours' in public.request_duel()
--     • duel_vote_window_hours     — literal '48 hours' in the voting transition
--     • duel_upload_hours          — literal '72 hours' in the acceptance path
--   These four live inside the hot voting/dueling functions. Turning them LIVE is
--   a one-line literal→nmao.duel_cfg_int() swap per function, deliberately left
--   for a reviewed pass (same caution as the voter cutover draft) so this
--   migration never recreates cast_duel_vote/request_duel unattended. The console
--   labels these as "stored — engine-read pending" so no one is misled.
-- =====================================================================

-- ---- settings reader helper (stable; jsonb → int with fallback) ------
create or replace function nmao.duel_cfg_int(p_key text, p_default int)
returns int
language sql stable security definer set search_path to 'public'
as $$
  select coalesce((select (value #>> '{}')::int from app_settings where key = p_key), p_default);
$$;

-- ---- seed duel settings (idempotent; defaults == current hardcodes) --
insert into app_settings (key, value) values
  ('duel_watch_to_vote_seconds', to_jsonb(15)),
  ('duel_response_hours',        to_jsonb(48)),
  ('duel_vote_window_hours',     to_jsonb(48)),
  ('duel_upload_hours',          to_jsonb(72)),
  ('duel_weekly_cap',            to_jsonb(4))
on conflict (key) do nothing;   -- never clobber an operator's chosen value

-- ---- make the weekly cap LIVE (isolated helper; no hot-fn recreation) -
-- Was: immutable `select 4`. Now stable + setting-backed. Every request_* caller
-- reads it via `v_cap int := nmao.duel_weekly_cap()`, so this one change makes the
-- cap configurable everywhere at once. immutable→stable is safe: duel_weekly_cap
-- is only ever called inside plpgsql bodies (no index/view/generated column).
create or replace function nmao.duel_weekly_cap()
returns int
language sql stable
as $$ select nmao.duel_cfg_int('duel_weekly_cap', 4) $$;

-- ---- operator-gated READER: current duel settings as one jsonb object -
create or replace function public.admin_duel_settings()
returns jsonb
language plpgsql security definer set search_path to 'public'
as $$
begin
  perform public._require_staff();
  return coalesce((
    select jsonb_object_agg(key, value)
    from app_settings
    where key in (
      'duel_watch_to_vote_seconds','duel_response_hours','duel_vote_window_hours',
      'duel_upload_hours','duel_weekly_cap','duel_vote_gate_enabled','duel_vote_window_rounds'
    )
  ), '{}'::jsonb);
end $$;

-- ---- operator-gated WRITER: one duel setting (allowlist + validation) -
create or replace function public.admin_set_duel_setting(p_key text, p_value jsonb)
returns void
language plpgsql security definer set search_path to 'public'
as $$
declare v_int int;
begin
  perform public._require_staff();

  -- boolean-typed keys
  if p_key = 'duel_vote_gate_enabled' then
    if jsonb_typeof(p_value) <> 'boolean' then raise exception 'duel_vote_gate_enabled must be a boolean' using errcode = '22023'; end if;
    insert into app_settings (key, value) values (p_key, p_value)
      on conflict (key) do update set value = excluded.value;
    return;
  end if;

  -- integer-typed keys (with sane ranges)
  if p_key in ('duel_watch_to_vote_seconds','duel_response_hours','duel_vote_window_hours',
               'duel_upload_hours','duel_weekly_cap','duel_vote_window_rounds') then
    if jsonb_typeof(p_value) <> 'number' then raise exception '% must be a number', p_key using errcode = '22023'; end if;
    v_int := (p_value #>> '{}')::int;
    if p_key = 'duel_watch_to_vote_seconds' and (v_int < 0  or v_int > 120) then raise exception 'watch-to-vote seconds out of range (0–120)'    using errcode = '22023'; end if;
    if p_key = 'duel_weekly_cap'            and (v_int < 1  or v_int > 100) then raise exception 'weekly cap out of range (1–100)'               using errcode = '22023'; end if;
    if p_key = 'duel_vote_window_rounds'    and (v_int < 1  or v_int > 52)  then raise exception 'vote window rounds out of range (1–52)'        using errcode = '22023'; end if;
    if p_key in ('duel_response_hours','duel_vote_window_hours','duel_upload_hours')
       and (v_int < 1 or v_int > 336) then raise exception '% out of range (1–336 hours)', p_key using errcode = '22023'; end if;
    insert into app_settings (key, value) values (p_key, to_jsonb(v_int))
      on conflict (key) do update set value = excluded.value;
    return;
  end if;

  raise exception 'unknown or non-configurable setting: %', p_key using errcode = '22023';
end $$;

-- ---- operator-gated WRITER: discipline on/off ------------------------
create or replace function public.admin_set_discipline_active(p_code text, p_active boolean)
returns void
language plpgsql security definer set search_path to 'public'
as $$
begin
  perform public._require_staff();
  update disciplines set active = p_active where code = p_code;
  if not found then raise exception 'unknown discipline: %', p_code using errcode = '22023'; end if;
end $$;

-- ---- grants (gate is internal via _require_staff; match existing admin_*) --
grant execute on function public.admin_duel_settings()                      to authenticated;
grant execute on function public.admin_set_duel_setting(text, jsonb)        to authenticated;
grant execute on function public.admin_set_discipline_active(text, boolean) to authenticated;
