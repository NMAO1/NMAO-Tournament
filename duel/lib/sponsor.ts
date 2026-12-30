import { supabase } from "./supabase";

// =====================================================================
// Dueliverse — sponsor reads. Mirrors the Compete app's sponsor calls
// (app/lib/store.ts + app/lib/duel.ts) against the SAME shared backend, so
// sponsor placements light up in Dueliverse too. All RPCs are anon+auth
// granted; everything here is best-effort and degrades to empty/null.
// =====================================================================

// ---- Store (product_listing) -----------------------------------------
export type StoreProduct = {
  id: string;
  sponsorId: string;
  sponsorName: string;
  sponsorLogo: string | null;
  name: string;
  description: string | null;
  imageUrl: string | null;
  priceDisplay: string | null;
  productUrl: string;
  nearTeam?: boolean;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapProduct(p: any): StoreProduct {
  return {
    id: p.id, sponsorId: p.sponsor_id, sponsorName: p.sponsor_name, sponsorLogo: p.sponsor_logo ?? null,
    name: p.name, description: p.description ?? null, imageUrl: p.image_url ?? null,
    priceDisplay: p.price_display ?? null, productUrl: p.product_url, nearTeam: !!p.near_team,
  };
}

export async function storeProducts(): Promise<StoreProduct[]> {
  const { data, error } = await supabase.rpc("store_products");
  if (error || !data) return [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (data as any[]).map(mapProduct);
}

// Phase C — local-aware store read. Same products as storeProducts(), but each
// carries nearTeam (the sponsor's service area covers the viewer's team school:
// within radius OR team-state ∈ service_states). Falls back to store_products()
// when the geo RPC (store_products_near) isn't deployed yet, so the directory
// still works pre-deploy — just without the "near your team" badge.
export async function storeProductsNear(schoolId: string | null): Promise<StoreProduct[]> {
  const { data, error } = await supabase.rpc("store_products_near", { p_school_id: schoolId });
  if (error) return storeProducts(); // RPC not deployed yet → graceful fallback
  if (!data) return [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (data as any[]).map(mapProduct);
}

// A sponsor's public profile (Phase B — sponsor_spotlight). Lets the directory
// show tagline/website and surface sponsors even with zero products.
// `featured` (store_featured) pins the sponsor to the top; `hasSpotlight`
// (sponsor_spotlight) means a brand-story page is worth opening.
export type StoreSponsor = {
  id: string;
  name: string;
  logoUrl: string | null;
  tagline: string | null;
  website: string | null;
  productCount: number;
  featured: boolean;
  hasSpotlight: boolean;
};

export async function storeSponsors(): Promise<StoreSponsor[]> {
  const { data, error } = await supabase.rpc("store_sponsors");
  if (error || !data) return [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (data as any[]).map((s) => ({
    id: s.id, name: s.name, logoUrl: s.logo_url ?? null, tagline: s.tagline ?? null,
    website: s.website ?? null, productCount: Number(s.product_count ?? 0),
    featured: !!s.featured, hasSpotlight: !!s.has_spotlight,
  }));
}

// ---- Logo banner (logo_banner) ---------------------------------------
// Sponsors entitled to a logo-strip placement (Store home / header).
export type LogoBanner = { id: string; name: string; logoUrl: string | null; website: string | null };

export async function logoBanners(): Promise<LogoBanner[]> {
  const { data, error } = await supabase.rpc("logo_banners");
  if (error || !data) return [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (data as any[]).map((s) => ({ id: s.id, name: s.name, logoUrl: s.logo_url ?? null, website: s.website ?? null }));
}

// ---- Spotlight brand-story page (sponsor_spotlight + discount_code) ---
export type SponsorSpotlight = {
  id: string;
  name: string;
  logoUrl: string | null;
  tagline: string | null;
  website: string | null;
  bio: string | null;
  gallery: string[];
  links: { label: string; url: string }[];
  promoCode: string | null;
  promoBlurb: string | null;
  productCount: number;
};

export async function sponsorSpotlight(sponsorId: string): Promise<SponsorSpotlight | null> {
  const { data, error } = await supabase.rpc("sponsor_spotlight", { p_sponsor: sponsorId });
  if (error || !data) return null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = data as any;
  return {
    id: d.id, name: d.name, logoUrl: d.logo_url ?? null, tagline: d.tagline ?? null, website: d.website ?? null,
    bio: d.bio ?? null,
    gallery: Array.isArray(d.gallery) ? d.gallery : [],
    links: Array.isArray(d.links) ? d.links.filter((l: { url?: string }) => l && l.url) : [],
    promoCode: d.promo_code ?? null, promoBlurb: d.promo_blurb ?? null,
    productCount: Number(d.product_count ?? 0),
  };
}

// Fire-and-forget click tracking (store product tap or ad "Learn more").
export async function sponsorClick(kind: "ad_click" | "product_click", opts: { adId?: string; productId?: string }): Promise<void> {
  try { await supabase.rpc("sponsor_click", { p_kind: kind, p_ad: opts.adId ?? null, p_product: opts.productId ?? null }); } catch { /* best-effort */ }
}

// ---- Arena ad (ad_space) ---------------------------------------------
export type Sponsor = { id: string; name: string; tagline: string | null; videoUrl: string; clickUrl: string | null; minSeconds: number; logoUrl: string | null };

// One weighted-random active sponsor targeted to the viewer, or null when
// there's nothing to show (so the ad is simply skipped).
export async function duelSponsor(viewerId?: string | null, event?: string | null): Promise<Sponsor | null> {
  const { data, error } = await supabase.rpc("duel_sponsor", { p_viewer: viewerId ?? null, p_event: event ?? null });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const row = (Array.isArray(data) ? data[0] : data) as any;
  if (error || !row || !row.video_url) return null;
  return { id: row.id, name: row.name, tagline: row.tagline ?? null, videoUrl: row.video_url, clickUrl: row.click_url ?? null, minSeconds: Number(row.min_seconds ?? 3), logoUrl: row.logo_url ?? null };
}

export async function sponsorImpression(id: string): Promise<void> {
  try { await supabase.rpc("duel_sponsor_impression", { p_id: id }); } catch { /* best-effort */ }
}

export async function sponsorAdWatch(adId: string, kind: "ad_view" | "ad_complete" | "ad_skip", seconds?: number): Promise<void> {
  try { await supabase.rpc("sponsor_ad_watch", { p_ad: adId, p_kind: kind, p_seconds: seconds != null ? Math.round(seconds) : null }); } catch { /* best-effort */ }
}

// ---- Reveal sponsor (reveal_sponsor) ---------------------------------
export type RevealSponsor = {
  name: string;
  logoUrl: string | null;
  tagline: string | null;
  color: string;
  message: string | null;
  offer: string | null;
  storeUrl: string | null;
  isHouse?: boolean;   // true = Dueliverse house card (fallback fill, non-commercial)
};

// House card — the Dueliverse-branded fill shown in a sponsor slot when no paid
// sponsor is assigned, so a placement never reads as blank/unsold. Deliberately
// non-commercial for a crowd with minors: a celebratory brand bookend, no price,
// no "Shop", no outbound link. Vertical-agnostic ([[duel-build-blueprint]]).
export const HOUSE_REVEAL: RevealSponsor = {
  name: "Dueliverse",
  logoUrl: null,
  tagline: null,
  color: "#E6B93F",
  message: "Free to compete. Powered by fans and the sponsors who keep the Arena open.",
  offer: null,
  storeUrl: null,
  isHouse: true,
};

// Reveal end-card, never empty: the paid sponsor if one is assigned, else the
// Dueliverse house card. Resolves only after the fetch settles (no house→paid
// flash). Fails safe to the house card on any error.
export async function revealSponsorOrHouse(viewer?: string | null): Promise<RevealSponsor> {
  try {
    return (await revealSponsor(viewer)) ?? HOUSE_REVEAL;
  } catch {
    return HOUSE_REVEAL;
  }
}

export async function revealSponsor(viewer?: string | null): Promise<RevealSponsor | null> {
  const { data, error } = await supabase.rpc("reveal_sponsor", { p_viewer: viewer ?? null });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const row = (Array.isArray(data) ? data[0] : data) as any;
  if (error || !row || !row.name) return null;
  return {
    name: row.name, logoUrl: row.logo_url ?? null, tagline: row.tagline ?? null,
    color: row.color || "#E6B93F", message: row.message ?? null, offer: row.offer ?? null, storeUrl: row.store_url ?? null,
  };
}
