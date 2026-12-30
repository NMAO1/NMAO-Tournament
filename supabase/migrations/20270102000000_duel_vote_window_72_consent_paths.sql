-- =====================================================================
-- Vote window → 72h, applied CONSISTENTLY across every path that opens voting.
--
-- Decision (2026-12-30): the duel voting window is 72 hours. app_settings
-- 'duel_vote_window_hours' is now 72, and submit_duel_video was made
-- config-driven in 20261228170000 — BUT 20261230020000 (public-display gate)
-- later re-CREATE-OR-REPLACE'd submit_duel_video with a hardcoded 48h literal,
-- silently reverting it to a fixed window. And release_withheld_consent_duels
-- (20261230040000, the minors-return-from-consent path) also hardcodes 48h.
--
-- Fix both the same proven way as 20261228170000: read each LIVE definition
-- with pg_get_functiondef, rewrite ONLY the one interval literal to read
-- nmao.duel_cfg_int('duel_vote_window_hours', 72), and CREATE OR REPLACE
-- (preserves ownership + grants). FAIL-CLOSED: if the literal is absent
-- (already config-driven, or drift) we skip that one; if a function is present
-- but the expected literal can't be found at all, we raise and roll back.
--
-- Additive + Tournament-only ([[nmao-product-separation]]). Supabase wraps each
-- migration in its own transaction.
-- =====================================================================

do $mig$
declare
  src  text;
  nsrc text;
  lit  text := $a$closes_vote_at = now() + interval '48 hours'$a$;
  rep  text := $a$closes_vote_at = now() + (nmao.duel_cfg_int('duel_vote_window_hours', 72) * interval '1 hour')$a$;
begin
  -- 1) submit_duel_video: the normal both-videos-in → voting path.
  src := pg_get_functiondef('public.submit_duel_video(uuid,uuid,text)'::regprocedure);
  if position($a$duel_cfg_int('duel_vote_window_hours'$a$ in src) = 0 then
    nsrc := replace(src, lit, rep);
    if nsrc = src then
      raise exception 'submit_duel_video: vote-window literal not found — aborting (schema drift?)';
    end if;
    execute nsrc;
  end if;

  -- 2) release_withheld_consent_duels: minors released to voting after guardian consent.
  src := pg_get_functiondef('public.release_withheld_consent_duels(uuid)'::regprocedure);
  if position($a$duel_cfg_int('duel_vote_window_hours'$a$ in src) = 0 then
    nsrc := replace(src, lit, rep);
    if nsrc = src then
      raise exception 'release_withheld_consent_duels: vote-window literal not found — aborting (schema drift?)';
    end if;
    execute nsrc;
  end if;
end
$mig$;
