// =====================================================================
// EDGE FUNCTION: resolve-duel-report  (Mission Control — duel moderation)
// Staff review queue for reported duels (incl. the "wrong_password" quorum).
//   action=list            -> flagged (under_review) duels + reporters (competitor
//                             AND spectator/voter identities) + videos + SLA.
//   action=sla             -> queue SLA numbers only (open, oldest age, overdue>24h).
//   action=uphold          -> disqualify: NO-CONTEST + removed (no rating change),
//                             reports->upheld, eject offender, NOTIFY both players,
//                             AUDIT. (App Store 1.2.)
//   action=dismiss         -> back to voting (moderation ok), reports->dismissed, AUDIT.
//   action=restore_penalize-> dismiss AND strike the reporters (false-report ladder), AUDIT.
//   action=appeals         -> list pending duel_appeals (+ duel/appellant names).
//   action=resolve_appeal  -> {appeal_id, accept, note}: accept restores the duel +
//                             notifies; reject notifies; both AUDIT.
// AUTH: Verify JWT = ON. NMAO staff only; RBAC: moderation:view to read, :full to act.
// Deploy: supabase functions deploy resolve-duel-report --project-ref oxzuavpyoetchwebdejp
// =====================================================================
// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);

  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!bearer) return json({ ok: false, error: "Sign in required." }, 401);
  const svc = createClient(URL_, SERVICE, { auth: { persistSession: false } });
  const authClient = createClient(URL_, ANON, { global: { headers: { Authorization: "Bearer " + bearer } }, auth: { persistSession: false } });
  const { data: u } = await authClient.auth.getUser();
  const uid = u?.user?.id;
  if (!uid) return json({ ok: false, error: "Invalid or expired session." }, 401);
  const { data: staff } = await svc.from("staff").select("id").eq("auth_user_id", uid).maybeSingle();
  if (!staff) return json({ ok: false, error: "Not authorized — NMAO staff only." }, 403);
  // RBAC: any moderation grant can view the queue; acting needs full.
  const { data: _modView } = await svc.rpc("staff_can_uid", { p_uid: uid, p_slice: "moderation", p_level: "view" });
  if (!_modView) return json({ ok: false, error: "Not authorized for moderation." }, 403);
  const canModerate = async () => {
    const { data } = await svc.rpc("staff_can_uid", { p_uid: uid, p_slice: "moderation", p_level: "full" });
    return data === true;
  };

  // --- shared helpers -------------------------------------------------
  const audit = async (action: string, detail: any, duelId?: string | null, appealId?: string | null) => {
    await svc.from("moderation_actions").insert({
      duel_id: duelId ?? null, appeal_id: appealId ?? null, actor_auth_user_id: uid, action, detail,
    });
  };
  const notifyParticipants = async (duelId: string, type: string, title: string, body: string, data: any) => {
    const { data: d } = await svc.from("duels").select("challenger_id, opponent_id").eq("id", duelId).maybeSingle();
    if (!d) return;
    const rows = [(d as any).challenger_id, (d as any).opponent_id].filter(Boolean)
      .map((cid: string) => ({ competitor_id: cid, type, title, body, data }));
    if (rows.length) await svc.from("notifications").insert(rows); // service role; account/safety notice bypasses prefs
  };
  // SLA: open under_review duels, age of oldest still-pending report, overdue (>24h) count.
  const slaNumbers = async () => {
    const DAY = 86400000;
    const { count: openDuels } = await svc.from("duels").select("id", { count: "exact", head: true }).eq("moderation_status", "under_review");
    const { data: pend } = await svc.from("duel_reports").select("created_at").eq("status", "pending").order("created_at", { ascending: true }).limit(500);
    const rows = (pend || []) as any[];
    const now = Date.now();
    const oldest = rows.length ? Math.floor((now - new Date(rows[0].created_at).getTime()) / 1000) : 0;
    const overdue = rows.filter((r) => now - new Date(r.created_at).getTime() > DAY).length;
    return { open_duels: openDuels ?? 0, oldest_open_age_seconds: oldest, overdue_count: overdue, sla_hours: 24 };
  };

  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "list");
    const now = new Date().toISOString();

    if (action === "sla") return json({ ok: true, sla: await slaNumbers() });

    if (action === "list") {
      const { data: duels } = await svc.from("duels")
        .select("id, type, status, moderation_status, challenger_id, opponent_id, challenger_video, opponent_video, closes_vote_at")
        .eq("moderation_status", "under_review").order("closes_vote_at", { ascending: true }).limit(100);
      const rows = (duels || []) as any[];
      if (!rows.length) return json({ ok: true, duels: [], sla: await slaNumbers() });

      const ids = rows.map((d) => d.id);
      const compIds = [...new Set(rows.flatMap((d) => [d.challenger_id, d.opponent_id]).filter(Boolean))];
      const { data: reports } = await svc.from("duel_reports")
        .select("duel_id, target, reason, created_at, reporter_competitor_id, reporter_voter_id")
        .in("duel_id", ids).eq("status", "pending");
      // Resolve reporter display names for BOTH competitor- and voter-identified reports.
      const voterIds = [...new Set((reports || []).map((r: any) => r.reporter_voter_id).filter(Boolean))];
      const { data: voters } = voterIds.length
        ? await svc.from("voters").select("id, competitor_id, report_strikes").in("id", voterIds)
        : { data: [] as any[] } as any;
      const voterComp: Record<string, string | null> = {};
      const voterStrikes: Record<string, number> = {};
      for (const v of (voters || []) as any[]) { voterComp[v.id] = v.competitor_id; voterStrikes[v.id] = v.report_strikes ?? 0; }
      const allCompIds = [...new Set([...compIds, ...Object.values(voterComp).filter(Boolean) as string[]])];
      const { data: comps } = await svc.from("competitors").select("id, first_name, last_name").in("id", allCompIds);
      const nameOf: Record<string, string> = {};
      for (const c of (comps || []) as any[]) nameOf[c.id] = `${c.first_name} ${c.last_name}`.trim();

      const byDuel: Record<string, any[]> = {};
      for (const r of (reports || []) as any[]) {
        let who = "—"; let strikes = 0;
        if (r.reporter_competitor_id) who = nameOf[r.reporter_competitor_id] || "Competitor";
        else if (r.reporter_voter_id) {
          const cid = voterComp[r.reporter_voter_id];
          who = cid ? nameOf[cid] || "Competitor" : "Spectator";
          strikes = voterStrikes[r.reporter_voter_id] || 0;
        }
        (byDuel[r.duel_id] ||= []).push({ reason: r.reason, target: r.target, reporter: who, reporter_strikes: strikes, at: r.created_at });
      }
      const nowMs = Date.now();
      const out = rows.map((d) => {
        const reps = byDuel[d.id] || [];
        const pw = reps.filter((x) => x.reason === "wrong_password").length;
        const oldest = reps.length ? Math.min(...reps.map((x) => new Date(x.at).getTime())) : nowMs;
        return {
          duel_id: d.id, type: d.type, status: d.status,
          challenger: nameOf[d.challenger_id] || "?", opponent: nameOf[d.opponent_id] || "?",
          challenger_video: d.challenger_video, opponent_video: d.opponent_video,
          reports: reps, wrong_password_count: pw,
          oldest_report_age_hours: Math.floor((nowMs - oldest) / 3600000),
          overdue: nowMs - oldest > 86400000,
        };
      });
      return json({ ok: true, duels: out, sla: await slaNumbers() });
    }

    if (action === "appeals") {
      const { data: aps } = await svc.from("duel_appeals")
        .select("id, duel_id, competitor_id, note, created_at")
        .eq("status", "pending").order("created_at", { ascending: true }).limit(100);
      const rows = (aps || []) as any[];
      if (!rows.length) return json({ ok: true, appeals: [] });
      const duelIds = [...new Set(rows.map((a) => a.duel_id))];
      const { data: duels } = await svc.from("duels").select("id, challenger_id, opponent_id, moderation_status, status").in("id", duelIds);
      const dMap: Record<string, any> = {}; for (const d of (duels || []) as any[]) dMap[d.id] = d;
      const compIds = [...new Set(rows.map((a) => a.competitor_id).filter(Boolean))];
      const { data: comps } = await svc.from("competitors").select("id, first_name, last_name").in("id", compIds);
      const nameOf: Record<string, string> = {}; for (const c of (comps || []) as any[]) nameOf[c.id] = `${c.first_name} ${c.last_name}`.trim();
      const out = rows.map((a) => ({
        appeal_id: a.id, duel_id: a.duel_id, appellant: nameOf[a.competitor_id] || "Competitor",
        note: a.note, at: a.created_at, duel_moderation: dMap[a.duel_id]?.moderation_status, duel_status: dMap[a.duel_id]?.status,
      }));
      return json({ ok: true, appeals: out });
    }

    if (action === "resolve_appeal") {
      if (!(await canModerate())) return json({ ok: false, error: "Resolving appeals requires the full moderation role." }, 403);
      const appealId = String(body.appeal_id || "").trim();
      if (!appealId) return json({ ok: false, error: "appeal_id required." }, 400);
      const accept = body.accept === true;
      const note = String(body.note || "").trim() || null;
      const { data: ap } = await svc.from("duel_appeals").select("id, duel_id, competitor_id, status").eq("id", appealId).maybeSingle();
      if (!ap) return json({ ok: false, error: "Appeal not found." }, 404);
      if ((ap as any).status !== "pending") return json({ ok: false, error: "Appeal already resolved." }, 409);
      const duelId = (ap as any).duel_id;
      await svc.from("duel_appeals").update({ status: accept ? "accepted" : "rejected", resolved_by: uid, resolved_at: now, resolution_note: note }).eq("id", appealId);
      if (accept) {
        // restore the duel to visible + dismiss any lingering reports
        await svc.from("duels").update({ moderation_status: "ok", updated_at: now }).eq("id", duelId);
        await svc.from("duel_reports").update({ status: "dismissed", resolved_by: uid, resolved_at: now }).eq("duel_id", duelId).eq("status", "pending");
        await svc.from("notifications").insert({ competitor_id: (ap as any).competitor_id, type: "duel_appeal_result",
          title: "Your appeal was approved", body: "We've reviewed your duel and restored it." + (note ? ` Note: ${note}` : ""), data: { duel_id: duelId, result: "accepted" } });
      } else {
        await svc.from("notifications").insert({ competitor_id: (ap as any).competitor_id, type: "duel_appeal_result",
          title: "Your appeal was reviewed", body: "After review, the moderation decision stands." + (note ? ` Note: ${note}` : ""), data: { duel_id: duelId, result: "rejected" } });
      }
      await audit(accept ? "appeal_accept" : "appeal_reject", { note }, duelId, appealId);
      return json({ ok: true, result: accept ? "accepted" : "rejected" });
    }

    const duelId = String(body.duel_id || "").trim();
    if (!duelId) return json({ ok: false, error: "duel_id required." }, 400);

    if (action === "uphold") {
      if (!(await canModerate())) return json({ ok: false, error: "Triage only — resolving reports requires the Tournament role." }, 403);
      const { data: d } = await svc.from("duels").select("challenger_id, opponent_id").eq("id", duelId).maybeSingle();
      const { data: reps } = await svc.from("duel_reports").select("target").eq("duel_id", duelId).eq("status", "pending");
      const tally: Record<string, number> = {};
      for (const r of (reps || []) as any[]) tally[r.target] = (tally[r.target] || 0) + 1;
      const side = Object.entries(tally).sort((a, b) => b[1] - a[1])[0]?.[0];
      let offender: string | null = body.ban_competitor_id ? String(body.ban_competitor_id) : null;
      if (!offender && d) offender = side === "opponent" ? (d as any).opponent_id : side === "challenger" ? (d as any).challenger_id : null;

      await svc.from("duels").update({
        status: "no_contest", result: "no_contest", winner_id: null,
        moderation_status: "removed", resolved_at: now, updated_at: now,
      }).eq("id", duelId);
      await svc.from("duel_reports").update({ status: "upheld", resolved_by: uid, resolved_at: now })
        .eq("duel_id", duelId).eq("status", "pending");

      let ejected: string | null = null;
      if (offender) {
        await svc.from("competitors").update({ status: "banned", banned_at: now, banned_reason: "Objectionable content — upheld report" }).eq("id", offender);
        ejected = offender;
      }
      // C) removal notice to both participants (with the appeal path) + E) audit
      await notifyParticipants(duelId, "duel_removed", "Your duel was removed",
        "A reported duel you were in was removed after staff review and recorded as a no-contest. If you believe this was a mistake, you can appeal from the duel.",
        { duel_id: duelId, appeal: true });
      await audit("remove", { offender, reason: "upheld report" }, duelId);
      return json({ ok: true, result: "no_contest", ejected });
    }

    if (action === "dismiss" || action === "restore_penalize") {
      if (!(await canModerate())) return json({ ok: false, error: "Triage only — resolving reports requires the Tournament role." }, 403);
      let penalized = 0;
      if (action === "restore_penalize") {
        const { data: n } = await svc.rpc("admin_penalize_duel_reporters", { p_duel_id: duelId });
        penalized = Number(n) || 0;
      }
      await svc.from("duels").update({ moderation_status: "ok", updated_at: now })
        .eq("id", duelId).eq("moderation_status", "under_review");
      await svc.from("duel_reports").update({ status: "dismissed", resolved_by: uid, resolved_at: now })
        .eq("duel_id", duelId).eq("status", "pending");
      await audit(action === "restore_penalize" ? "penalize_reporters" : "dismiss", { penalized }, duelId);
      return json({ ok: true, result: "voting", penalized });
    }

    return json({ ok: false, error: "unknown action" }, 400);
  } catch (e: any) {
    return json({ ok: false, error: e?.message || "Failed." }, 500);
  }
});
