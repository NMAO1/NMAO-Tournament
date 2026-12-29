-- =====================================================================
-- Make the 3 stored duel-window settings ACTUALLY TAKE EFFECT.
--
-- 20261228150000 seeded app_settings + nmao.duel_cfg_int(), and the Duel
-- Mission Control (mission-control/duel-config.html) lets an operator write
-- them via admin_set_duel_setting — but three were still "stored, not yet
-- enforced" because the engine used hardcoded hour literals:
--   • duel_response_hours   (48) — public.request_duel()      response deadline
--   • duel_upload_hours      (72) — public.respond_to_duel()   upload deadline
--   • duel_vote_window_hours (48) — public.submit_duel_video() voting window
-- (duel_watch_to_vote_seconds + duel_weekly_cap are already live.)
--
-- Rather than re-paste these large/oft-redefined function bodies (regression
-- risk), we read each LIVE definition with pg_get_functiondef and rewrite ONLY
-- the one interval literal in place, then re-CREATE OR REPLACE it. CREATE OR
-- REPLACE preserves ownership + grants. Dollar-quoted match/replacement strings
-- avoid quote-escaping mistakes. FAIL-CLOSED: if a target literal is absent
-- (drift), we raise and the whole migration rolls back — a partial/incorrect
-- rewrite can never land. Behavior is identical at the seeded defaults
-- (48/72/48), so this is a no-op until an operator changes a setting.
--
-- Additive + Tournament-only ([[nmao-product-separation]]). No begin/commit —
-- Supabase wraps each migration in its own transaction.
-- =====================================================================

do $mig$
declare
  src  text;
  nsrc text;
begin
  -- 1) request_duel: response deadline → duel_response_hours (default 48)
  src := pg_get_functiondef('public.request_duel(uuid,text)'::regprocedure);
  if position($a$duel_cfg_int('duel_response_hours'$a$ in src) = 0 then   -- idempotent: skip if already rewritten
    nsrc := replace(
      src,
      $a$'pending', now() + interval '48 hours'$a$,
      $a$'pending', now() + (nmao.duel_cfg_int('duel_response_hours', 48) * interval '1 hour')$a$
    );
    if nsrc = src then
      raise exception 'request_duel: response literal not found — aborting (schema drift?)';
    end if;
    execute nsrc;
  end if;

  -- 2) respond_to_duel: upload deadline → duel_upload_hours (default 72)
  src := pg_get_functiondef('public.respond_to_duel(uuid,boolean)'::regprocedure);
  if position($a$duel_cfg_int('duel_upload_hours'$a$ in src) = 0 then
    nsrc := replace(
      src,
      $a$upload_deadline = now() + interval '72 hours'$a$,
      $a$upload_deadline = now() + (nmao.duel_cfg_int('duel_upload_hours', 72) * interval '1 hour')$a$
    );
    if nsrc = src then
      raise exception 'respond_to_duel: upload literal not found — aborting (schema drift?)';
    end if;
    execute nsrc;
  end if;

  -- 3) submit_duel_video: voting window → duel_vote_window_hours (default 48)
  src := pg_get_functiondef('public.submit_duel_video(uuid,uuid,text)'::regprocedure);
  if position($a$duel_cfg_int('duel_vote_window_hours'$a$ in src) = 0 then
    nsrc := replace(
      src,
      $a$closes_vote_at = now() + interval '48 hours'$a$,
      $a$closes_vote_at = now() + (nmao.duel_cfg_int('duel_vote_window_hours', 48) * interval '1 hour')$a$
    );
    if nsrc = src then
      raise exception 'submit_duel_video: vote-window literal not found — aborting (schema drift?)';
    end if;
    execute nsrc;
  end if;
end
$mig$;
