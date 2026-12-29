# Dueliverse — sponsor flow & Merch tab

How the consumer Merch tab relates to the **already-built** sponsor system, and
where to extend it. (Status: backend v1 built; Merch tab is a scaffold aligned
to it; items in "Improvements" are not built.)

## What's already built (sponsor side)
- **Tables**: `sponsors` (company, contact, logo_url, status pending|active|…,
  tier_id, stripe_*, auth_user_id for a portal), `sponsor_tiers` (monthly price,
  `product_slots`, ad_weight, placements[]), `sponsor_offerings` (catalog),
  `sponsor_entitlements` (what each sponsor has), `sponsor_products`,
  `duel_sponsors` (Arena ad clips), `sponsor_frames`/`sponsor_titles` (with
  `states[]`/`regions[]`/`age_brackets[]` targeting), `reveal_sponsor`.
- **Offerings catalog** (`sponsor_offerings`): live = `ad_space`,
  `product_listing`; not-yet-live = store_featured, logo_banner, reveal_sponsor,
  custom_frame, title_sponsor, sponsored_prize, sponsored_challenge,
  discount_code, giveaway_sampling, sponsor_spotlight, newsletter_placement.
- **Sign-up flow**: `web/app/sponsor` page (company/contact/logo/ad-video/**store
  products** [name, free-text price, product_url link-out, image] up to
  `tier.product_slots`, pick a tier via `public_sponsor_tiers()`, agree to
  family-appropriate guidelines) → `sponsor-signup` EF → staff review in
  `mission-control/sponsors.html` → go live. Plus `sponsor-checkout`,
  `sponsor-upload-url` EFs.
- **Public read**: `store_products()` [anon] → `{id, sponsor_id, sponsor_name,
  sponsor_logo, name, description, image_url, price_display, product_url}`
  (active+approved only). Clicks tracked via `sponsor_click('product', …)`.

## Merch tab (consumer) — `duel/screens/Merch.tsx`
Directory of storefronts → tap a sponsor → that sponsor's retail section.
- Data: group `store_products()` by `sponsor_id` → one storefront each.
- Products are **link-outs** (open `product_url`), matching `product_listing`.
  Price is the free-text `price_display`. Not in-app checkout.
- House "Dueliverse" store pinned first for QUICK SELLS.
- "Near your team" badge = local-sponsor geo (see improvement #1).

## Improvements (prioritized, not built)
1. **Local sponsors near a team (geo).** Keys on the viewer's TEAM/school
   location (`schools.lat/lng` + `nmao.miles_between`), not the duelist. Needs a
   sponsor **service-area** (lat/lng + radius, or reuse `states[]`) — not in the
   schema yet. Then surface/boost local sponsors in the Store and the directory.
2. **First-party in-app checkout** for the house "Dueliverse" store (real Stripe
   purchase of NMAO merch) — a direct revenue leg beyond sponsor link-outs.
   Sponsor products stay link-out (no marketplace-payments compliance burden).
3. **Wire `store_featured` + `logo_banner`** (offerings already defined) →
   featured sponsor at the top of the Store + logo on the Store home.
4. **`sponsor_spotlight`** offering = the per-sponsor page we now have in the app
   — connect it so a spotlight purchase lights up a richer brand page.
5. **Logo + click tracking**: render `sponsor_logo`/`image_url` once uploaded;
   call `sponsor_click` on product taps so MC reporting is accurate.

## "Back a duelist" (per-duelist sponsorship) — a NEW offering
Per Brad: this is **sponsor-facing**, integrated into the sponsor sign-up — NOT a
consumer card in the Merch tab. Add as a new `sponsor_offerings` row (e.g.
`duelist_sponsor`, category `competition`) so it flows through the existing
tier/entitlement/checkout machinery.
- **Idea**: a sponsor (brand or superfan) funds one competitor; their name/logo
  "rides on" that duelist — clip pane, watch page, reveal "sponsored by".
- **Tiers (straw)**: Corner (name) · Cornerman (logo on clip + watch) · Headline
  (logo + branded living-frame + reveal shoutout) · Pay-it-forward (covers entry
  fees, no placement).
- **Flow**: in sign-up, "back a duelist" → search/pick competitor → tier → pay
  (reuse sponsor-checkout) → duelist **accepts/declines** before any logo shows.
- **Guardrails (must)**: minors → funds become platform credit/gear (never cash),
  no sponsor↔minor contact, guardian consent to display a sponsor on a minor's
  duels (same ladder as [[duel-consent-moderation-model]]); brand-safety review;
  "Sponsored by" disclosure (FTC); revenue split + refunds on departure.
- **Data**: `duelist_sponsorships(sponsor_id, competitor_id, tier, status,
  starts_at, ends_at, stripe_*)`; placement read joins the duelist's active
  sponsor into the spectator/clip queries + watch.html + Reveal.

## Open decisions for Brad
1. Local targeting: add sponsor lat/lng+radius, or reuse `states[]`/region only?
2. House merch: in-app Stripe checkout now, or link-out like sponsors for v1?
3. Back-a-duelist: brand-first or fan-first at launch? one sponsor per duelist or
   a stack? allow for minor duelists pre-consent (recommend: hide until consent)?
