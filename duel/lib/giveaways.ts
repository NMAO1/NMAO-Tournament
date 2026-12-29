import { supabase } from "./supabase";

// Sponsored giveaways / product sampling (offering: giveaway_sampling). A sponsor
// puts up a limited quantity; a competitor claims a spot first-come. Fulfillment
// routes to the DOJO, never a minor's home address. Best-effort reads.
export type Giveaway = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  remaining: number;
  sponsorName: string | null;
  sponsorLogo: string | null;
  entered: boolean;
};

export type GiveawayEntry = {
  entryId: string;
  title: string;
  sponsorName: string | null;
  status: string;      // won | fulfilled | waitlist
  createdAt: string;
};

// Open giveaways a competitor can enter (viewer flags already-entered ones).
export async function openGiveaways(competitorId?: string | null): Promise<Giveaway[]> {
  const { data, error } = await supabase.rpc("open_giveaways", { p_viewer: competitorId ?? null });
  if (error || !data) return [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (data as any[]).map((g) => ({
    id: g.id, title: g.title, description: g.description ?? null, imageUrl: g.image_url ?? null,
    remaining: Number(g.remaining ?? 0), sponsorName: g.sponsor_name ?? null,
    sponsorLogo: g.sponsor_logo ?? null, entered: !!g.entered,
  }));
}

// Claim a spot (first-come, while-supplies-last). Server enforces stock + dojo routing.
export async function enterGiveaway(giveawayId: string, competitorId: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.rpc("enter_giveaway", { p_giveaway: giveawayId, p_competitor: competitorId });
  return error ? { ok: false, error: error.message } : { ok: true };
}

// A competitor's giveaway entries.
export async function myGiveawayEntries(competitorId: string): Promise<GiveawayEntry[]> {
  const { data, error } = await supabase.rpc("my_giveaway_entries", { p_competitor: competitorId });
  if (error || !data) return [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (data as any[]).map((e) => ({
    entryId: e.entry_id, title: e.title, sponsorName: e.sponsor_name ?? null,
    status: e.status, createdAt: e.created_at,
  }));
}
