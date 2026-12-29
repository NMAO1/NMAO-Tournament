-- =====================================================================
-- Lock the new duel-voting RPCs to authenticated only.
-- =====================================================================
-- Supabase's default privileges grant EXECUTE to `anon` on every new function
-- in public, so `revoke ... from public` in the prior migration did not actually
-- block anon (same gotcha fixed for duel_events/age_bracket_options in
-- 20261228140000). The function BODIES already gate (cast → "sign in to vote",
-- breakdown → "staff only"), but the spectator queue would otherwise return
-- masked competitor names — including minors — to anonymous callers. Require a
-- signed-in session for all three (voter-first: sign in to see/participate).
-- Signed-out Arena shows the account-creation nudge instead of the live feed.
-- =====================================================================

revoke all on function public.cast_duel_vote_as_voter(uuid, text, integer) from anon;
revoke all on function public.duel_spectator_queue(integer, text)          from anon;
revoke all on function public.admin_duel_vote_breakdown(uuid)              from anon;
