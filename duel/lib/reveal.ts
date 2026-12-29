import { supabase } from "./supabase";
import type { SponsorFrame } from "./frames";

// ============================================================
// Duel reveal data layer (standalone Duel app).
//
// Mirrors the Compete app's reveal binding (app/lib/duel.ts → duelReveal):
//     supabase.rpc("duel_reveal", { p_duel_id: duelId })
// Same backend, same SECURITY DEFINER RPC. We consume only the subset the
// standalone reveal shows — the two competitors, the crowd's tally, the
// verdict, and the per-side rating movement — and coerce every field
// defensively so a shape drift or a partial payload degrades to a safe,
// friendly fallback instead of crashing the ceremony.
// ============================================================

export type RevealSide = {
  competitorId: string;
  firstName: string;
  lastName: string;
  name: string;
  school: string | null;
  rank: string | null;
  rating: number;
  // per-side rating movement at settlement (null for old / draw / no_contest)
  ratingBefore: number | null;
  ratingAfter: number | null;
  // the competitor's equipped sponsor frame (null when none / sponsor inactive)
  sponsorFrame: SponsorFrame | null;
};

export type DuelResult = "challenger" | "opponent" | "draw" | "no_contest" | null;

export type DuelVerdict = {
  duelId: string;
  type: string; // event name (Traditional Forms, …) — data-driven, kept as a string
  status: string;
  challenger: RevealSide;
  opponent: RevealSide;
  result: DuelResult;
  winnerId: string | null;
  challengerVotes: number;
  opponentVotes: number;
  totalVotes: number;
  challengerBackers: number;
  opponentBackers: number;
};

const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};

const str = (v: unknown, fallback = ""): string =>
  v === null || v === undefined ? fallback : String(v);

const strOrNull = (v: unknown): string | null =>
  v === null || v === undefined || v === "" ? null : String(v);

const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const numOrNull = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const asResult = (v: unknown): DuelResult =>
  v === "challenger" || v === "opponent" || v === "draw" || v === "no_contest" ? v : null;

// The competitor's equipped sponsor frame, defensively coerced from the card's
// sponsor_frame object (nmao.competitor_card already gates it on an active,
// custom_frame-entitled sponsor). Null when absent or malformed.
function toFrame(v: unknown): SponsorFrame | null {
  const f = rec(v);
  if (!f.id) return null;
  return {
    id: str(f.id),
    name: str(f.name),
    logoUrl: strOrNull(f.logo_url),
    accentColor: str(f.accent_color, "#E9C15A"),
    label: str(f.label) || str(f.name),
    imageUrl: strOrNull(f.image_url),
    animation: str(f.animation, "none"),
  };
}

// Build one side from the nested card object + the top-level rating fields.
// (In the RPC payload the rating-movement columns live at the top level, keyed
// by side — e.g. challenger_rating_before — not inside the card itself.)
function toSide(card: unknown, before: unknown, after: unknown): RevealSide {
  const c = rec(card);
  const first = str(c.first_name);
  const last = str(c.last_name);
  const name = str(c.name) || [first, last].filter(Boolean).join(" ").trim();
  return {
    competitorId: str(c.competitor_id),
    firstName: first,
    lastName: last,
    name: name || "Competitor",
    school: strOrNull(c.school),
    rank: strOrNull(c.rank),
    rating: num(c.rating, 1200),
    ratingBefore: numOrNull(before),
    ratingAfter: numOrNull(after),
    sponsorFrame: toFrame(c.sponsor_frame),
  };
}

// Returns null when the RPC errors OR when the payload is missing the two
// competitor cards — either way the screen shows its safe fallback.
export async function duelReveal(duelId: string): Promise<DuelVerdict | null> {
  const { data, error } = await supabase.rpc("duel_reveal", { p_duel_id: duelId });
  if (error || !data) return null;
  const j = rec(data);
  if (!j.challenger || !j.opponent) return null; // malformed — don't deref undefined

  return {
    duelId: str(j.duel_id, duelId),
    type: str(j.type),
    status: str(j.status),
    challenger: toSide(j.challenger, j.challenger_rating_before, j.challenger_rating_after),
    opponent: toSide(j.opponent, j.opponent_rating_before, j.opponent_rating_after),
    result: asResult(j.result),
    winnerId: strOrNull(j.winner_id),
    challengerVotes: num(j.challenger_votes),
    opponentVotes: num(j.opponent_votes),
    totalVotes: num(j.total_votes),
    challengerBackers: num(j.challenger_backers),
    opponentBackers: num(j.opponent_backers),
  };
}
