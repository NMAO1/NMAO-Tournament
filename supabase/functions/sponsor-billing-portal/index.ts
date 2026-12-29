// =====================================================================
// EDGE FUNCTION: sponsor-billing-portal  (SPONSOR — authenticates the caller)
// Opens a Stripe Billing Portal session for the SIGNED-IN sponsor so they can
// manage their own subscription / payment method / invoices from the self-serve
// portal (web/app/sponsor/portal). The sponsor is resolved from the caller's
// JWT (sponsors.auth_user_id), never from a client-supplied id — so a sponsor
// can only ever reach their own billing.
// POST { origin? }  ->  { ok, url }
// Requires: STRIPE_SECRET_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
//           SUPABASE_ANON_KEY, SITE_URL (fallback origin).
// =====================================================================
import Stripe from "npm:stripe@16";
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);

  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  if (!stripeKey) return json({ ok: false, error: "Billing not configured." }, 500);

  // Resolve the signed-in sponsor from their own JWT (never a client id).
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!bearer) return json({ ok: false, error: "Sign in required." }, 401);
  const svc = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const authClient = createClient(URL_, ANON, {
    global: { headers: { Authorization: "Bearer " + bearer } },
    auth: { persistSession: false },
  });
  const { data: u } = await authClient.auth.getUser();
  if (!u?.user?.id) return json({ ok: false, error: "Invalid session." }, 401);

  try {
    const { data: sponsor } = await svc
      .from("sponsors")
      .select("id, company_name, stripe_customer_id")
      .eq("auth_user_id", u.user.id)
      .maybeSingle();

    if (!sponsor) {
      return json({ ok: false, error: "No sponsor account is linked to this login yet." }, 403);
    }
    if (!sponsor.stripe_customer_id) {
      return json({ ok: false, error: "No billing on file yet — your subscription hasn't been set up. Contact support@nmao.us." }, 400);
    }

    const b = await req.json().catch(() => ({}));
    const origin = (typeof b.origin === "string" && /^https?:\/\//.test(b.origin))
      ? b.origin.replace(/\/$/, "")
      : (Deno.env.get("SITE_URL") || "").replace(/\/$/, "");
    const return_url = (origin || "https://nmao.us") + "/sponsor/portal";

    const stripe = new Stripe(stripeKey, { httpClient: Stripe.createFetchHttpClient() });
    const session = await stripe.billingPortal.sessions.create({
      customer: sponsor.stripe_customer_id,
      return_url,
    });

    return json({ ok: true, url: session.url });
  } catch (e) {
    return json({ ok: false, error: (e as Error).message || "Could not open billing." }, 500);
  }
});
