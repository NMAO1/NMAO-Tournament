-- =====================================================================
-- Duel video dedup Phase 1 — observability + one-shot kick.
-- A staff read so Mission Control can show the pipeline's health (counts by
-- status + recent failures with last_error), and a single immediate invocation
-- of hash-duel-video so the backfilled rows are processed now rather than waiting
-- up to 15 min for the first cron tick.
-- =====================================================================

create or replace function public.admin_duel_video_hash_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_out jsonb;
begin
  perform _require_staff();
  select jsonb_build_object(
    'pending',  count(*) filter (where status = 'pending'),
    'hashed',   count(*) filter (where status = 'hashed'),
    'failed',   count(*) filter (where status = 'failed'),
    'skipped',  count(*) filter (where status = 'skipped'),
    'total',    count(*),
    'matches',  (select count(*) from duel_video_matches),
    'recent_failures', coalesce((
      select jsonb_agg(jsonb_build_object('duel_id', duel_id, 'side', side,
                       'attempts', attempts, 'last_error', last_error) order by created_at desc)
      from (select duel_id, side, attempts, last_error, created_at
            from duel_video_hashes where status = 'failed' order by created_at desc limit 10) f), '[]'::jsonb)
  ) into v_out from duel_video_hashes;
  return v_out;
end $$;
revoke all on function public.admin_duel_video_hash_status() from public, anon;
grant execute on function public.admin_duel_video_hash_status() to authenticated;

-- One-shot immediate drain (fire-and-forget; the EF only touches pending/failed rows).
select net.http_post(
  url := 'https://oxzuavpyoetchwebdejp.supabase.co/functions/v1/hash-duel-video',
  headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'tournament_cron_secret')
  ),
  body := '{"limit":50}'::jsonb,
  timeout_milliseconds := 55000
);
