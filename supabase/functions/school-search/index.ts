// =====================================================================
// EDGE FUNCTION: school-search
// Powers the Compete app's "Don't have your school code?" flow. A signed-in
// competitor searches for their school by name (+ optional city/state). We
// return matching ACTIVE schools (no codes). When they pick their school we
// reveal that school's join code AND email the school that someone wants to
// join their team (with a short league pitch).
//
// AUTH: Verify JWT = ON (signed-in competitors only).
// POST modes:
//   { name, city?, state? }                  -> { ok, registered, matches:[{id,name,city,state}] }
//   { school_id, competitor_id? }  (reveal)  -> { ok, school:{id,name,city,state}, join_code, notified }
// Deploy: supabase functions deploy school-search --project-ref oxzuavpyoetchwebdejp   (Verify JWT ON)
// =====================================================================

// deno-lint-ignore-file no-explicit-any
import { createClient } from "jsr:@supabase/supabase-js@2";
import { notifySchoolInterest } from "../_shared/notifySchoolInterest.ts";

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

const norm = (s: unknown) => String(s ?? "").toLowerCase().trim();
const cityOf = (a: any) => String(a?.city ?? "").trim();
const stateOf = (a: any) => String(a?.state ?? "").trim();
// lenient compare: CA≈California, exact, or either-contains
const soft = (a: string, b: string) => {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  return x === y || x.startsWith(y) || y.startsWith(x) || x.includes(y) || y.includes(x);
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);

  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!bearer) return json({ ok: false, error: "Sign in required." }, 401);
  const authClient = createClient(URL_, ANON, { global: { headers: { Authorization: "Bearer " + bearer } }, auth: { persistSession: false } });
  const { data: u } = await authClient.auth.getUser();
  if (!u?.user?.id) return json({ ok: false, error: "Invalid or expired session." }, 401);

  const svc = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  try {
    const body = await req.json().catch(() => ({}));

    // ---- Mode B: reveal a specific school's code + notify the school ----
    const schoolId = String(body.school_id || "").trim();
    if (schoolId) {
      const competitorId = String(body.competitor_id || "").trim() || undefined;
      const { data: school } = await svc
        .from("schools")
        .select("id, name, address, join_code, status")
        .eq("id", schoolId)
        .maybeSingle();
      const s = school as any;
      if (!s || s.status !== "active") return json({ ok: true, registered: false });
      // Best-effort heads-up to the school (never blocks the reveal).
      await notifySchoolInterest(svc, s.id, competitorId);
      return json({
        ok: true,
        registered: true,
        school: { id: s.id, name: s.name, city: cityOf(s.address), state: stateOf(s.address) },
        join_code: s.join_code || null,
        notified: true,
      });
    }

    // ---- Mode A: search by name (+ optional city/state) ----
    const name = String(body.name || "").trim();
    const city = String(body.city || "").trim();
    const state = String(body.state || "").trim();
    if (name.length < 2) return json({ ok: false, error: "Enter at least 2 letters of your school's name." }, 400);

    const like = "%" + name.replace(/[\\%_]/g, "\\$&") + "%";
    const { data: rows } = await svc
      .from("schools")
      .select("id, name, address, status")
      .eq("status", "active")
      .ilike("name", like)
      .limit(40);

    const candidates = (rows ?? []) as any[];
    if (candidates.length === 0) return json({ ok: true, registered: false, matches: [] });

    // Score by city/state match so the likely school ranks first; city/state are
    // soft filters (never hide a name match — avoids false "not registered").
    const scored = candidates
      .map((r) => {
        const c = cityOf(r.address), st = stateOf(r.address);
        let score = 0;
        if (norm(r.name) === norm(name)) score += 4;
        if (city && soft(city, c)) score += 2;
        if (state && soft(state, st)) score += 1;
        return { id: r.id, name: r.name, city: c, state: st, score };
      })
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
      .slice(0, 10)
      .map(({ score: _s, ...rest }) => rest);

    return json({ ok: true, registered: true, matches: scored });
  } catch (e: any) {
    console.error("school-search error:", e?.message || e);
    return json({ ok: false, error: e?.message || "server_error" }, 500);
  }
});
