import { useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, Image, Linking } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { neutrals, duelHues } from "@nmao/design-tokens";

// =====================================================================
// Merch — the shop tab. Matches the EXISTING sponsor flow (sponsor_network +
// sponsor_offerings): a DIRECTORY of storefronts; tapping one opens THAT
// sponsor's retail section. Products are link-OUTS to the sponsor (that's how
// the built `product_listing` offering works — not in-app checkout).
//
// Drop-in contract (real wiring):
//   - feed      → public.store_products() [anon]: rows of
//     { id, sponsor_id, sponsor_name, sponsor_logo, name, description,
//       image_url, price_display, product_url, sort_order }. Group by
//     sponsor_id → one Storefront each; order by sponsor_name, sort_order.
//   - tap a product → Linking.openURL(product_url) AND
//     public.sponsor_click('product', null, product_id) to count the click
//     (Mission Control reports clicks per sponsor).
//   - sponsor sign-up / product upload / tiers are the sponsor-facing flow
//     (web/app/sponsor + sponsor-signup EF) — not here.
//
// SCAFFOLD below is mock in the SAME shape. The house "Dueliverse" store is
// pinned first for quick sells. "Near your team" is a geo flag — see the
// NOTE on LocalBadge (needs a sponsor service-area; not yet in the schema).
// =====================================================================

type Product = {
  id: string;
  name: string;
  description: string;
  priceDisplay: string;   // free-text price, e.g. "$29.99" (sponsor_products.price_display)
  productUrl: string;     // link-out (sponsor_products.product_url)
  accent: string;         // placeholder tile tint until sponsor_logo/image_url lands
  imageUrl?: string;
};

type Storefront = {
  id: string;             // sponsor_id
  name: string;           // sponsor company_name
  tagline: string;
  accent: string;
  logoUrl?: string;       // sponsor logo_url
  house?: boolean;        // first-party Dueliverse store
  local?: boolean;        // near the viewer's team (geo)
  products: Product[];
};

const STOREFRONTS: Storefront[] = [
  {
    id: "house",
    name: "Dueliverse",
    tagline: "Official gear — every purchase keeps dueling free",
    accent: duelHues.gold.base,
    house: true,
    products: [
      { id: "tee", name: "Arena tee", description: "Heavyweight cotton", priceDisplay: "$28", productUrl: "https://nmao.us", accent: duelHues.crimson.base },
      { id: "hoodie", name: "Corner hoodie", description: "Red corner / blue corner", priceDisplay: "$54", productUrl: "https://nmao.us", accent: duelHues.azure.base },
      { id: "patch", name: "Dueliverse patch", description: "Iron-on crest", priceDisplay: "$8", productUrl: "https://nmao.us", accent: duelHues.gold.base },
      { id: "stickers", name: "Vote sticker pack", description: "6 vinyl stickers", priceDisplay: "$6", productUrl: "https://nmao.us", accent: duelHues.crimson.base },
    ],
  },
  {
    id: "ironside",
    name: "Ironside Gear",
    tagline: "Training equipment for the serious duelist",
    accent: duelHues.azure.base,
    local: true,
    products: [
      { id: "wraps", name: "Hand wraps", description: '180" semi-elastic', priceDisplay: "$15", productUrl: "https://example.com", accent: duelHues.azure.base },
      { id: "gloves", name: "Bag gloves", description: "12oz, synthetic", priceDisplay: "$39", productUrl: "https://example.com", accent: duelHues.crimson.base },
    ],
  },
  {
    id: "summit",
    name: "Summit Nutrition",
    tagline: "Fuel for fighters",
    accent: duelHues.gold.base,
    products: [
      { id: "shaker", name: "Shaker bottle", description: "28oz, leak-proof", priceDisplay: "$18", productUrl: "https://example.com", accent: duelHues.gold.base },
      { id: "bars", name: "Protein bars (12)", description: "Cookie dough", priceDisplay: "$24", productUrl: "https://example.com", accent: duelHues.azure.base },
    ],
  },
];

export default function Merch(_props: { session: Session | null; onAuth: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null);

  const open = openId ? STOREFRONTS.find((s) => s.id === openId) ?? null : null;

  function openProduct(p: Product) {
    // Real: public.sponsor_click('product', null, p.id) then open.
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
            <Text style={{ color: neutrals.muted, fontSize: 13 }} numberOfLines={2}>{open.tagline}</Text>
          </View>
        </View>

        <Grid products={open.products} onOpen={openProduct} />

        <Text style={{ color: neutrals.muted2, fontSize: 11, textAlign: "center", marginTop: 4 }}>
          Products open on the sponsor&rsquo;s site.
        </Text>
      </ScrollView>
    );
  }

  // ---- Directory of storefronts -----------------------------------------
  const house = STOREFRONTS.find((s) => s.house);
  const sponsors = STOREFRONTS.filter((s) => !s.house);

  return (
    <ScrollView contentContainerStyle={{ padding: 18, gap: 20 }}>
      <View style={{ gap: 6 }}>
        <Text style={{ color: neutrals.text, fontWeight: "900", fontSize: 22 }}>Gear up</Text>
        <Text style={{ color: neutrals.muted, fontSize: 14, lineHeight: 20 }}>
          Rep the arena. Every purchase helps keep dueling free.
        </Text>
      </View>

      {house ? (
        <Section label="QUICK SELLS" accent={duelHues.gold.hi} onMore={() => setOpenId(house.id)}>
          <Grid products={house.products.slice(0, 4)} onOpen={openProduct} />
        </Section>
      ) : null}

      <Section label="SHOP SPONSORS" accent={duelHues.azure.hi}>
        <View style={{ gap: 12 }}>
          {sponsors.map((s) => (
            <StoreRow key={s.id} store={s} onOpen={() => setOpenId(s.id)} />
          ))}
        </View>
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
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 15 }} numberOfLines={1}>{store.name}</Text>
          {store.local ? <LocalBadge /> : null}
        </View>
        <Text style={{ color: neutrals.muted, fontSize: 12 }} numberOfLines={1}>{store.tagline}</Text>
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

// "Near your team" — geo keys on the viewer's TEAM/school location
// (schools.lat/lng + nmao.miles_between), NOT the duelist. NOTE: this needs a
// sponsor service-area field (lat/lng + radius, or states[]) — not in the
// schema yet; today's sponsor targeting is state/region arrays on titles.
function LocalBadge() {
  return (
    <View style={{ borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, backgroundColor: duelHues.azure.shadow + "44", borderWidth: 1, borderColor: duelHues.azure.shadow }}>
      <Text style={{ color: duelHues.azure.hi, fontSize: 10, fontWeight: "800", letterSpacing: 0.5 }}>NEAR YOUR TEAM</Text>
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
        <Text style={{ color: neutrals.muted, fontSize: 11 }} numberOfLines={1}>{product.description}</Text>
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
