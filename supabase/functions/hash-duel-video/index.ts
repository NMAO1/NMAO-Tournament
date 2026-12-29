// EDGE FUNCTION: hash-duel-video  (duel video dedup — Phase 1, exact SHA-256)
// -----------------------------------------------------------------------------
// Drains pending `duel_video_hashes` rows: streams each object from the private
// entry-videos bucket, computes a SHA-256 over the byte stream (never buffering
// the whole file — videos run up to 500 MB), and calls record_duel_video_hash,
// which stores the digest, detects an exact re-use on another duel, and on a hit
// flags the duel for moderation (moderation_status→under_review + a system
// duel_report). Detection FLAGS; a human decides. Scope: docs/DUEL-VIDEO-DEDUP-SCOPE.md
//
// AUTH: x-cron-secret == CRON_SECRET. verify_jwt = false (called by pg_cron).
// Body (optional): { "duel_id": "<uuid>", "limit": <int, default 10> }
import { createClient } from "jsr:@supabase/supabase-js@2";
import { crypto } from "jsr:@std/crypto";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const toKey = (v: unknown) => v ? String(v).replace(/^.*\/entry-videos\//, "").split("?")[0] : null;
const toHex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
const MAX_ATTEMPTS = 5;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "POST only" }, 405);

  const cronSecret = Deno.env.get("CRON_SECRET");
  if (!cronSecret || req.headers.get("x-cron-secret") !== cronSecret) {
    return json({ ok: false, error: "unauthorized" }, 401);
  }

  const body = await req.json().catch(() => ({}));
  const duelId = typeof body?.duel_id === "string" ? body.duel_id : null;
  const limit = Math.min(50, Math.max(1, Number(body?.limit) || 10));
  const svc = createClient(URL_, SERVICE, { auth: { persistSession: false } });

  let q = svc.from("duel_video_hashes")
    .select("id, duel_id, side, storage_path, attempts")
    .in("status", ["pending", "failed"])
    .lt("attempts", MAX_ATTEMPTS)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (duelId) q = q.eq("duel_id", duelId);

  const { data: rows, error } = await q;
  if (error) return json({ ok: false, error: error.message }, 500);
  if (!rows?.length) return json({ ok: true, processed: 0, matches: 0, failed: 0 });

  let processed = 0, matches = 0, failed = 0;
  for (const r of rows as any[]) {
    try {
      const key = toKey(r.storage_path);
      if (!key) throw new Error("empty storage path");

      const { data: signed, error: suErr } = await svc.storage.from("entry-videos").createSignedUrl(key, 120);
      if (suErr || !signed?.signedUrl) throw new Error("sign url: " + (suErr?.message ?? "none"));

      const resp = await fetch(signed.signedUrl);
      if (!resp.ok || !resp.body) throw new Error("fetch object: HTTP " + resp.status);

      // Streamed digest — @std/crypto accepts the ReadableStream, so the whole
      // file never lands in memory at once.
      const digest = await crypto.subtle.digest("SHA-256", resp.body as ReadableStream<Uint8Array>);
      const sha = toHex(digest);
      const bytes = Number(resp.headers.get("content-length")) || null;

      const { data: rec, error: recErr } = await svc.rpc("record_duel_video_hash", {
        p_hash_id: r.id, p_sha256: sha, p_bytes: bytes,
      });
      if (recErr) throw new Error("record: " + recErr.message);
      processed++;
      if ((rec as any)?.match) matches++;
    } catch (e) {
      failed++;
      await svc.from("duel_video_hashes").update({
        status: "failed", attempts: (r.attempts ?? 0) + 1, last_error: String((e as Error).message).slice(0, 300),
      }).eq("id", r.id);
      console.error("hash-duel-video failed for", r.id, e);
    }
  }
  return json({ ok: true, processed, matches, failed });
});
