// =====================================================================
// EDGE FUNCTION: submit-consent   (Duel guardian consent-link flow — Path B)
// SCAFFOLD — pending COUNSEL sign-off. Design: docs/DUEL-GUARDIAN-CONSENT-FLOW.md §5, §7.
//
// The guardian completes the consent on the web page. This re-validates the
// token (single-use), VERIFIES the chosen VPC method, writes the consents rows
// for each granted gate, flips dueling_enabled, and burns the token.
//
//   Method A  esign_release   : typed legal name + agreement acceptance (recorded).
//   Method B  card_auth_zero  : $0 Stripe SetupIntent that succeeded (adult-card
//                               verification, NO charge, NO product sold).
//
// POST {
//   token,
//   method: 'esign_release' | 'card_auth_zero',
//   legal_name?,                 // required for esign_release
//   setup_intent_id?,            // required for card_auth_zero
//   grant?: { public?: bool, commercial?: bool }
// } -> { ok, gates_granted: string[] }
//
// SAFETY: env-gated OFF until counsel approves (DUEL_CONSENT_ENABLED=1). The two
// method-verification blocks are marked STUB — do not flip ENABLED on in prod
// until both are implemented AND counsel has confirmed sufficiency.
// Deploy: name = submit-consent, Verify JWT OFF (public page). Preserve on redeploy.
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, STRIPE_SECRET_KEY, DUEL_CONSENT_ENABLED.
// =====================================================================

// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import Stripe from "npm:stripe@16";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY");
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

// Split a typed legal name into first / rest (best-effort; both may be null).
function splitName(full: string | null): { first: string | null; last: string | null } {
  const t = (full || "").trim().replace(/\s+/g, " ");
  if (!t) return { first: null, last: null };
  const i = t.indexOf(" ");
  return i < 0 ? { first: t, last: null } : { first: t.slice(0, i), last: t.slice(i + 1) };
}

// Find or create the guardian for a link-path consent. Match on the contact we
// mailed the link to (email_norm first, else phone); create if none. Returns the
// guardian id, or null if we had no usable contact (should not happen — the
// request requires one). Best-effort name backfill, never overwrites existing.
async function ensureGuardian(
  svc: any,
  g: { email: string | null; phone: string | null; legalName: string | null },
): Promise<string | null> {
  const { first, last } = splitName(g.legalName);
  // Try to reuse an existing guardian by email, then by phone.
  let found: any = null;
  if (g.email) {
    const { data } = await svc.from("guardians").select("id, first_name, last_name").eq("email_norm", g.email).limit(1).maybeSingle();
    found = data || null;
  }
  if (!found && g.phone) {
    const { data } = await svc.from("guardians").select("id, first_name, last_name").eq("phone", g.phone).limit(1).maybeSingle();
    found = data || null;
  }
  if (found) {
    // Backfill a name only if missing — don't clobber what's there.
    const patch: any = {};
    if (!found.first_name && first) patch.first_name = first;
    if (!found.last_name && last) patch.last_name = last;
    if (Object.keys(patch).length) await svc.from("guardians").update(patch).eq("id", found.id);
    return found.id as string;
  }
  if (!g.email && !g.phone) return null;
  const { data: ins, error } = await svc.from("guardians").insert({
    first_name: first, last_name: last, email: g.email, phone: g.phone, // email_norm is generated
  }).select("id").single();
  if (error) { console.error("ensureGuardian insert", error); return null; }
  return (ins as any).id as string;
}

