import { supabase } from "./supabase";

// Sponsor frames — a sponsor-provided branded frame (custom_frame offering) that
// a competitor CHOOSES to equip; everyone who watches their duels sees the brand.
// The equip/available/admin RPCs already exist on the shared backend; these are
// the Dueliverse-side wrappers + the batch read that feeds the Arena.

export type SponsorFrame = {
  id: string;
  name: string;
  logoUrl: string | null;
  accentColor: string;   // band / border color (hex)
  label: string;         // "presented by" line
  imageUrl: string | null;
  animation: string;     // none | shimmer | pulse | sheen (static render for now)
};

export type AvailableFrame = SponsorFrame & { sponsorName: string; equipped: boolean };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapFrame(f: any): SponsorFrame {
  return {
    id: f.id, name: f.name, logoUrl: f.logo_url ?? null, accentColor: f.accent_color || "#E9C15A",
    label: f.label ?? f.name, imageUrl: f.image_url ?? null, animation: f.animation ?? "none",
  };
}

// Equipped sponsor frames for a set of competitors — ONE call for a whole feed.
// Returns a map competitorId → SponsorFrame (only those with a live equipped frame).
export async function sponsorFramesFor(competitorIds: string[]): Promise<Record<string, SponsorFrame>> {
  const ids = Array.from(new Set(competitorIds.filter(Boolean)));
  if (!ids.length) return {};
  const { data, error } = await supabase.rpc("duel_sponsor_frames", { p_competitor_ids: ids });
  if (error || !data) return {};
  const out: Record<string, SponsorFrame> = {};
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  for (const r of data as any[]) {
    if (r.sponsor_frame) out[r.competitor_id as string] = mapFrame(r.sponsor_frame);
  }
  return out;
}

// Frames this competitor can equip (sponsor active + custom_frame entitled).
export async function availableSponsorFrames(competitorId: string): Promise<AvailableFrame[]> {
  const { data, error } = await supabase.rpc("available_sponsor_frames", { p_competitor_id: competitorId });
  if (error || !data) return [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (data as any[]).map((f) => ({ ...mapFrame(f), sponsorName: f.sponsor_name, equipped: !!f.equipped }));
}

// Equip (frameId) or unequip (null) — own competitor only (enforced server-side).
export async function setEquippedSponsorFrame(competitorId: string, frameId: string | null): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("set_equipped_sponsor_frame", { p_competitor_id: competitorId, p_frame: frameId });
  return error ? { ok: false, error: error.message } : { ok: true };
}
