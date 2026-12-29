// =====================================================================
// EDGE FUNCTION: get-consent-request   (Duel guardian consent-link flow — Path B)
// SCAFFOLD — pending COUNSEL sign-off. Design: docs/DUEL-GUARDIAN-CONSENT-FLOW.md §7.
//
// Read-only lookup for the web consent page. Resolves a request by the token's
// sha-256 hash and returns the MASKED child (first name + last initial), school,
// requested gates, and the versioned release copy. Does NOT burn the token
// (so an email scanner that GETs the link can't invalidate it) and leaks no
// surname / DOB / contact.
//
// POST { token } -> { ok, request: { child_name, school, gates[], agreement_version, status } }
//                 | { ok:false, error } on invalid/expired/completed/revoked.
//
// Deploy: name = get-consent-request, Verify JWT OFF (public page fetch).
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DUEL_CONSENT_ENABLED.
// =====================================================================

// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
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

  const svc = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  try {
    const { token } = await req.json().catch(() => ({} as any));
    if (!token || typeof token !== "string") return json({ ok: false, error: "This link is invalid." }, 400);

    const hash = await sha256hex(token.trim());
    const { data: rq } = await svc.from("consent_requests")
      .select("id, competitor_id, gates, status, expires_at, agreement_version")
      .eq("token_hash", hash).maybeSingle();

    if (!rq) return json({ ok: false, error: "This link is invalid." }, 404);
    const r = rq as any;
    if (r.status === "completed") return json({ ok: false, error: "This approval is already complete." }, 410);
    if (r.status === "revoked")   return json({ ok: false, error: "This request was withdrawn." }, 410);
    if (r.status === "expired" || new Date(r.expires_at) < new Date()) {
      return json({ ok: false, error: "This link has expired — please ask for a new one." }, 410);
    }

    // Masked child + school only. No surname, DOB, or contact echoed back.
    const { data: comp } = await svc.from("competitors")
      .select("first_name, last_name, school_id").eq("id", r.competitor_id).maybeSingle();
    if (!comp) return json({ ok: false, error: "This link is invalid." }, 404);
    let school = "";
    if ((comp as any).school_id) {
      const { data: s } = await svc.from("schools").select("name").eq("id", (comp as any).school_id).maybeSingle();
      school = (s as any)?.name || "";
    }
    const childName = `${(comp as any).first_name} ${String((comp as any).last_name || "").slice(0, 1)}.`.trim();

    return json({
      ok: true,
      request: {
        child_name: childName,
        school,
        gates: r.gates,
        agreement_version: r.agreement_version,
        status: r.status,
      },
    });
  } catch (e) {
    console.error("get-consent-request threw", e);
    return json({ ok: false, error: "Something went wrong." }, 500);
  }
});
