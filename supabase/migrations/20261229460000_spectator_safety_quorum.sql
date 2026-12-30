-- =====================================================================
-- Spectator safety-report quorum (anti-grief for the hide action).
-- Now that spectators can report, a LONE spectator should not be able to hide a
-- duel with a single safety report. New hide rule in nmao.maybe_hide_reported_duel:
--   • wrong_password      → hide at 5 distinct reporters (unchanged)
--   • safety reasons      → hide if a COMPETITOR reported (accountable → immediate),
--                            OR 3 distinct reporters agree (across any safety reason).
-- A single spectator safety report is still RECORDED (staff-visible) but does not
-- auto-hide. Competitor behaviour is preserved (one competitor report hides fast,
-- keeping minor-safety protection quick).
-- =====================================================================

create or replace function nmao.maybe_hide_reported_duel(p_duel_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_distinct int; v_has_comp boolean;
begin
  if p_reason = 'wrong_password' then
    select count(distinct case when reporter_competitor_id is not null
                               then 'c:' || reporter_competitor_id::text
                               else 'v:' || reporter_voter_id::text end)
      into v_distinct
      from duel_reports where duel_id = p_duel_id and reason = 'wrong_password';
    if v_distinct >= 5 then
      update duels set moderation_status = 'under_review'
        where id = p_duel_id and moderation_status = 'ok';
    end if;
  else
    -- safety reasons: count across ALL non-password reasons so grief can't be
    -- spread thin across reason codes.
    select bool_or(reporter_competitor_id is not null),
           count(distinct case when reporter_competitor_id is not null
                               then 'c:' || reporter_competitor_id::text
                               else 'v:' || reporter_voter_id::text end)
      into v_has_comp, v_distinct
      from duel_reports where duel_id = p_duel_id and reason <> 'wrong_password';
    if coalesce(v_has_comp, false) or v_distinct >= 3 then
      update duels set moderation_status = 'under_review'
        where id = p_duel_id and moderation_status = 'ok';
    end if;
  end if;
end $$;
