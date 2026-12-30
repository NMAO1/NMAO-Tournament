import { supabase } from "./supabase";
import type { SponsorFrame } from "./frames";

// Thin wrappers over the SAME dueling RPCs the Compete app uses (the engine is
// shared — see app/lib/duel.ts). Skeleton surface only; extend as screens grow.

export type QueueDuel = {
  duel_id: string;
  duel_type: string;
  vote_count: number;
  challenger_id: string; challenger_name: string; challenger_school: string; challenger_video: string | null;
  opponent_id: string; opponent_name: string; opponent_school: string; opponent_video: string | null;
  // Equipped sponsor frames, merged in client-side (see lib/frames.ts). Optional
  // so the mock/teaser feed and un-enriched callers stay valid.
  challengerFrame?: SponsorFrame | null;
  opponentFrame?: SponsorFrame | null;
};
export type Choice = "challenger" | "opponent";

// The Arena feed — duels open for voting (excludes the viewer's own).
export async function voteQueue(competitorId: string, search = "", limit = 20): Promise<QueueDuel[]> {
  const { data, error } = await supabase.rpc("duel_vote_queue", {
    p_competitor_id: competitorId, p_limit: limit, p_search: search || null,
  });
  if (error) { console.warn("voteQueue", error.message); return []; }
  return (data ?? []) as QueueDuel[];
}

// Spectator vote feed — open duels for a signed-in VOTER (no competitor needed).
// Videos are NULL for now (COPPA: minor clips gated on consent + storage policy).
export async function spectatorQueue(search = "", limit = 20): Promise<QueueDuel[]> {
  const { data, error } = await supabase.rpc("duel_spectator_queue", {
    p_limit: limit, p_search: search || null,
  });
  if (error) { console.warn("spectatorQueue", error.message); return []; }
  return (data ?? []) as QueueDuel[];
}

// Cast a vote as a VOTER (spectator or competitor). The watch-to-vote gate and,
// for spectators, the confirmed-email requirement are enforced server-side in
// cast_duel_vote_as_voter. Resolves/creates the caller's voter on first vote.
export async function castVoteAsVoter(duelId: string, choice: Choice, watchedSeconds: number): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("cast_duel_vote_as_voter", {
    p_duel_id: duelId, p_choice: choice, p_watched_seconds: watchedSeconds,
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

// Competitor-scoped vote (legacy path, still used by Compete). The real column is
// p_voter_competitor_id. Prefer castVoteAsVoter for the voter-first Duel app.
export async function castVote(duelId: string, competitorId: string, choice: Choice, watchedSeconds: number): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("cast_duel_vote", {
    p_duel_id: duelId, p_voter_competitor_id: competitorId, p_choice: choice, p_watched_seconds: watchedSeconds,
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}

// Request a duel for an event (random, rating-proximate matchmaking / queue).
export async function requestDuel(competitorId: string, eventCode: string): Promise<{ ok: boolean; duelId?: string; queued?: boolean; error?: string }> {
  const { data, error } = await supabase.rpc("request_duel", { p_competitor_id: competitorId, p_event: eventCode });
  if (error) return { ok: false, error: error.message };
  return data ? { ok: true, duelId: data as string } : { ok: true, queued: true };
}

export type DuelResult = { duel_id: string; result: string; rating_after: number | null; created_at: string };
export async function myDuelResults(competitorId: string, limit = 20): Promise<DuelResult[]> {
  const { data, error } = await supabase.rpc("my_duel_results", { p_competitor_id: competitorId, p_limit: limit });
  if (error) { console.warn("myDuelResults", error.message); return []; }
  return (data ?? []) as DuelResult[];
}

// This week's say-on-camera duel password (anti-reuse / freshness). Authenticated
// read; mints the week's row on first access. Shown to duelists before they film.
export async function currentDuelPassword(): Promise<string | null> {
  const { data, error } = await supabase.rpc("current_duel_password");
  if (error) { console.warn("currentDuelPassword", error.message); return null; }
  return (data as string) ?? null;
}

export type ReportReason = "wrong_password" | "inappropriate" | "not_martial_arts" | "harassment" | "other";
// Spectator report (voter identity). Anti-grief server-side: confirmed-email
// account, must have watched+voted this duel, one report per reason, identity
// recorded for false-report penalties. wrong_password hides only at 5 distinct
// reporters; safety reasons hide immediately.
export async function reportDuelAsVoter(
  duelId: string, target: Choice | "other", reason: ReportReason,
): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("report_duel_as_voter", {
    p_duel_id: duelId, p_target: target, p_reason: reason,
  });
  return error ? { ok: false, error: error.message } : { ok: true };
}
