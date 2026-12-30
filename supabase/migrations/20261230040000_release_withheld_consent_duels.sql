-- =====================================================================
-- COPPA release path — promote a duel out of 'withheld_consent' once the
-- blocking consent is on file.
-- =====================================================================
-- Companion to the entry gate (20261230020000): submit_duel_video parks a duel
-- at status='withheld_consent' when both videos are in but a REAL minor
-- participant lacks active duel_public_display consent. Nothing promoted those
-- parked duels, so they would stick forever once consent finally landed.
--
-- This adds the inverse: release_withheld_consent_duels(competitor) re-evaluates
-- parked duels and, for each where EVERY real-minor participant now has active
-- duel_public_display consent, moves it to 'voting' with a fresh 48h window —
-- byte-identical to submit_duel_video's publish branch. Idempotent and safe to
-- run repeatedly: it only ever touches rows still at 'withheld_consent'.
--
-- Driven two ways: (1) a pg_cron safety-net sweep (covers consent granted by any
-- path), and (2) an immediate per-competitor call from submit-consent after it
-- writes a duel_public_display row. This does NOT grant consent and does NOT
-- touch the counsel-gated collection flow — it only reacts to consent that
-- already exists. service_role only (the EF + cron use it); never anon/auth.
-- =====================================================================

create or replace function public.release_withheld_consent_duels(p_competitor_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer := 0;
begin
  with candidates as (
    select d.id
    from duels d
    where d.status = 'withheld_consent'
      and d.challenger_video is not null
      and d.opponent_video is not null
      and (p_competitor_id is null
           or d.challenger_id = p_competitor_id
           or d.opponent_id = p_competitor_id)
      -- no real-minor participant still lacks active duel_public_display consent
      -- (the exact negation of submit_duel_video's v_minor_blocked check)
      and not exists (
        select 1
        from competitors c
        where c.id in (d.challenger_id, d.opponent_id)
          and not coalesce(c.is_test, false)
          and c.dob is not null
          and extract(year from age(c.dob)) < 18
          and not exists (
            select 1 from consents cn
            where cn.competitor_id = c.id
              and cn.type = 'duel_public_display'
              and cn.revoked_at is null))
  )
  update duels d
     set status = 'voting',
         opens_vote_at = now(),
         closes_vote_at = now() + interval '48 hours'
    from candidates ca
   where d.id = ca.id;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.release_withheld_consent_duels(uuid) from public, anon, authenticated;
grant execute on function public.release_withheld_consent_duels(uuid) to service_role;

-- Safety-net sweep: catch consent granted by any path (the EF also calls the
-- per-competitor form for immediacy). Re-register idempotently.
do $$
begin
  perform cron.unschedule('release-withheld-consent-duels');
exception when others then
  null; -- not scheduled yet
end $$;

select cron.schedule(
  'release-withheld-consent-duels',
  '*/15 * * * *',
  $cron$ select public.release_withheld_consent_duels(null) $cron$
);
