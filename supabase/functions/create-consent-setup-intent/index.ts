// =====================================================================
// EDGE FUNCTION: create-consent-setup-intent  (Duel consent — Method B)
// SCAFFOLD — pending COUNSEL sign-off. Design: docs/DUEL-GUARDIAN-CONSENT-FLOW.md §5B.
//
// Creates a $0 Stripe SetupIntent so the consent page can verify a GUARDIAN'S
// ADULT CARD — NO charge, NO product sold. The returned client_secret is
// confirmed on the page with Stripe.js (confirmCardSetup); submit-consent then
// verifies the SetupIntent succeeded AND is bound to this request before
// recording VPC (method='card_auth_zero').
//
// The SetupIntent carries metadata { kind:'duel_consent_vpc', consent_request_id }
// so submit-consent can assert the id matches — a stolen SetupIntent id from a
// different flow can't be replayed to approve a child.
//
// POST { token } -> { ok, client_secret, publishable_key } | { ok:false, error }
//
// SAFETY: env-gated OFF until counsel approves (DUEL_CONSENT_ENABLED=1).
// [COUNSEL] confirm a $0 SetupIntent qualifies as the monetary-transaction VPC
// method. UI copy must NEVER read as a charge ([[tournament-pricing-model]]).
// Deploy: name = create-consent-setup-intent, Verify JWT OFF (public page).
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, STRIPE_SECRET_KEY,
//      STRIPE_PUBLISHABLE_KEY, DUEL_CONSENT_ENABLED.
// =====================================================================

// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import Stripe from "npm:stripe@16";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY");
const STRIPE_PK = Deno.env.get("STRIPE_PUBLISHABLE_KEY");
const ENABLED = Deno.env.get("DUEL_CONSENT_ENABLED") === "1";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, authorization, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

async function sha256hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  if (!ENABLED) return json({ ok: false, error: "Consent flow is not enabled yet." }, 501);
  if (!STRIPE_KEY || !STRIPE_PK) return json({ ok: false, error: "Card verification is unavailable." }, 500);

  const svc = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  try {
    const { token } = await req.json().catch(() => ({} as any));
    if (!token || typeof token !== "string") return json({ ok: false, error: "This link is invalid." }, 400);

    // Revalidate the request (must still be pending + unexpired) before we mint anything.
    const hash = await sha256hex(token.trim());
    const { data: rq } = await svc.from("consent_requests")
      .select("id, status, expires_at").eq("token_hash", hash).maybeSingle();
    if (!rq) return json({ ok: false, error: "This link is invalid." }, 404);
    const r = rq as any;
    if (r.status !== "pending" || new Date(r.expires_at) < new Date()) {
      return json({ ok: false, error: "This link has expired — please ask for a new one." }, 410);
    }

    // $0 verification SetupIntent, bound to THIS request. No customer, no charge.
    const stripe = new Stripe(STRIPE_KEY, { httpClient: Stripe.createFetchHttpClient() });
    const si = await stripe.setupIntents.create({
      payment_method_types: ["card"],
      usage: "off_session",
      metadata: { kind: "duel_consent_vpc", consent_request_id: r.id },
    });

    return json({ ok: true, client_secret: si.client_secret, publishable_key: STRIPE_PK });
  } catch (e) {
    console.error("create-consent-setup-intent threw", e);
    return json({ ok: false, error: "We couldn't start card verification. No charge was made." }, 500);
  }
});
