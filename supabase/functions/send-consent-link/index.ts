// =====================================================================
// EDGE FUNCTION: send-consent-link   (Duel guardian consent-link flow — Path B)
// SCAFFOLD — pending COUNSEL sign-off. Design: docs/DUEL-GUARDIAN-CONSENT-FLOW.md §7.
//
// Creates a pending consent_requests row for a child and emails/SMSes the
// GUARDIAN a scanner-safe tokened link. The raw token appears ONLY in the link;
// we store its sha-256 hash. Mirrors send-school-setup-link (token + Resend +
// generic responses that never reveal whether a child/guardian exists).
//
// MODES:
//   child-initiated : Verify JWT ON. Caller must own/link the competitor.
//   school/staff    : service-role key in Authorization header (courier role).
//
// POST {
//   competitor_id, guardian_email?, guardian_phone?,
//   gates?: string[]            // default ['data','dueling']
// } -> { ok }                   // always generic
//
// SAFETY: env-gated OFF until counsel approves (DUEL_CONSENT_ENABLED=1).
// Deploy: name = send-consent-link, Verify JWT ON (child path); the service-role
// branch is gated by the key check. Preserve verify_jwt on redeploy.
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, RESEND_API_KEY,
//      EMAIL_FROM, CONSENT_URL (default https://consent.nmao.us), DUEL_CONSENT_ENABLED.
// =====================================================================

// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const RESEND = Deno.env.get("RESEND_API_KEY");
const FROM = Deno.env.get("EMAIL_FROM") || "NMAO <noreply@nmao.us>";
const CONSENT = (Deno.env.get("CONSENT_URL") || "https://consent.nmao.us").replace(/\/$/, "");
const ENABLED = Deno.env.get("DUEL_CONSENT_ENABLED") === "1";
const AGREEMENT_VERSION = "2026-12-08";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const GENERIC = { ok: true }; // never reveal existence

// Opaque token + its sha-256 hex (store the hash, mail the raw token).
async function mintToken(): Promise<{ raw: string; hash: string }> {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const raw = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  const hash = await sha256hex(raw);
  return { raw, hash };
}
async function sha256hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const esc = (s: unknown) => String(s ?? "").replace(/[<>&]/g, "");

async function emailGuardian(to: string, childName: string, school: string, link: string): Promise<boolean> {
  if (!RESEND || !link) return false;
  try {
    const html =
      `<div style="font-family:Arial,Helvetica,sans-serif;max-width:520px;margin:auto;color:#222">` +
      `<h2 style="margin:0 0 10px">A parent/guardian approval is needed</h2>` +
      `<p><b>${esc(childName)}</b>${school ? ` at <b>${esc(school)}</b>` : ""} would like to take part in NMAO Duel.</p>` +
      `<p>As the parent or legal guardian, please review what this involves and approve (or decline). Nothing about your child is shown publicly until you approve.</p>` +
      `<p><a href="${link}" style="display:inline-block;background:#C89B3C;color:#141210;font-weight:bold;text-decoration:none;padding:12px 24px;border-radius:10px">Review &amp; decide</a></p>` +
      `<p style="color:#888;font-size:12px;word-break:break-all;overflow-wrap:anywhere">Or paste this into your browser:<br>${link}</p>` +
      `<p style="color:#888;font-size:12px">This link is single-use and expires soon. Questions? support@nmao.us</p>` +
      `</div>`;
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to, subject: "Approval needed for your child on NMAO Duel", html }),
    });
    if (!r.ok) console.error("consent email failed", r.status, await r.text().catch(() => ""));
    return r.ok;
  } catch (e: any) { console.error("consent email threw", e?.message || e); return false; }
}

