# Sponsor flow — end to end (canonical source of truth)

Shared working doc for Brad + Claude (parent) + sponsor-flow owner. Phase 1 =
review + design; **no code yet**. Legend: ✅ built · 🟡 partial · ❌ missing.
File refs are repo-relative. "Compete" = `app/` (Tournament competitor app);
"Dueliverse" = `duel/` (the new standalone dueling app).

## TL;DR
The sponsor system is ~85% built: schema, self-serve sign-up, Stripe
subscription billing + lifecycle webhook, a deep Mission Control admin (creative
review, targeting, analytics), and all placements wired **in Compete**. The real
work left is (a) **wiring Dueliverse** to the same backend, (b) **activating
dormant offerings**, (c) **local/geo targeting**, (d) an optional **sponsor
self-serve portal**, and (e) reserving the **"sponsor a duelist"** seam.

## Decisions (locked 2026-12-29, Brad)
1. **Video ads in Dueliverse: YES** — wire the Arena interstitial, tasteful + brand-safe + COPPA-respecting (minors present): keep creative review, make it skippable, reasonable frequency caps. (Real `<Video>` playback needs `expo-video`, a native dep Dueliverse doesn't yet have — Phase A ships the full data/tracking/skip/cap pattern with a branded interstitial; the VideoView swaps in when Dueliverse adds its video layer — a Brad-gated native rebuild.)
2. **Local geo targeting: BOTH** — add lat/lng + radius (`schools.lat/lng` + `nmao.miles_between`) AND keep the `states[]`/region arrays. (Phase C.)
3. **House "Dueliverse" merch: LINK-OUT for v1** — no in-app checkout; the Store stays link-outs.
4. **Sponsor self-serve portal: BUILD IT** — use the reserved `sponsors.auth_user_id`. (Phase D.)

## Build log — Phase A + B (2026-12-29, tsc green)
Dueliverse (`duel/`) is now wired to the shared sponsor backend (Compete-mirrored):
- **`duel/lib/sponsor.ts`** (new) — `storeProducts()`, `storeSponsors()`, `sponsorClick()`, `duelSponsor()`, `sponsorImpression()`, `sponsorAdWatch()`, `revealSponsor()`.
- **Merch** (`duel/screens/Merch.tsx`) — live directory from `store_products()` (grouped by sponsor) + `store_sponsors()` (profile/spotlight); house "Dueliverse" store pinned first; link-out + `sponsor_click('product_click')` on tap. "NEAR YOUR TEAM" now wired in Phase C (below).
- **Arena ad interstitial** (`duel/components/SponsorAd.tsx` + Arena wiring) — `duel_sponsor()` → impression + `ad_view`/`ad_skip`/`ad_complete` + `ad_click`, skippable after `min_seconds`, once-per-session cap. Renders a branded card (no `expo-video` in Dueliverse yet — see note).
- **Reveal end-card** (`duel/screens/Reveal.tsx`) — `reveal_sponsor()` "presented by" bookend, link-out store button.
- **Phase B migration** `20261229180000_store_sponsors_phase_b.sql` (new) — `store_sponsors()` RPC; flips `reveal_sponsor` + `sponsor_spotlight` offerings `live=true`.

**Needs Brad / follow-ups:** (1) real ad VIDEO playback needs `expo-video` (native dep + rebuild) — Phase A ships the full data/tracking/skip/cap; VideoView swaps in with the Dueliverse video layer. (2) Migration + EFs NOT deployed (Brad-gated). (3) Sponsor frames in Dueliverse deferred (needs the frame equip system — later slice). **Integration note for Phase C:** if its `store_products_near` adds columns, Merch reads `store_products()` today; wiring the `near_team` flag to the LocalBadge was completed at integration — see below.

## Build log — Phase C + D (2026-12-29, tsc green)

**Phase C — local sponsor geo ("near your team") — BUILT (migration, un-deployed):**
- Migration `20261229120000_sponsor_local_geo.sql`: `public.sponsors` gains a service area — `service_lat`, `service_lng`, `service_radius_miles` (null = off), `service_states text[]`.
- `nmao.sponsor_is_local(sponsor, lat, lng) → bool` (radius via `miles_between`; internal).
- `public.store_products_near(p_school_id)` → `store_products()` columns **+ `near_team`**, sorted local-first; `near_team` = within radius OR team-state ∈ `service_states`. Granted anon+authenticated.
- **Wired into Merch (integration):** `duel/lib/teams.ts` adds `mySchoolId()`; `duel/lib/sponsor.ts` adds `storeProductsNear(schoolId)` (graceful fallback to `store_products()` pre-deploy); `Merch.tsx` loads via it, sets `local` per sponsor, sorts local-first, lights the "NEAR YOUR TEAM" badge.
- **Admin — BUILT:** staff set the service area in `mission-control/sponsors.html` (sponsor detail → "Service area" card) via `admin_set_sponsor_service_area(sponsor, lat, lng, radius, states[])` (staff_can('sponsors')); `admin_list_sponsors` now also returns the service fields + `website` so the editor prefills. Migration `20261229200000_sponsor_service_area_admin.sql`.

**Phase D — sponsor self-serve portal — BUILT (route + migration, un-deployed):**
- `web/app/sponsor/portal/page.tsx` (new): magic-link sign-in to the sign-up email → `sponsor_self_claim()` (binds `auth.uid()` → own unclaimed `sponsors` row by verified email) → dashboard: status/tier, impression/click stats, editable profile + logo upload (reuses `sponsor-upload-url`), product manager bounded by `tier.product_slots` (edits re-enter review), Manage-billing button.
- Migration `20261229160000_sponsor_self_portal.sql` (new): 8 authenticated RPCs — `nmao.my_sponsor_id()`, `sponsor_self_claim/get/products/stats/update/upsert_product/delete_product`. **Security:** every RPC derives the sponsor from `auth.uid()` internally (no `sponsor_id` param); writes carry `and sponsor_id = my_sponsor_id()`; product edits reset `approved_at = null`. Cross-sponsor access is structurally impossible.
- **`sponsor-billing-portal` EF — BUILT** (`supabase/functions/sponsor-billing-portal`): resolves the sponsor from the caller's JWT (`sponsors.auth_user_id`, never a client id) and returns a Stripe billing-portal session for their `stripe_customer_id`. Un-deployed (Brad-gated). "Manage billing" falls back to support@nmao.us only when a sponsor has no `stripe_customer_id` yet.

**Remaining Brad-gated steps (nothing deployed/pushed):** `supabase db push` of the 4 new migrations (…120000 geo, …160000 portal, …180000 store_sponsors, …200000 service-area admin); deploy the `sponsor-billing-portal` EF (now written); `git push origin main`. Integration verified: `duel/` tsc green; migration SQL validated directly (the repo's `validate:schema` has a pre-existing pglite `storage.buckets` shim gap, unrelated to these files).

## Build log — Phase F: remaining placement offerings (2026-12-29, tsc green, DEPLOYED + VERIFIED)
Dueliverse now renders every placement offering that has a consumer surface:
- **sponsor_spotlight** — brand-story page (bio/gallery/links) in Merch via `sponsor_spotlight(sponsor)`; **discount_code** — "MEMBER OFFER" promo chip on it.
- **store_featured** — `store_sponsors()` returns `featured`/`has_spotlight`, pinned top + "★ FEATURED" badge (rank in entitlement config).
- **logo_banner** — "OUR SPONSORS" logo strip via `logo_banners()`.
- **title_sponsor** — "This season presented by X" banner (Arena) + "presented by X" on the Reveal header (`title_sponsor_season/event`, pre-existing).
- **sponsored_prize** — "Your prizes" + Claim in Profile (`my_prizes`/`claim_prize`, pre-existing; fulfillment → dojo).
- Migrations `…270000` (RPCs/cols + `admin_set_sponsor_spotlight` + `admin_set_store_featured` + live flips), `…280000` (`admin_sponsor_spotlight` staff read); MC editor in `sponsors.html`. Libs `duel/lib/{titles,prizes}.ts`, `duel/components/PrizeList.tsx`.
- Demo seeds `…290000`/`…300000` populate "Summit Pro Gear" (spotlight/promo/featured/logo/title/prize). Verified in sim: featured pin, spotlight page, DUEL15 chip, logo strip, season banner, prize claim round-trip.
- **Also built (Phase G):** `sponsored_challenge` (real-stat progress → badge/prize on completion), `giveaway_sampling` (first-come sampling → dojo), `newsletter_placement` (ops content pipeline, no app surface). See the Phase G log.

## Build log — Phase G: challenge / giveaway / newsletter (2026-12-29, tsc green, DEPLOYED + VERIFIED)
The three remaining offerings — the last ones that had no render surface — are built:
- **sponsored_challenge** — a sponsor-branded goal ("win 3 duels this season"). `nmao.challenge_metric(comp,metric,window)` computes progress from the REAL stats (duel_ratings / voter_stats cumulative; season/month windows count duels / duel_votes since the window start; win_streak = best_streak). `public.my_sponsor_challenges(competitor)` returns active challenges with progress and, when progress ≥ target, records completion and grants the reward — a badge via the existing `nmao.award_badge` engine and/or a sponsored prize (`prize_awards` → dojo) — idempotently. Profile `ChallengeList` shows progress bars + a green "✓ Done / Earned: …" state. Staff: `admin_upsert_sponsor_challenge` / `admin_list_sponsor_challenges`.
- **giveaway_sampling** — `sponsor_giveaways` + `giveaway_entries`; `open_giveaways` / `enter_giveaway` (race-safe stock grab, dojo routing, one per competitor) / `my_giveaway_entries`; staff `admin_upsert_giveaway` / `admin_list_giveaways` / `admin_fulfil_giveaway_entry`. Profile `GiveawayList` (Enter → "Entered — ships to your dojo").
- **newsletter_placement** — ops only, no app render: content on the entitlement config; `newsletter_placements()` (service_role + staff) feeds the email job; staff `admin_set_newsletter_placement` / `admin_newsletter_placement` / `admin_list_newsletter_placements`.
- Migrations `…310000` (giveaways), `…320000` (newsletter), `…330000` (challenges), `…340000` (demo seed on Summit Pro Gear). MC `sponsors.html` gained three subcards. Sim-verified as Ava: challenge "✓ Done" + a live "1/5 duel wins" bar, giveaway Enter round-trip.

## 1. Actors & surfaces
- **Sponsor (brand)** — self-serve sign-up at `web/app/sponsor/page.tsx` (+ `/return`);
  no post-signup portal yet (managed by staff).
- **Consumer (voter/competitor)** — Dueliverse now renders Store (live), Arena ad card, reveal end-card, sponsor frames, store-featured, logo-banner strip, spotlight page, promo code, season/event title, and prize claim. See §Placements.
- **Staff (Mission Control)** — `mission-control/sponsors.html` (777 lines): list, entitlements checklist, **creative review queue**, **targeting** (states/region/age) + **segment reach** estimate, products/ads/frames/titles/prizes, **analytics**, apply-tier, set-status.
- **Public** — `sponsors.html` (marketing/"become a sponsor"); verify it links to `/sponsor`.

## 2. Lifecycle, step by step

| Step | State | Where | Notes / what's needed |
|---|---|---|---|
| Discover ("become a sponsor") | 🟡 | `sponsors.html` → `/sponsor` | Confirm the funnel/CTA + SEO. |
| Sign up (company, contact, logo, ad video, store products, pick tier, agree to family-safe guidelines) | ✅ | `web/app/sponsor/page.tsx`, EF `sponsor-signup` | Creates **pending** sponsor; ad + products inserted **unapproved** (`approved_at` null). Rate-limited. |
| Choose tier / offerings | ✅ | `public_sponsor_tiers()`, `sponsor_offerings`, `sponsor_tiers` | Tiers bundle offerings (`tier_offerings`); à-la-carte add-ons via `admin_apply_tier`/`admin_set_entitlement`. |
| Pay (Stripe) | ✅ | EF `sponsor-signup` (self-serve sub) + EF `sponsor-checkout` (staff à-la-carte/bundle link) | Subscription Checkout; `success_url=/sponsor/return?status=paid`. |
| Upload assets | ✅ | EF `sponsor-upload-url` | Logo/ad-video/product images → public buckets. |
| Webhook links sub + grants tier offerings | ✅ | EF `stripe-webhook` (~L280–307) | Invoice paid → `sponsors.status='active'`; sub bad → `'lapsed'` (drops rotation); reactivates on next paid invoice. |
| Staff review / approve | ✅ | `mission-control/sponsors.html` → `admin_review_entitlement`, `admin_set_sponsor_status` | Creative queue gates ads/products live (`approved_at`). |
| **Placements render** | mixed | see §Placements | Only live/approved + active sponsor shown. |
| Impressions / clicks reporting | ✅ | `duel_sponsor_impression()`, `sponsor_click()`, `sponsor_events`, `admin_sponsor_analytics()` | Returns impressions, completion_rate, avg_watch, ad_clicks, product_clicks, ctr. |
| Renewal / lapse / suspend | ✅ | `stripe-webhook` + `admin_set_sponsor_status` | Auto lapse/reactivate; manual suspend/reject. |

### Placements (offering → surface → state)
| Offering (`sponsor_offerings`) | Surface | Compete | Dueliverse |
|---|---|---|---|
| `ad_space` (live) | Arena interstitial | ✅ `app/lib/duel.ts` | 🟡 branded card (expo-video rebuild pending) |
| `product_listing` (live) | Store | ✅ `app/lib/store.ts` | ✅ `duel/screens/Merch.tsx` (live) |
| `reveal_sponsor` | Reveal "presented by" end-card | ✅ `app/lib/revealSponsor.ts` | ✅ `duel/screens/Reveal.tsx` |
| `custom_frame` | Equippable branded frame | ✅ `app/lib/frames.ts` | ✅ `duel/lib/frames.ts` + `SponsorFramePicker` + VoteCard band (via additive `duel_sponsor_frames(uuid[])`) |
| `store_featured` (live) | Pinned top-of-store + ★ badge | ❌ | ✅ store_sponsors().featured, Merch |
| `logo_banner` (live) | "OUR SPONSORS" logo strip | ❌ | ✅ logo_banners(), Merch |
| `sponsor_spotlight` (live) | Brand-story page (bio/gallery/links) | ❌ | ✅ sponsor_spotlight(), Merch |
| `title_sponsor` (live) | Season banner (Arena) + Reveal header | 🟡 render TBD | ✅ title_sponsor_season/event |
| `sponsored_prize` (live) | "Your prizes" + Claim (Profile) | 🟡 render TBD | ✅ my_prizes/claim_prize |
| `sponsored_challenge` (live) | Progress bars → badge/prize on completion (Profile) | 🟡 render TBD | ✅ my_sponsor_challenges, ChallengeList |
| `discount_code` (live) | "MEMBER OFFER" promo chip on spotlight | ❌ | ✅ sponsor_spotlight() promo |
| `giveaway_sampling` (live) | First-come product sampling → dojo (Profile) | ❌ | ✅ open/enter_giveaway, GiveawayList |
| `newsletter_placement` (live) | Headline/blurb/CTA in the newsletter (ops, no app render) | ❌ | ✅ newsletter_placements() — email job + staff |

## 3. Gap analysis + phased build plan (lean: Brad+Claude)

**Phase A — Wire Dueliverse to what already exists** (highest ROI, low risk):
- Merch: replace mock with `store_products()` grouped by `sponsor_id`; tap → `Linking.openURL(product_url)` + `sponsor_click('product',null,id)`. (Contract already in `duel/screens/Merch.tsx` header.)
- Add Arena **ad interstitial** to Dueliverse (reuse `duel_sponsor()`/`duel_sponsor_impression()` — port Compete pattern), **gated on an open decision** (does the free app run video ads?).
- Add **reveal_sponsor** to Dueliverse Reveal, and **sponsor frames** to the clip pane (reuse Compete libs).

**Phase B — Activate dormant offerings** (flip `live=true` as each surface ships):
- `store_featured`: entitlement `config.featured=true, rank` → store orders featured first.
- `logo_banner`: store-home / leaderboard header slot.
- `sponsor_spotlight`: back the per-sponsor page with `config{bio,gallery[],links[]}`.
- `discount_code`: show code on sponsor page / checkout.

**Phase C — Local / geo targeting** ("near your team"):
- Data: add a sponsor **service-area** — recommend per-entitlement `config.geo = {lat,lng,radius_mi}` (targeting already lives on entitlements), or reuse `states[]`.
- Read: `store_local(p_viewer)` resolves viewer → team → `schools.lat/lng`, ranks/filters sponsors by `nmao.miles_between`. Powers the "NEAR YOUR TEAM" badge.

**Phase D — Sponsor self-serve portal** (optional; cuts staff load):
- `sponsors.auth_user_id` exists. Add sponsor login → manage own products/assets/billing (Stripe portal). Until then, management stays staff-side in MC.

**Phase E — "Sponsor a duelist"** → see §4 (reserve now, build later).

## 4. "Sponsor a duelist" — EXTENSION SEAM (reserve, don't build)
Goal: a future `duelist_sponsor` offering slots into the **same machinery** with
no core redesign. Where each piece lands:
- **Catalog**: one new `sponsor_offerings` row `('duelist_sponsor','Back a duelist','competition', …, live=false)`. Reserve the code name now; no behavior change.
- **Sign-up step**: optional "Back a duelist" panel in `web/app/sponsor` → competitor search → stores `competitor_id`.
- **Entitlement config** (reuse generic `sponsor_entitlements.config jsonb`): `{ competitor_id, placement_tier: 'corner'|'cornerman'|'headline'|'pay_forward', logo_url, accepted_by_duelist_at }`.
- **Checkout**: reuse `sponsor-checkout`/`sponsor-signup` line items (priced like any monthly offering). No new billing.
- **Placement read**: ONE new RPC `duelist_sponsor(p_competitor_id)` (mirror of `reveal_sponsor`) joined into Dueliverse **VoteCard clip pane**, **`duel/web/watch.html`**, and **Reveal** "sponsored by". This is the only new read primitive.
- **Review / targeting**: reuse `admin_review_entitlement` (creative) + `admin_set_entitlement_targeting`.
- **Guardrails (thread through)**: minor competitor → gate on the consent ladder (`duel-consent-moderation-model`), funds become **platform credit/gear, never cash**, no sponsor↔minor contact; **duelist accept/decline** before any logo shows (`accepted_by_duelist_at`); brand-safety via the existing creative queue; FTC "Sponsored by" disclosure.
- **Nothing precludes it today** — offerings/entitlements/config/targeting/review/checkout are generic. New primitives are only: a `competitor_id` in config, the per-competitor read RPC, and the accept/decline field.

### Pricing & broker fee — LOCKED (Brad, 2026-12-29)
- **Model: sponsor-side broker fee on top. The athlete receives 100% of the sponsorship amount; NMAO adds a flat 5% broker fee charged to the SPONSOR.** Sponsor pays `amount + 5%`; athlete (or their credit/gear allocation) gets the full `amount`; NMAO keeps the 5%.
  - Example: sponsor backs a duelist for $100 → sponsor is charged **$105**, athlete gets **$100**, NMAO broker fee **$5**.
- **Rationale:** deliberately chosen over skimming the athlete's side. Because many duelists are **minors**, "the platform takes a cut of money meant for a child" is both an optics and a legal hazard (state child-performer/Coogan trust laws, FTC disclosure). Charging the sponsor as the broker keeps the athlete whole and the fee honest. 5% (vs. the 10–20% market norm and NMAO's own 10% Partner override) is intentionally low — read as principled, not opportunistic.
- **Transparency requirement:** at checkout the sponsor sees `amount`, the `5%` fee, and the total before paying; the duelist/guardian sees the gross they will receive before accept/decline.
- **Minors:** the athlete's 100% still routes to **platform credit/gear, never cash** (per the consent model); the 5% is sponsor-side only — nothing is deducted from the minor's balance. Mechanism for minor funds + the broker fee must be confirmed with counsel alongside the COPPA package before this seam ships.
- **Implementation note (when built):** the 5% is a separate sponsor-charged line item / application-fee-style surcharge in `sponsor-checkout`, NOT a reduction of the duelist payout. The payout primitive pays the full backed amount. Never frame the fee as avoiding store/platform fees. Cross-ref: [[tournament-pricing-model]], [[partner-program-and-pricing]], [[duel-consent-moderation-model]].

## 5. Open decisions for Brad
1. **Dueliverse ads**: run `ad_space` video interstitials in the free app (like Compete), or keep Dueliverse ad-light and monetize via store + duelist-sponsor only?
2. **Local targeting**: sponsor service-area as `lat/lng+radius` (true "near me") vs reuse `states[]`/region?
3. **House merch** (Dueliverse "Dueliverse" store): in-app Stripe checkout vs link-out like sponsors for v1?
4. **Sponsor portal**: build self-serve management now, or keep staff-managed via Mission Control for v1?
5. **Duelist-sponsor**: brand-first or fan-first at launch? one sponsor per duelist or a stack? For minor duelists, hide until guardian consent (recommended) or allow pay-it-forward only? *(Pricing RESOLVED — see §4 "Pricing & broker fee": athlete 100%, +5% sponsor-side broker fee.)*
