import { useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, Image, Linking, ActivityIndicator } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { neutrals, duelHues } from "@nmao/design-tokens";
import { storeProductsNear, storeSponsors, sponsorClick, logoBanners, sponsorSpotlight,
  type StoreProduct, type LogoBanner, type SponsorSpotlight } from "../lib/sponsor";
import { mySchoolId } from "../lib/teams";

// =====================================================================
// Merch — the shop tab. LIVE (Phase A): a directory of storefronts built from
// public.store_products() (grouped by sponsor) + public.store_sponsors()
// (sponsor profile / spotlight), with the house "Dueliverse" store pinned
// first. Tapping a product opens the sponsor's site (link-out, v1 decision)
// and fires public.sponsor_click('product_click', …). The house store is
// first-party link-out (no in-app checkout in v1).
//
// "NEAR YOUR TEAM" (Phase C): the directory loads via store_products_near(
// myTeamSchool), which flags each sponsor local to the viewer's team (radius
// OR state). Pre-deploy it falls back to store_products() (no badge).
// duelist-sponsor is a reserved seam — NOT here.
// =====================================================================

type Product = {
  id: string;
  name: string;
  description: string;
  priceDisplay: string;
  productUrl: string;
  accent: string;
  imageUrl?: string;
};

type Storefront = {
  id: string;
  name: string;
  tagline: string;
  accent: string;
  logoUrl?: string;
  website?: string | null;
  house?: boolean;
  local?: boolean;       // Phase C — true when the sponsor is local to the viewer's team
  featured?: boolean;    // store_featured — pinned to the top
  hasSpotlight?: boolean;// sponsor_spotlight — a brand-story page to open
  products: Product[];
};

const ACCENTS = [duelHues.azure.base, duelHues.crimson.base, duelHues.gold.base];

// First-party store — link-out to the Dueliverse shop (no in-app checkout, v1).
const HOUSE: Storefront = {
  id: "house",
  name: "Dueliverse",
  tagline: "Official gear — every purchase keeps dueling free",
  accent: duelHues.gold.base,
  house: true,
  website: "https://nmao.us",
  products: [
    { id: "tee", name: "Arena tee", description: "Heavyweight cotton", priceDisplay: "$28", productUrl: "https://nmao.us", accent: duelHues.crimson.base },
    { id: "hoodie", name: "Corner hoodie", description: "Red corner / blue corner", priceDisplay: "$54", productUrl: "https://nmao.us", accent: duelHues.azure.base },
    { id: "patch", name: "Dueliverse patch", description: "Iron-on crest", priceDisplay: "$8", productUrl: "https://nmao.us", accent: duelHues.gold.base },
    { id: "stickers", name: "Vote sticker pack", description: "6 vinyl stickers", priceDisplay: "$6", productUrl: "https://nmao.us", accent: duelHues.crimson.base },
  ],
};

function toProduct(p: StoreProduct, i: number): Product {
  return {
    id: p.id, name: p.name, description: p.description ?? "", priceDisplay: p.priceDisplay ?? "",
    productUrl: p.productUrl, imageUrl: p.imageUrl ?? undefined, accent: ACCENTS[i % ACCENTS.length],
  };
}

