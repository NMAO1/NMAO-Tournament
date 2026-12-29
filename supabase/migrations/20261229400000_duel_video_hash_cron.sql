-- =====================================================================
-- Duel video dedup Phase 1 — drain cron.
-- Every 15 min, invoke hash-duel-video to hash any pending/failed rows the
-- enqueue trigger created. Low volume (one job per submitted duel video); the
-- EF bounds each run to `limit` rows and skips rows past MAX_ATTEMPTS.
-- Auth: vault cron secret == the EF's CRON_SECRET (same as the other cron EFs).
-- =====================================================================

select cron.unschedule('duel-video-hash') where exists (select 1 from cron.job where jobname = 'duel-video-hash');

select cron.schedule('duel-video-hash', '*/15 * * * *', $cron$
  select net.http_post(
    url := 'https://oxzuavpyoetchwebdejp.supabase.co/functions/v1/hash-duel-video',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'tournament_cron_secret')
    ),
    body := '{"limit":20}'::jsonb,
    timeout_milliseconds := 55000
  );
$cron$);
