import { supabase } from "./supabase";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./env";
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
  // When voting closes (live-urgency countdown). Spectator queue only; optional.
  closes_vote_at?: string | null;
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
// The queue row's video fields are null; VoteCard fetches signed clip URLs per
// duel via playbackUrls()/get-playback-url and plays them (expo-video). The EF
// gates on status∈{voting,complete,no_contest} + moderation_status='ok' only —
// it has NO age/consent check, so COPPA for minor footage rests on the upstream
// duel→voting transition enforcing duel_public_display consent before a minor's
// duel ever reaches 'voting'. ⚠️ confirm that gate before public launch.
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

// Video-FIRST entry (video-required-to-enter): the clip is uploaded first, then
// passed here. Resolves the 3-arg request_duel overload. On a match the returned
// duelId is already in 'voting' (or 'withheld_consent' for a gated minor) — no
// separate upload step. queued=true means waiting for an opponent (clip held on
// the queue entry).
export async function requestDuelWithVideo(competitorId: string, eventCode: string, videoPath: string): Promise<{ ok: boolean; duelId?: string; queued?: boolean; error?: string }> {
  const { data, error } = await supabase.rpc("request_duel", { p_competitor_id: competitorId, p_event: eventCode, p_video_url: videoPath });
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

// Block a duelist (as the signed-in spectator). Voter-keyed personal filter:
// their duels stop appearing in this viewer's Arena feed. No moderation effect,
// no notification. Apple 1.2 / Play UGC "block abusive users" leg.
export async function blockDuelistAsVoter(blockedCompetitorId: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("block_duelist_as_voter", { p_blocked: blockedCompetitorId });
  return error ? { ok: false, error: error.message } : { ok: true };
}

export async function unblockDuelistAsVoter(blockedCompetitorId: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("unblock_duelist_as_voter", { p_blocked: blockedCompetitorId });
  return error ? { ok: false, error: error.message } : { ok: true };
}

// ---- the voter's own blocked duelists (my_blocked_duelists) ----
export type BlockedDuelist = { competitorId: string; name: string; school: string | null };
export async function myBlockedDuelists(): Promise<BlockedDuelist[]> {
  const { data, error } = await supabase.rpc("my_blocked_duelists");
  if (error || !data) return [];
  return (data as Array<Record<string, unknown>>).map((r) => ({
    competitorId: String(r.competitor_id),
    name: r.name ? String(r.name) : "Duelist",
    school: r.school ? String(r.school) : null,
  }));
}

// ---- self-serve voter stats for the Profile (my_duel_voter_stats) ----
// Works for pure spectators (no competitor record): counted from duel_votes.
export type VoterStats = {
  votesCast: number;
  dayStreak: number;
  correct: number;
  qualified: number;
  accuracy: number | null; // 0–100, or null until a settled duel has been voted on
  isCompetitor: boolean;
};
export async function myDuelVoterStats(): Promise<VoterStats | null> {
  const { data, error } = await supabase.rpc("my_duel_voter_stats");
  if (error || !data) return null;
  const j = data as Record<string, unknown>;
  const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
  return {
    votesCast: n(j.votes_cast),
    dayStreak: n(j.day_streak),
    correct: n(j.correct),
    qualified: n(j.qualified),
    accuracy: j.accuracy === null || j.accuracy === undefined ? null : n(j.accuracy),
    isCompetitor: !!j.is_competitor,
  };
}

// ---- the voter's settled verdicts (my_duel_settled_votes) ----
// The payoff half of the vote loop: duels this voter voted on that have since
// settled, newest first, with their pick, the winner, and whether they called it.
// Voter-keyed — works for pure spectators. Read-only; authenticated-only.
export type SettledVote = {
  duelId: string;
  duelType: string;
  myChoice: Choice;
  winnerSide: Choice | null;      // null = no_contest / draw
  calledIt: boolean | null;       // null when there is no winner
  settledAt: string;              // ISO; closes_vote_at (fallback created_at)
  voteCount: number;
  challengerId: string; challengerName: string; challengerSchool: string;
  opponentId: string;  opponentName: string;  opponentSchool: string;
};
export async function myDuelSettledVotes(limit = 30): Promise<SettledVote[]> {
  const { data, error } = await supabase.rpc("my_duel_settled_votes", { p_limit: limit });
  if (error || !data) { if (error) console.warn("myDuelSettledVotes", error.message); return []; }
  return (data as Record<string, unknown>[]).map((r) => ({
    duelId: String(r.duel_id),
    duelType: String(r.duel_type ?? ""),
    myChoice: (r.my_choice as Choice) ?? "challenger",
    winnerSide: (r.winner_side as Choice | null) ?? null,
    calledIt: r.called_it === null || r.called_it === undefined ? null : !!r.called_it,
    settledAt: String(r.settled_at),
    voteCount: Number(r.vote_count) || 0,
    challengerId: String(r.challenger_id), challengerName: String(r.challenger_name ?? "Challenger"), challengerSchool: String(r.challenger_school ?? ""),
    opponentId: String(r.opponent_id), opponentName: String(r.opponent_name ?? "Opponent"), opponentSchool: String(r.opponent_school ?? ""),
  }));
}

// ---- signed playback URLs for a duel's two clips (private entry-videos bucket) ----
// Mirrors the Compete app: the get-playback-url EF signs the challenger/opponent
// paths for the ring. Returns nulls for mock/un-uploaded duels (→ placeholder).
export async function playbackUrls(duelId: string): Promise<{ challenger: string | null; opponent: string | null }> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/get-playback-url`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${session?.access_token ?? SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({ duel_id: duelId }),
    });
    const j = await res.json();
    return { challenger: j?.challenger?.signedUrl ?? null, opponent: j?.opponent?.signedUrl ?? null };
  } catch {
    return { challenger: null, opponent: null };
  }
}

// ---- duel creation + response + video submit (the duelist flow) ----
export type DuelEvent = { code: string; name: string };
export async function duelEvents(): Promise<DuelEvent[]> {
  const { data, error } = await supabase.rpc("duel_events");
  if (error || !data) return [];
  return (data as { code: string; name: string }[]).map((e) => ({ code: e.code, name: e.name }));
}

export async function respondToDuel(duelId: string, accept: boolean): Promise<{ ok: boolean; result?: string; error?: string }> {
  const { data, error } = await supabase.rpc("respond_to_duel", { p_duel_id: duelId, p_accept: accept });
  return error ? { ok: false, error: error.message } : { ok: true, result: data as string };
}

export async function submitDuelVideo(duelId: string, competitorId: string, videoPath: string): Promise<{ ok: boolean; result?: string; error?: string }> {
  const { data, error } = await supabase.rpc("submit_duel_video", { p_duel_id: duelId, p_competitor_id: competitorId, p_video_url: videoPath });
  return error ? { ok: false, error: error.message } : { ok: true, result: data as string };
}

// My active/pending duels (opponent masked until the reveal). Mirrors Compete.
export type ActiveDuel = {
  id: string; event: string; status: string; role: Choice;
  opponentName: string; myVideoIn: boolean; deadline: string | null;
};
export async function myActiveDuels(competitorId: string): Promise<ActiveDuel[]> {
  const { data, error } = await supabase.rpc("my_active_duels", { p_competitor_id: competitorId });
  if (error || !data) return [];
  return (data as Record<string, unknown>[]).map((d) => ({
    id: d.duel_id as string, event: d.event as string, status: d.status as string, role: d.role as Choice,
    opponentName: (d.opp_name as string) ?? "Opponent", myVideoIn: !!d.my_video_in, deadline: (d.deadline as string) ?? null,
  }));
}