export default function Merch(_props: { session: Session | null; onAuth: () => void }) {
  const [stores, setStores] = useState<Storefront[]>([HOUSE]);
  const [banners, setBanners] = useState<LogoBanner[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [spotlight, setSpotlight] = useState<SponsorSpotlight | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const schoolId = await mySchoolId();
      const [sponsors, products, bnrs] = await Promise.all([storeSponsors(), storeProductsNear(schoolId), logoBanners()]);
      if (!alive) return;

      const bySponsor: Record<string, StoreProduct[]> = {};
      for (const p of products) (bySponsor[p.sponsorId] ??= []).push(p);
      const profiles = Object.fromEntries(sponsors.map((s) => [s.id, s]));
      const ids = Array.from(new Set([...Object.keys(bySponsor), ...sponsors.map((s) => s.id)]));

      const sponsorStores: Storefront[] = ids.map((id, i) => {
        const prof = profiles[id];
        const ps = bySponsor[id] ?? [];
        const first = ps[0];
        return {
          id,
          name: prof?.name ?? first?.sponsorName ?? "Sponsor",
          tagline: prof?.tagline ?? "",
          website: prof?.website ?? null,
          logoUrl: prof?.logoUrl ?? first?.sponsorLogo ?? undefined,
          accent: ACCENTS[i % ACCENTS.length],
          local: ps.some((p) => p.nearTeam),
          featured: prof?.featured ?? false,
          hasSpotlight: prof?.hasSpotlight ?? false,
          products: ps.map(toProduct),
        };
      });

      // Featured first, then local, then alphabetical.
      sponsorStores.sort((a, b) =>
        Number(b.featured) - Number(a.featured) ||
        Number(b.local) - Number(a.local) ||
        a.name.localeCompare(b.name));

      setStores([HOUSE, ...sponsorStores]);
      setBanners(bnrs);
      setLoading(false);
    })();
    return () => { alive = false; };
  }, []);

  const open = openId ? stores.find((s) => s.id === openId) ?? null : null;

  // Fetch the brand-story page when opening a sponsor that has one.
  useEffect(() => {
    setSpotlight(null);
    if (!open || open.house || !open.hasSpotlight) return;
    let alive = true;
    sponsorSpotlight(open.id).then((s) => { if (alive) setSpotlight(s); });
    return () => { alive = false; };
  }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps

  function openProduct(p: Product) {
    // Only track real sponsor products (UUID ids); house-store ids are literals.
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(p.id)) sponsorClick("product_click", { productId: p.id });
    Linking.openURL(p.productUrl).catch(() => {});
  }

  // ---- A single sponsor's retail section --------------------------------
  if (open) {
    return (
      <ScrollView contentContainerStyle={{ padding: 18, gap: 16 }}>
        <TouchableOpacity onPress={() => setOpenId(null)} activeOpacity={0.7}>
          <Text style={{ color: neutrals.muted, fontSize: 14, fontWeight: "700" }}>‹ All shops</Text>
        </TouchableOpacity>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <Logo store={open} size={56} />
          <View style={{ flex: 1, gap: 3 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={{ color: neutrals.text, fontWeight: "900", fontSize: 20 }}>{open.name}</Text>
              {open.local ? <LocalBadge /> : null}
            </View>
            {open.tagline ? <Text style={{ color: neutrals.muted, fontSize: 13 }} numberOfLines={2}>{open.tagline}</Text> : null}
          </View>
        </View>

        {spotlight ? <SpotlightBlock spotlight={spotlight} accent={open.accent} /> : null}

        {open.products.length ? (
          <Grid products={open.products} onOpen={openProduct} />
        ) : (
          <Text style={{ color: neutrals.muted2, fontSize: 13, textAlign: "center", paddingVertical: 12 }}>No products listed yet.</Text>
        )}

        {open.website ? (
          <TouchableOpacity onPress={() => Linking.openURL(open.website!).catch(() => {})} activeOpacity={0.8}>
            <Text style={{ color: duelHues.azure.hi, fontSize: 13, fontWeight: "700", textAlign: "center" }}>Visit {open.name} ›</Text>
          </TouchableOpacity>
        ) : null}

        <Text style={{ color: neutrals.muted2, fontSize: 11, textAlign: "center", marginTop: 2 }}>
          Products open on the sponsor&rsquo;s site.
        </Text>
      </ScrollView>
    );
  }

  // ---- Directory of storefronts -----------------------------------------
  const house = stores.find((s) => s.house);
  const sponsors = stores.filter((s) => !s.house);

  return (
    <ScrollView contentContainerStyle={{ padding: 18, gap: 20 }}>
      <View style={{ gap: 6 }}>
        <Text style={{ color: neutrals.text, fontWeight: "900", fontSize: 22 }}>Gear up</Text>
        <Text style={{ color: neutrals.muted, fontSize: 14, lineHeight: 20 }}>
          Rep the arena. Every purchase helps keep dueling free.
        </Text>
      </View>

      {banners.length ? <LogoBannerStrip banners={banners} /> : null}

      {house ? (
        <Section label="QUICK SELLS" accent={duelHues.gold.hi} onMore={() => setOpenId(house.id)}>
          <Grid products={house.products.slice(0, 4)} onOpen={openProduct} />
        </Section>
      ) : null}

      <Section label="SHOP SPONSORS" accent={duelHues.azure.hi}>
        {loading ? (
          <View style={{ padding: 16, alignItems: "center" }}><ActivityIndicator color={duelHues.gold.base} /></View>
        ) : sponsors.length ? (
          <View style={{ gap: 12 }}>
            {sponsors.map((s) => (
              <StoreRow key={s.id} store={s} onOpen={() => setOpenId(s.id)} />
            ))}
          </View>
        ) : (
          <Text style={{ color: neutrals.muted2, fontSize: 13 }}>More shops coming soon.</Text>
        )}
      </Section>
    </ScrollView>
  );
}

function Section({ label, accent, onMore, children }: { label: string; accent: string; onMore?: () => void; children: React.ReactNode }) {
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ color: accent, fontWeight: "800", fontSize: 12, letterSpacing: 1 }}>{label}</Text>
        {onMore ? (
          <TouchableOpacity onPress={onMore} activeOpacity={0.7}>
            <Text style={{ color: neutrals.muted, fontSize: 12, fontWeight: "700" }}>Shop all ›</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function StoreRow({ store, onOpen }: { store: Storefront; onOpen: () => void }) {
  return (
    <TouchableOpacity
      onPress={onOpen}
      activeOpacity={0.85}
      style={{ flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: neutrals.surface, borderRadius: 14, borderWidth: 1, borderColor: neutrals.border, padding: 12 }}
    >
      <Logo store={store} size={48} />
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 15 }} numberOfLines={1}>{store.name}</Text>
          {store.featured ? <FeaturedBadge /> : null}
          {store.local ? <LocalBadge /> : null}
        </View>
        {store.tagline ? <Text style={{ color: neutrals.muted, fontSize: 12 }} numberOfLines={1}>{store.tagline}</Text> : null}
      </View>
      <Text style={{ color: neutrals.muted2, fontSize: 18 }}>›</Text>
    </TouchableOpacity>
  );
}

