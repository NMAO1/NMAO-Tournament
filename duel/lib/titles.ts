import { supabase } from "./supabase";

// Title sponsor ("<Event>, presented by ___"). Read RPCs already exist on the
// shared backend (title_sponsor_season / title_sponsor_event), segment-targeted
// to the viewer. anon+auth. Best-effort → null.
export type TitleSponsor = { companyName: string; logoUrl: string | null; tagline: string | null };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapTitle(row: any): TitleSponsor | null {
  if (!row || !row.company_name) return null;
  return { companyName: row.company_name, logoUrl: row.logo_url ?? null, tagline: row.tagline ?? null };
}

// Who presents the active SEASON for this viewer (best segment match wins).
export async function titleSponsorSeason(viewer?: string | null): Promise<TitleSponsor | null> {
  const { data, error } = await supabase.rpc("title_sponsor_season", { p_viewer: viewer ?? null });
  if (error) return null;
  return mapTitle(Array.isArray(data) ? data[0] : data);
}

// Who presents a given EVENT (duel type, e.g. trad_forms) for this viewer.
export async function titleSponsorEvent(event: string, viewer?: string | null): Promise<TitleSponsor | null> {
  const { data, error } = await supabase.rpc("title_sponsor_event", { p_event: event, p_viewer: viewer ?? null });
  if (error) return null;
  return mapTitle(Array.isArray(data) ? data[0] : data);
}
