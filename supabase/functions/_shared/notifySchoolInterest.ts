// =====================================================================
// Shared: notify a school that a competitor searched for them in the NMAO
// Compete app and wants to join their team. Unlike notifyOwnerJoin (fired
// when a code is actually entered), this fires from the "Don't have your
// code?" school search — the competitor found the school and is being handed
// the join code, and the school gets a heads-up PLUS a short league pitch
// (what the Championship League is + features/functions/benefits), so an
// under-engaged school is re-sold on activating.
//
// Best-effort via the project Resend pattern (same shape as notifyOwnerJoin).
// NEVER throws. Honors schools.notify_join_requests (owner mute toggle) and
// only sends when a contact email exists.
// =====================================================================
// deno-lint-ignore-file no-explicit-any
import { SupabaseClient } from "jsr:@supabase/supabase-js@2";

const RESEND = Deno.env.get("RESEND_API_KEY");
const FROM = Deno.env.get("EMAIL_FROM") || "NMAO Tournament <noreply@nmao.us>";
const PORTAL = "https://school.nmao.us/school";
const LEAGUE = "https://nmao.us/league/";

const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function notifySchoolInterest(
  svc: SupabaseClient,
  schoolId: string,
  competitorId?: string,
): Promise<void> {
  try {
    if (!RESEND) return; // email not configured in this environment
    const { data: school } = await svc
      .from("schools")
      .select("name, contact_email, contact_name, notify_join_requests")
      .eq("id", schoolId)
      .maybeSingle();
    if (!school) return;
    const s = school as any;
    if (s.notify_join_requests === false) return; // owner muted these alerts
    if (!s.contact_email) return; // nowhere to send

    let who = "A martial artist";
    if (competitorId) {
      const { data: comp } = await svc
        .from("competitors")
        .select("first_name, last_name")
        .eq("id", competitorId)
        .maybeSingle();
      const c = (comp ?? {}) as any;
      who = `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || who;
    }
    const schoolName = s.name || "your school";
    const subject = `${who} wants to compete for ${schoolName} — NMAO Championship League`;

    const html =
      `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:560px;margin:0 auto;color:#1b1b1b">` +
      `<h2 style="margin:0 0 10px;font-size:20px">${esc(who)} wants to join your team</h2>` +
      `<p style="font-size:15px;line-height:1.5"><b>${esc(who)}</b> looked up <b>${esc(schoolName)}</b> in the NMAO Compete app to enter the ` +
      `<b>Championship Tournament League</b> with your school. Approve them in your School Portal and they're in.</p>` +
      `<p style="margin:18px 0"><a href="${PORTAL}" style="background:#E6B93F;color:#141210;font-weight:700;text-decoration:none;border-radius:8px;padding:11px 20px;display:inline-block">Review &amp; approve →</a></p>` +

      `<div style="border-top:1px solid #e6e6e6;margin:22px 0 14px"></div>` +
      `<h3 style="margin:0 0 8px;font-size:16px">What is the NMAO Championship League?</h3>` +
      `<p style="font-size:14px;line-height:1.5;color:#444">A <b>nine-round national season</b> your students compete in without leaving the dojo — ` +
      `they film an entry, submit it in the Compete app, and certified judges score every round. It keeps students motivated month after ` +
      `month and brings revenue back to your school for doing what you already do.</p>` +
      `<ul style="font-size:14px;line-height:1.6;color:#333;padding-left:18px;margin:10px 0">` +
      `<li>Monthly tournaments in <b>forms &amp; weapons</b> + <b>head-to-head dueling</b>, leaderboards, 100+ badges and a collectible 9-piece medallion</li>` +
      `<li>Builds to a <b>grand finale with over $10,000 in prizes</b></li>` +
      `<li><b>$0 to join</b>, no contracts — <b>up to 40% of entry fees come back to your school</b> every month</li>` +
      `<li>Run your own <b>in-house tournaments</b> anytime, with a school portal, roster and physical awards shipped to your dojo</li>` +
      `<li><b>Guardian-managed &amp; COPPA-safe</b> for younger students</li>` +
      `</ul>` +
      `<p style="margin:16px 0"><a href="${LEAGUE}" style="color:#9a6b00;font-weight:600;text-decoration:none">See everything the league offers →</a></p>` +

      `<p style="color:#888;font-size:12px;line-height:1.5;margin-top:20px">You're getting this because a competitor searched for your school in NMAO Compete. ` +
      `Turn these alerts off in School Portal → Settings → “Email me about new join requests”.</p>` +
      `</div>`;

    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: s.contact_email, subject, html }),
    });
    if (!r.ok) console.error("school interest email failed", r.status, await r.text().catch(() => ""));
  } catch (e) {
    console.error("school interest notify threw", (e as Error).message);
  }
}