function Logo({ store, size }: { store: Storefront; size: number }) {
  if (store.logoUrl) {
    return <Image source={{ uri: store.logoUrl }} style={{ width: size, height: size, borderRadius: size * 0.25 }} />;
  }
  return <View style={{ width: size, height: size, borderRadius: size * 0.25, backgroundColor: store.accent, opacity: 0.95 }} />;
}

// "Near your team" — driven by store_products_near (schools.lat/lng +
// nmao.miles_between, OR team-state ∈ the sponsor's service_states).
function LocalBadge() {
  return (
    <View style={{ borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: duelHues.azure.shadow + "44", borderWidth: 1, borderColor: duelHues.azure.shadow }}>
      <Text style={{ color: duelHues.azure.hi, fontSize: 10, fontWeight: "800", letterSpacing: 0.5 }}>NEAR YOUR TEAM</Text>
    </View>
  );
}

// store_featured — a pinned sponsor.
function FeaturedBadge() {
  return (
    <View style={{ borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: duelHues.gold.shadow + "44", borderWidth: 1, borderColor: duelHues.gold.shadow }}>
      <Text style={{ color: duelHues.gold.hi, fontSize: 10, fontWeight: "800", letterSpacing: 0.5 }}>★ FEATURED</Text>
    </View>
  );
}

