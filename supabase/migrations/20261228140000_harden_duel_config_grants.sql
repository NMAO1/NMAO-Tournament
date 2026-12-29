-- =====================================================================
-- Harden anon access to duel config reference RPCs.
-- =====================================================================
-- Found 2026-12-28 while building the Duel Mission Control scaffold: both
-- public.duel_events() and public.age_bracket_options() were callable by the
-- anon role (anyone with the public anon key), exposing event-type and
-- age-bracket reference config without a session.
--   • duel_events():         its original migration (20260817090000) granted
--                            EXECUTE to authenticated but never revoked the
--                            default PUBLIC execute.
--   • age_bracket_options(): its original migration (20260817040000) DID revoke
--                            PUBLIC, but the live DB served anon anyway — grant
--                            drift (recreated out-of-band). We re-assert here.
--
-- Severity was LOW (only non-sensitive reference config), but unintended.
-- SAFE: the only in-repo callers are the Compete app (app/lib/duel.ts,
-- app/lib/leaderboard.ts) — a login-gated app, so both call these AUTHENTICATED.
-- Revoking PUBLIC/anon keeps `authenticated` working and blocks anon only.
-- REVERSIBLE: re-run `grant execute ... to anon;` if a legitimate pre-auth
-- surface ever needs these.
-- =====================================================================

revoke all on function public.duel_events() from public;
revoke all on function public.duel_events() from anon;
grant  execute on function public.duel_events() to authenticated;

revoke all on function public.age_bracket_options() from public;
revoke all on function public.age_bracket_options() from anon;
grant  execute on function public.age_bracket_options() to authenticated;
