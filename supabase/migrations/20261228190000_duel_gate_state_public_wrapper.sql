-- =====================================================================
-- Fix: duel_gate_state 404 over PostgREST.
--
-- The client (duel/lib/gates.ts + app/lib/consent.ts) calls
-- supabase.rpc("duel_gate_state", {p_competitor_id}), which resolves to
-- public.duel_gate_state — but the function only exists as
-- nmao.duel_gate_state(uuid) (the `nmao` schema is NOT exposed to PostgREST),
-- so the call 404s and the client fails safe to all-gates-false. That would
-- wrongly block a consented competitor from dueling the moment the gate read is
-- wired into UI.
--
-- Fix = a thin public wrapper that delegates to the nmao function. SECURITY
-- INVOKER: the caller runs as `authenticated`, which already holds EXECUTE on
-- nmao.duel_gate_state (verified), so no privilege escalation — this only
-- exposes over REST the RPC the client already calls. Does NOT change gate
-- logic and does NOT enable the (counsel-gated) consent flow.
--
-- Idempotent (create or replace + re-asserted grants). Additive, Tournament-only.
-- No begin/commit (Supabase wraps migrations).
-- =====================================================================

create or replace function public.duel_gate_state(p_competitor_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path to 'public'
as $$
  select nmao.duel_gate_state(p_competitor_id);
$$;

revoke all on function public.duel_gate_state(uuid) from public, anon;
grant execute on function public.duel_gate_state(uuid) to authenticated, service_role;