// TODO(sms): add an SMS channel (provider TBD — see flow doc §11 decision 2).
async function smsGuardian(_phone: string, _link: string): Promise<boolean> { return false; }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);

  // Hard gate: this flow grants real COPPA consent — stays off until counsel signs off.
  if (!ENABLED) return json({ ok: false, error: "Consent flow is not enabled yet." }, 501);

  const svc = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  try {
    const body = await req.json().catch(() => ({} as any));
    const competitorId = String(body.competitor_id || "").trim();
    const gEmail = String(body.guardian_email || "").trim().toLowerCase() || null;
    const gPhone = String(body.guardian_phone || "").trim() || null;
    const gates: string[] = Array.isArray(body.gates) && body.gates.length
      ? body.gates.map((s: any) => String(s)) : ["data", "dueling"];
    if (!competitorId) return json({ ok: false, error: "competitor_id required" }, 400);
    if (!gEmail && !gPhone) return json({ ok: false, error: "A guardian email or phone is required." }, 400);
    if (gEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(gEmail)) return json({ ok: false, error: "Valid guardian email required." }, 400);

    // ---- authorize the initiator ----
    const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    let initiatedBy: "child" | "school" | "staff" = "child";
    if (bearer === SERVICE) {
      initiatedBy = "staff"; // school/staff courier mode (model doc §6C)
    } else if (bearer) {
      // child-initiated: the signed-in session must own/link this competitor.
      const authClient = createClient(URL_, ANON, { global: { headers: { Authorization: "Bearer " + bearer } }, auth: { persistSession: false } });
      const { data: u } = await authClient.auth.getUser();
      if (!u?.user?.id) return json({ ok: false, error: "Sign in required." }, 401);
      const uid = u.user.id;
      // Authorize: the competitor must BELONG to the caller (self-serve child) or be
      // linked to them as a guardian. Without this, a signed-in user could trigger a
      // consent email that leaks another child's masked name/school to an address
      // they control. Fails closed.
      const { data: owned } = await svc.from("competitors").select("auth_user_id").eq("id", competitorId).maybeSingle();
      let allowed = !!owned && (owned as any).auth_user_id === uid;
      if (!allowed) {
        const { data: g } = await svc.from("guardians").select("id").eq("auth_user_id", uid).maybeSingle();
        if (g) {
          const { data: gc } = await svc.from("guardian_competitors")
            .select("competitor_id").eq("guardian_id", (g as any).id).eq("competitor_id", competitorId).maybeSingle();
          allowed = !!gc;
        }
      }
      if (!allowed) return json({ ok: false, error: "Not allowed." }, 403);
      initiatedBy = "child";
    } else {
      return json({ ok: false, error: "Sign in required." }, 401);
    }

    // ---- resolve child (masked) — also proves it exists before we mail anyone ----
    const { data: comp } = await svc.from("competitors")
      .select("id, first_name, last_name, dob, school_id, status").eq("id", competitorId).maybeSingle();
    if (!comp) return json(GENERIC); // generic: never reveal non-existence
    let schoolName = "";
    if ((comp as any).school_id) {
      const { data: s } = await svc.from("schools").select("name").eq("id", (comp as any).school_id).maybeSingle();
      schoolName = (s as any)?.name || "";
    }
    const childName = `${(comp as any).first_name} ${String((comp as any).last_name || "").slice(0, 1)}.`.trim();

    // ---- supersede any prior pending request for this competitor, then insert ----
    await svc.from("consent_requests").update({ status: "expired" })
      .eq("competitor_id", competitorId).eq("status", "pending");

    const { raw, hash } = await mintToken();
    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || null;
    const { error: insErr } = await svc.from("consent_requests").insert({
      competitor_id: competitorId, guardian_email: gEmail, guardian_phone: gPhone,
      gates, token_hash: hash, initiated_by: initiatedBy, agreement_version: AGREEMENT_VERSION, ip,
    });
    if (insErr) { console.error("consent_requests insert", insErr); return json(GENERIC); }

    // ---- deliver the link (raw token only here) ----
    const link = `${CONSENT}/c?token=${encodeURIComponent(raw)}`;
    if (gEmail) await emailGuardian(gEmail, childName, schoolName, link);
    if (gPhone) await smsGuardian(gPhone, link);

    return json(GENERIC);
  } catch (e) {
    console.error("send-consent-link threw", e);
    return json(GENERIC); // stay generic even on error
  }
});
