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

## 1. Actors & surfaces
- **Sponsor (brand)** — self-serve sign-up at `web/app/sponsor/page.tsx` (+ `/return`);
  no post-signup portal yet (managed by staff).
- **Consumer (voter/competitor)** — sees placements: Store (Compete `app/screens/Store.tsx` ✅ / Dueliverse `duel/screens/Merch.tsx` 🟡 mock), Arena **ad interstitial** (Compete ✅ / Dueliverse ❌), **reveal sponsor** (Compete ✅ / Dueliverse ❌), **sponsor frames** (Compete ✅ / Dueliverse ❌), leaderboard/logo banner ❌.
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
| `ad_space` (live) | Arena interstitial video | ✅ `app/lib/duel.ts` `duel_sponsor()`/`_impression()` | ❌ not wired |
| `product_listing` (live) | Store | ✅ `app/lib/store.ts` `store_products()`+`sponsor_click` | 🟡 `duel/screens/Merch.tsx` **mock** |
| `reveal_sponsor` | Monthly reveal "presented by" | ✅ `app/lib/revealSponsor.ts` `reveal_sponsor()` | ❌ |
| `custom_frame` | Equippable branded frame | ✅ `app/lib/frames.ts` | ❌ |
| `store_featured` | Pinned top-of-store | ❌ not live | ❌ |
| `logo_banner` | Store home / leaderboard / header | ❌ not live | ❌ |
| `sponsor_spotlight` | Brand-story page | ❌ not live (the per-sponsor page now exists in Dueliverse UI) | 🟡 UI exists, not backed |
| `title_sponsor` | "presented by" on round/season | 🟡 `sponsor_titles` + `admin_set_title`; render TBD | ❌ |
| `sponsored_prize` | Champion prize | 🟡 `sponsor_prizes` + award/fulfil RPCs | ❌ |
| `sponsored_challenge` | Branded badge/goal | ❌ | ❌ |
| `discount_code` / `giveaway_sampling` / `newsletter_placement` | audience | ❌ | ❌ |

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

## 5. Open decisions for Brad
1. **Dueliverse ads**: run `ad_space` video interstitials in the free app (like Compete), or keep Dueliverse ad-light and monetize via store + duelist-sponsor only?
2. **Local targeting**: sponsor service-area as `lat/lng+radius` (true "near me") vs reuse `states[]`/region?
3. **House merch** (Dueliverse "Dueliverse" store): in-app Stripe checkout vs link-out like sponsors for v1?
4. **Sponsor portal**: build self-serve management now, or keep staff-managed via Mission Control for v1?
5. **Duelist-sponsor**: brand-first or fan-first at launch? one sponsor per duelist or a stack? For minor duelists, hide until guardian consent (recommended) or allow pay-it-forward only?