// logo_banner — a horizontal strip of sponsor logos (tap → their site).
function LogoBannerStrip({ banners }: { banners: LogoBanner[] }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: neutrals.muted2, fontSize: 10, fontWeight: "800", letterSpacing: 1 }}>OUR SPONSORS</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 8 }}>
        {banners.map((b) => (
          <TouchableOpacity
            key={b.id}
            activeOpacity={0.8}
            disabled={!b.website}
            onPress={() => b.website && Linking.openURL(b.website).catch(() => {})}
            style={{ width: 92, height: 56, borderRadius: 12, backgroundColor: neutrals.surface, borderWidth: 1, borderColor: neutrals.border, alignItems: "center", justifyContent: "center", overflow: "hidden", padding: 8 }}
          >
            {b.logoUrl ? (
              <Image source={{ uri: b.logoUrl }} style={{ width: "100%", height: "100%" }} resizeMode="contain" />
            ) : (
              <Text style={{ color: neutrals.muted, fontSize: 11, fontWeight: "700", textAlign: "center" }} numberOfLines={2}>{b.name}</Text>
            )}
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

// sponsor_spotlight (+ discount_code) — brand-story: bio, gallery, links, promo.
function SpotlightBlock({ spotlight: s, accent }: { spotlight: SponsorSpotlight; accent: string }) {
  return (
    <View style={{ gap: 14 }}>
      {s.bio ? (
        <Text style={{ color: neutrals.muted, fontSize: 14, lineHeight: 21 }}>{s.bio}</Text>
      ) : null}

      {s.gallery.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 8 }}>
          {s.gallery.map((uri, i) => (
            <Image key={i} source={{ uri }} style={{ width: 220, height: 132, borderRadius: 12, backgroundColor: neutrals.surface2 }} resizeMode="cover" />
          ))}
        </ScrollView>
      ) : null}

      {s.promoCode ? (
        <View style={{ borderRadius: 14, borderWidth: 1, borderColor: accent + "66", backgroundColor: accent + "14", padding: 14, gap: 6 }}>
          <Text style={{ color: neutrals.muted2, fontSize: 10, fontWeight: "800", letterSpacing: 1 }}>MEMBER OFFER</Text>
          {s.promoBlurb ? <Text style={{ color: neutrals.text, fontSize: 13, lineHeight: 19 }}>{s.promoBlurb}</Text> : null}
          <View style={{ alignSelf: "flex-start", borderRadius: 8, borderWidth: 1, borderStyle: "dashed", borderColor: accent, paddingHorizontal: 12, paddingVertical: 6, marginTop: 2 }}>
            <Text style={{ color: accent, fontSize: 15, fontWeight: "900", letterSpacing: 1 }}>{s.promoCode}</Text>
          </View>
        </View>
      ) : null}

      {s.links.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {s.links.map((l, i) => (
            <TouchableOpacity
              key={i}
              activeOpacity={0.8}
              onPress={() => Linking.openURL(l.url).catch(() => {})}
              style={{ borderRadius: 999, borderWidth: 1, borderColor: neutrals.border, backgroundColor: neutrals.surface, paddingHorizontal: 14, paddingVertical: 8 }}
            >
              <Text style={{ color: duelHues.azure.hi, fontSize: 12, fontWeight: "700" }}>{l.label || l.url} ›</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Grid({ products, onOpen }: { products: Product[]; onOpen: (p: Product) => void }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
      {products.map((p) => (
        <ProductCard key={p.id} product={p} onOpen={() => onOpen(p)} />
      ))}
    </View>
  );
}

function ProductCard({ product, onOpen }: { product: Product; onOpen: () => void }) {
  return (
    <TouchableOpacity
      onPress={onOpen}
      activeOpacity={0.85}
      style={{ flexGrow: 1, flexBasis: "46%", backgroundColor: neutrals.surface, borderRadius: 14, borderWidth: 1, borderColor: neutrals.border, overflow: "hidden" }}
    >
      <View style={{ height: 112, backgroundColor: neutrals.surface2, alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
        {product.imageUrl ? (
          <Image source={{ uri: product.imageUrl }} style={{ width: "100%", height: "100%" }} resizeMode="cover" />
        ) : (
          <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: product.accent, opacity: 0.9 }} />
        )}
      </View>
      <View style={{ padding: 12, gap: 6 }}>
        <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14 }} numberOfLines={1}>{product.name}</Text>
        {product.description ? <Text style={{ color: neutrals.muted, fontSize: 11 }} numberOfLines={1}>{product.description}</Text> : null}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 2 }}>
          <Text style={{ color: duelHues.gold.hi, fontWeight: "900", fontSize: 15 }}>{product.priceDisplay}</Text>
          <View style={{ borderRadius: 10, paddingVertical: 7, paddingHorizontal: 16, backgroundColor: duelHues.gold.base }}>
            <Text style={{ color: "#141210", fontWeight: "800", fontSize: 13 }}>Shop ›</Text>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
}