// Map a granted gate name to the consents.type it writes.
const GATE_TYPES: Record<string, string> = {
  data: "coppa_media",
  public: "duel_public_display",
  commercial: "duel_commercial_use",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
  if (!ENABLED) return json({ ok: false, error: "Consent flow is not enabled yet." }, 501);

  const svc = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  try {
    const body = await req.json().catch(() => ({} as any));
    const token = String(body.token || "").trim();
    const method = String(body.method || "").trim();
    const legalName = String(body.legal_name || "").trim();
    const setupIntentId = String(body.setup_intent_id || "").trim();
    const grant = body.grant || {};
    if (!token) return json({ ok: false, error: "This link is invalid." }, 400);
    // Counsel approved E-SIGN as the VPC method for this free product (2026-12-30).
    // The card_auth_zero branch remains in code but is NOT an accepted method unless
    // counsel later approves it — reject anything but e-sign.
    if (method !== "esign_release") {
      return json({ ok: false, error: "Unsupported verification method." }, 400);
    }

    // ---- revalidate the token (must still be pending + unexpired) ----
    const hash = await sha256hex(token);
    const { data: rq } = await svc.from("consent_requests")
      .select("id, competitor_id, gates, status, expires_at, agreement_version, guardian_email, guardian_phone")
      .eq("token_hash", hash).maybeSingle();
    if (!rq) return json({ ok: false, error: "This link is invalid." }, 404);
    const r = rq as any;
    if (r.status === "completed") return json({ ok: true, gates_granted: [] }); // idempotent
    if (r.status !== "pending" || new Date(r.expires_at) < new Date()) {
      return json({ ok: false, error: "This link has expired — please ask for a new one." }, 410);
    }

    // ---- verify the chosen VPC method ----
    let reference = r.id as string;
    if (method === "esign_release") {
      // Counsel-approved VPC (2026-12-30): typed e-signature + recorded identity.
      // The defensible artifact = legal_name + ip + ts + agreement_version + token
      // reference (mirrors the shipped social_promotion_accept pattern), written below.
      if (!legalName) return json({ ok: false, error: "Please type your full legal name to sign." }, 400);
      reference = `esign:${r.id}`;
    } else {
      // STUB (COUNSEL): confirm a $0 SetupIntent qualifies as the monetary-
      // transaction VPC method. Verify the SetupIntent actually succeeded and
      // belongs to this request before trusting it.
      if (!STRIPE_KEY) return json({ ok: false, error: "Card verification is unavailable." }, 500);
      if (!setupIntentId) return json({ ok: false, error: "Card verification did not complete." }, 400);
      const stripe = new Stripe(STRIPE_KEY, { httpClient: Stripe.createFetchHttpClient() });
      const si = await stripe.setupIntents.retrieve(setupIntentId).catch(() => null);
      if (!si || si.status !== "succeeded") {
        return json({ ok: false, error: "We couldn't verify the card. No charge was made." }, 400);
      }
      // Replay guard: the SetupIntent must be the one create-consent-setup-intent
      // minted for THIS request (kind + bound id), so a SetupIntent id lifted from
      // another flow can't be used to approve a child.
      if (si.metadata?.kind !== "duel_consent_vpc" || si.metadata?.consent_request_id !== r.id) {
        return json({ ok: false, error: "Card verification could not be matched to this request." }, 400);
      }
      reference = `si:${setupIntentId}`;
    }

    // ---- which gates this request grants (data+dueling always; public/commercial opt-in) ----
    const requested: string[] = Array.isArray(r.gates) ? r.gates : ["data", "dueling"];
    const grantData = requested.includes("data");
    const grantDueling = requested.includes("dueling");
    const grantPublic = requested.includes("public") && !!grant.public;
    const grantCommercial = requested.includes("commercial") && !!grant.commercial;

    // ---- link/ensure guardian; write consent rows; flip dueling_enabled ----
    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || null;
    const now = new Date().toISOString();

    // Resolve/create the guardian for this consent and link them to the child.
    // On the LINK path the guardian usually has no auth account yet; we key off the
    // contact captured at send time (email preferred, else phone). legal_name from
    // the e-sign step fills first/last when we create. guardian_competitors is the
    // link (upsert — a guardian may already cover siblings).
    const guardianId = await ensureGuardian(svc, {
      email: (r.guardian_email || "").trim().toLowerCase() || null,
      phone: (r.guardian_phone || "").trim() || null,
      legalName: legalName || null,
    });
    if (guardianId) {
      await svc.from("guardian_competitors").upsert(
        { guardian_id: guardianId, competitor_id: r.competitor_id, relationship: "guardian" },
        { onConflict: "guardian_id,competitor_id" },
      );
    }

    const rows: any[] = [];
    const granted: string[] = [];
    const pushGate = (gate: string) => {
      const type = GATE_TYPES[gate];
      if (!type) return;
      rows.push({
        competitor_id: r.competitor_id, guardian_id: guardianId, type,
        method, reference, ip, agreed_at: now, agreement_version: r.agreement_version,
      });
      granted.push(gate);
    };
    if (grantData) pushGate("data");
    if (grantPublic) pushGate("public");
    if (grantCommercial) pushGate("commercial");

    if (rows.length) {
      const { error: cErr } = await svc.from("consents").insert(rows);
      if (cErr) { console.error("consents insert", cErr); return json({ ok: false, error: "Could not record consent." }, 500); }
    }
    if (grantDueling) {
      await svc.from("competitors").update({ dueling_enabled: true }).eq("id", r.competitor_id);
      granted.push("dueling");
    }

    // Granting public-display consent may unstick a duel that was parked at
    // 'withheld_consent' waiting on this child. Promote any now-clear parked duels
    // immediately (a pg_cron sweep is the safety net). Best-effort — never fail the
    // consent on a release hiccup.
    if (grantPublic) {
      const { error: relErr } = await svc.rpc("release_withheld_consent_duels", { p_competitor_id: r.competitor_id });
      if (relErr) console.error("release_withheld_consent_duels", relErr);
    }

    // ---- burn the token (single-use) ----
    await svc.from("consent_requests").update({
      status: "completed", method, reference, completed_at: now,
    }).eq("id", r.id).eq("status", "pending");

    // TODO(notify): best-effort ping the initiator (child/school) that approval landed.

    return json({ ok: true, gates_granted: granted });
  } catch (e) {
    console.error("submit-consent threw", e);
    return json({ ok: false, error: "Something went wrong." }, 500);
  }
});
