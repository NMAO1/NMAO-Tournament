import { supabase } from "./supabase";

// =====================================================================
// Duel guardian consent — CLIENT side of Path B (the "ask my parent" trigger).
// Pairs with the EFs send-consent-link / get-consent-request / submit-consent and
// docs/DUEL-GUARDIAN-CONSENT-FLOW.md. SCAFFOLD: the EFs are env-gated OFF
// (DUEL_CONSENT_ENABLED) until counsel signs off, so askMyParent() returns a
// friendly "not enabled yet" until then — safe to ship the UI early.
// =====================================================================

export type DuelGates = { data: boolean; dueling: boolean; public: boolean; commercial: boolean };

// The gate ladder state for a competitor — the single source of truth the UI
// reads to decide whether to show the "ask my parent" prompt (data=false) or a
// "waiting on your parent" state. Mirrors nmao.duel_gate_state() (migration
// 20261208120000). Returns all-false on error so the UI fails safe (gated).
export async function duelGateState(competitorId: string): Promise<DuelGates> {
  const { data, error } = await supabase.rpc("duel_gate_state", { p_competitor_id: competitorId });
  if (error || !data) return { data: false, dueling: false, public: false, commercial: false };
  return data as DuelGates;
}

// THE TRIGGER. A minor (or a school on their behalf) asks a guardian to approve
// dueling. Sends the guardian a tokened consent link via send-consent-link.
// `gates` defaults to ['data','dueling'] — the floor needed to duel; pass
// ['data','dueling','public'] to also request the public-feed scope up front
// (a product decision — see flow doc §11). One contact (email or phone) required.
export async function askMyParent(
  competitorId: string,
  contact: { email?: string; phone?: string },
  gates: Array<"data" | "dueling" | "public" | "commercial"> = ["data", "dueling"],
): Promise<{ ok: boolean; error?: string }> {
  const email = (contact.email || "").trim();
  const phone = (contact.phone || "").trim();
  if (!email && !phone) return { ok: false, error: "Enter a parent's email or phone." };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Enter a valid email address." };

  // supabase-js attaches the signed-in child's JWT automatically — send-consent-link
  // uses it to confirm the caller is allowed to request for this competitor.
  const { data, error } = await supabase.functions.invoke("send-consent-link", {
    body: { competitor_id: competitorId, guardian_email: email || undefined, guardian_phone: phone || undefined, gates },
  });
  // The EF always returns a generic { ok } and never reveals whether the child or
  // guardian exists; a 501 (flow not enabled yet) surfaces here as a soft error.
  if (error) {
    const notReady = /501/.test(String(error.message || "")) || /not enabled/i.test(String(error.message || ""));
    return { ok: false, error: notReady ? "Guardian approval isn't available yet — check back soon." : error.message };
  }
  const res = (data as { ok?: boolean; error?: string }) || {};
  return { ok: res.ok !== false, error: res.error };
}
