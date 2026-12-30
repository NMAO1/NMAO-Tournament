-- =====================================================================
-- Spectator report — gate tuning.
-- The "must have voted on this duel" gate from 20261229440000 fights the
-- auto-advancing vote carousel (the card is gone ~1s after a vote, leaving no
-- moment to open a report). Relax it to a CONFIRMED-EMAIL voter; the app only
-- shows the report control once the watch-to-vote gate has unlocked (a client
-- watched-signal). Remaining anti-grief is unchanged and substantial:
--   confirmed-email account · one report per reason (dedupe) · wrong_password
--   hides only at 5 distinct reporters · reporter identity recorded for
--   false-report penalties/suspension · an explicit in-app warning before submit.
-- (If grief shows up, the strongest extra lever is a small quorum on spectator
--  SAFETY reports so a lone account can't hide a duel — left out of v1 so
--  genuinely harmful clips still hide fast, consistent with competitor reports.)
-- =====================================================================

create or replace function public.report_duel_as_voter(p_duel_id uuid, p_target text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_reason text := coalesce(nullif(btrim(p_reason), ''), 'unspecified'); v_voter uuid;
begin
  if auth.uid() is null then raise exception 'sign in to report' using errcode = '42501'; end if;
  if v_reason not in ('wrong_password','inappropriate','not_martial_arts','harassment','other') then
    raise exception 'invalid reason' using errcode = '22023';
  end if;
  if not exists (select 1 from duels where id = p_duel_id) then
    raise exception 'duel not found' using errcode = '23503';
  end if;
  if (select email_confirmed_at from auth.users where id = auth.uid()) is null then
    raise exception 'Confirm your email to report.' using errcode = 'P0001';
  end if;

  v_voter := nmao.resolve_voter();

  if exists (select 1 from duel_reports
              where duel_id = p_duel_id and reporter_voter_id = v_voter and reason = v_reason) then
    return;  -- dedupe: one report per reporter per duel per reason
  end if;

  insert into duel_reports (duel_id, reporter_voter_id, target, reason)
  values (p_duel_id, v_voter,
          case when p_target in ('challenger','opponent','other') then p_target else 'other' end,
          v_reason);
  perform nmao.maybe_hide_reported_duel(p_duel_id, v_reason);
end $$;
revoke all on function public.report_duel_as_voter(uuid, text, text) from public, anon;
grant execute on function public.report_duel_as_voter(uuid, text, text) to authenticated;
