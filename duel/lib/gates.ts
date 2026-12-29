import { supabase } from "./supabase";

// Consent gate state — reads nmao.duel_gate_state (migration 20261228120200... /
// the consent substrate). Single source of truth for whether a competitor may
// duel / go public. Fails safe (all-false = gated) on error. Mirrors the reader
// added to the Compete app's app/lib/consent.ts.
export type DuelGates = { data: boolean; dueling: boolean; public: boolean; commercial: boolean };

export async function duelGateState(competitorId: string): Promise<DuelGates> {
  const { data, error } = await supabase.rpc("duel_gate_state", { p_competitor_id: competitorId });
  if (error || !data) return { data: false, dueling: false, public: false, commercial: false };
  return data as DuelGates;
}
