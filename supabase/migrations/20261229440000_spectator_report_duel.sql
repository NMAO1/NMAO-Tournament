-- =====================================================================
-- Spectator duel reporting (wrong password + safety) with anti-grief.
-- Opens reporting to signed-in SPECTATORS (voter identity), not just competitors.
-- Anti-grief layers:
--   • confirmed-email account required (nmao.resolve_voter + email check),
--   • must have WATCHED + VOTED on that duel (no drive-by reports),
--   • one report per reporter per duel per reason (dedupe),
--   • wrong_password still hides only at 5 DISTINCT reporters (now counting
--     competitors AND spectators together) — safety reasons hide immediately,
--   • reporter identity is recorded (reporter_voter_id) so staff can penalise /
--     suspend false reporters. The app shows a false-report warning before submit.
-- =====================================================================

alter table public.duel_reports
  add column if not exists reporter_voter_id uuid references public.voters(id) on delete set null;
create index if not exists duel_reports_voter_idx on public.duel_reports(reporter_voter_id);

-- Shared hide rule — counts competitor AND voter reporters as distinct identities.
create or replace function nmao.maybe_hide_reported_duel(p_duel_id uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_reason = 'wrong_password' then
    if (select count(distinct case when reporter_competitor_id is not null
                                    then 'c:' || reporter_competitor_id::text
                                    else 'v:' || reporter_voter_id::text end)
          from duel_reports
         where duel_id = p_duel_id and reason = 'wrong_password') >= 5 then
      update duels set moderation_status = 'under_review'
        where id = p_duel_id and moderation_status = 'ok';
    end if;
  else
    -- safety reasons hide immediately, pending staff review (minor safety first)
    update duels set moderation_status = 'under_review'
      where id = p_duel_id and moderation_status = 'ok';
  end if;
end $$;

-- Competitor report (existing) — route its hide through the shared rule so
-- competitor + spectator reports count toward the same quorum.
create or replace function public.report_duel(p_duel_id uuid, p_reporter uuid, p_target text, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_reason text := coalesce(nullif(btrim(p_reason), ''), 'unspecified');
begin
  if p_reporter not in (select nmao.competitor_ids()) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from duels where id = p_duel_id) then
    raise exception 'duel not found' using errcode = '23503';
  end if;
  if exists (select 1 from duel_reports
              where duel_id = p_duel_id and reporter_competitor_id = p_reporter and reason = v_reason) then
    return;  -- dedupe
  end if;
  insert into duel_reports (duel_id, reporter_competitor_id, target, reason)
  values (p_duel_id, p_reporter,
          case when p_target in ('challenger','opponent','other') then p_target else 'other' end,
          v_reason);
  perform nmao.maybe_hide_reported_duel(p_duel_id, v_reason);
end $$;
revoke all on function public.report_duel(uuid, uuid, text, text) from public, anon;
grant execute on function public.report_duel(uuid, uuid, text, text) to authenticated;

-- Spectator report (new) — voter identity, engagement-gated.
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
  -- confirmed account (anti-grief: throwaway unconfirmed accounts can't report)
  if (select email_confirmed_at from auth.users where id = auth.uid()) is null then
    raise exception 'Confirm your email to report.' using errcode = 'P0001';
  end if;

  v_voter := nmao.resolve_voter();

  -- engagement gate: you can only report a duel you actually watched + voted on
  if not exists (select 1 from duel_votes where duel_id = p_duel_id and voter_id = v_voter) then
    raise exception 'You can report a duel only after you have watched and voted on it.' using errcode = 'P0001';
  end if;

  if exists (select 1 from duel_reports
              where duel_id = p_duel_id and reporter_voter_id = v_voter and reason = v_reason) then
    return;  -- dedupe
  end if;

  insert into duel_reports (duel_id, reporter_voter_id, target, reason)
  values (p_duel_id, v_voter,
          case when p_target in ('challenger','opponent','other') then p_target else 'other' end,
          v_reason);
  perform nmao.maybe_hide_reported_duel(p_duel_id, v_reason);
end $$;
revoke all on function public.report_duel_as_voter(uuid, text, text) from public, anon;
grant execute on function public.report_duel_as_voter(uuid, text, text) to authenticated;
