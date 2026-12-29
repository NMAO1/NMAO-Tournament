# NMAO Duel — standalone product spec

**Status:** design spec, 2026-12-08. NOT a greenfield build — a *repackage* of the dueling engine that already lives inside the Compete (Tournament) app. Backend: Tournament Supabase project `oxzuavpyoetchwebdejp`, `nmao`/`public` schema. This doc is written to be handed to a future chat as the single source of truth for the standalone Duel product.

> One-line definition: **a free, viral, head-to-head martial-arts video app where the crowd votes, funded entirely by sponsorship.** It is the easiest sell, the most shareable surface, and the on-ramp to NMAO's first honest revenue stream. Pitch deck: artifact `12483f3f-74e6-4cc8-b862-8cd26690ee7f` ("NMAO Duel — the free product that starts the revenue").

---

## 1. Why this exists (the thesis)

The biggest consumer products of the last 20 years solved a universal problem **for free**, grew a huge audience, then sold the attention (YouTube, TikTok, Twitch). Dueling is that move for martial arts: free removes the adoption barrier → viewership climbs → sponsorship becomes real monthly money.

Four jobs it does for a school: **constant competition** (a reason to compete every week), **engagement** (families tune in), **student spotlight** (every kid gets a stage), **revenue** (sponsorship from day one).

**The key feasibility fact:** we are not building dueling. The engine is already shipped inside Compete (see §4). Standalone Duel is a *thin new client over the existing backend* plus a deliberate monetization swap (free-to-consumer, sponsor-funded — see §10). Treat anything that reads "build" below as "extract, refine, and re-skin" unless marked NEW.

---

## 2. Product principles (hold these firm)

- **Single product.** One app, one offering, one sentence: "martial artists duel, the crowd votes." Focus is the advantage. Do not bundle.
- **Free to the consumer.** No competitor paywall in the standalone product (diverges from Compete's `duel_memberships` duelist subscription — see §6).
- **Revenue-generating** via sponsorship only (§10). Never charge kids for power or cosmetics.
- **Minimal overhead. No medals.** Digital-only, no physical fulfilment. (Distinct from the Tournament **Medallion** collectible, which is a *separate* product with its own economics — do not blur them.)
- **Scalable to millions by replication.** The template refills with other verticals (§13).
- **Global from day one.** Multi-country is a design constraint throughout, not a retrofit (§12).
- **Safe by design** (§9). The architecture, not moderation, is what prevents harm — and that is the moat.
- **The upsell is earned, never pushed.** Ask once ("want to hear our other offerings?"); yes → one leading question framing a problem Membership or Accreditation solves; no → drop it. Pestering burns the goodwill the free product bought.

---

## 3. Relationship to Compete / Tournament

Compete is the 5-tab Tournament competitor app (duel + judged-entry + arena + leaderboard + reveal). Dueling is one section of it. Standalone Duel **extracts that section** and stands it up as its own app + its own social-first brand, sharing Compete's backend.

- **Same backend, same data.** Duels created in the standalone app and in Compete are the same `duels` rows, same ratings, same votes. A competitor is one `competitors` record either way.
- **Why not a fork:** a fork doubles maintenance forever. Keep ONE engine; ship a second, thinner client.
- **Brand decision (OPEN, §17):** NMAO-stamped vs. its own punchy consumer brand lightly tied to NMAO. Viral consumer apps usually want their own identity.

---

## 4. Scope — surgical extraction (keep / reimagine / cut / add)

What already exists in the Tournament repo (`NMAO-Tournament`), proven:

| Area | Real implementation | Standalone action |
|---|---|---|
| Duel lifecycle | `duels` (status: pending→accepted→live→voting→complete / no_contest; `moderation_status` ok/under_review/removed; `type` kata\|weapon) | **Keep** |
| Matchmaking | `duel_faceoff()` + `duel_ratings` (ELO, default 1200) — random pairing within a rating band; cold-start handled via the vote/queue path | **Keep** (this IS the "self-regulating fair match") |
| Voting | `duel_votes` (one per duel per competitor, `watched` watch-to-vote gate, `choice` challenger\|opponent, `encouragement_code` preset-only) + `duel_vote_queue()` feed | **Keep + extend** (§8) |
| Voter progression | `voter_stats` (votes_cast, daily `streak`, `correct`/`qualified`/`accuracy` = prediction accuracy, "Sharp-Eye") | **Keep + surface** — this already powers "Called it" and vote streaks (§8) |
| Settlement / reveal | `nmao.settle_duel()`, `duel_reveal()`, `my_duel_results()` | **Keep** |
| Moderation | `duel_reports` (preset reason codes, no free text) + `resolve-duel-report` EF + `moderation_status` | **Keep** |
| Billing | `duel_memberships` (duelist subscription, guardian = billing holder) | **Suspend/bypass** for the free product (§6, §10) |
| Living frames / badges | frame + badge award engine (see `[[living-frames]]`, `[[badge-engine-coverage]]`) | **Keep**, drive cosmetics |
| Stickers | `STICKERS-SPEC.md` (not built) | **Add** per that spec (§9) |
| Team page | — | **NEW** (§9) |
| Social page + content pipeline | — | **NEW** (§12) |
| Sponsorship inventory | menu exists (`NMAO-SPONSOR-MENU.md`); frames are a placement | **Add/wire** (§10) |

**Cut for v1:** the duelist paywall (free product), any physical-reward flow, anything that assumes the full 5-tab Compete IA.

---

## 5. Architecture

- **Backend:** reuse Tournament Supabase `oxzuavpyoetchwebdejp`. No new project. All dueling tables/functions/EFs above are the contract.
- **Client:** a thin app. Options (OPEN, §17): (a) a new lean RN/Expo app in the `nmao3` EAS org (matches Compete's stack, see `[[tournament-compete-appstore-submission]]`), or (b) a web-first PWA for fastest viral distribution + share links, app later. Recommendation: **web-first for the viral loop + share URLs, native wrapper as fast-follow.**
- **Auth & identity:** competitors are `competitors` rows; guardian is the billing/consent holder (already modeled in `duel_memberships.stripe_customer_id` comment: "guardian is the billing account holder (COPPA)"). Standalone uses the same guardian-consent identity, minus billing.
- **Shared EFs:** `resolve-duel-report`, plus the vote/faceoff/settle RPCs. New EFs only for NEW surfaces (stickers, social publishing, sponsor impression logging).
- **Realtime:** duel voting + reveal use Supabase realtime (as Compete does).

---

## 6. Data model notes (what diverges)

The dueling tables in §4 are the model; read `supabase/migrations/20260812000000_dueling_core.sql` for exact DDL. Standalone-specific notes:

- **`duel_memberships` is bypassed, not deleted.** The free product gates nothing behind it. Keep the table so Compete's paid duelist tier is unaffected; the standalone client simply never checks it. (If a future "pro duelist" cosmetic tier appears, it reuses this table — but never pay-to-win.)
- **`encouragement_code`** on `duel_votes` is the safe-sticker precursor (preset enum, never free text). The stickers layer (§9) builds on this.
- **`voter_stats.accuracy`** already computes prediction accuracy (`correct / qualified`). "Called it" is a *surfacing* job, not new math.
- **NEW tables needed:** teams/roster (`duel_teams`, `team_members` — see §9), sticker tables (per `STICKERS-SPEC.md`), sponsor impression log (`sponsor_impressions` — duel_id, placement, segment, ts), social-post queue (if publishing is in-app). Mirror the existing `*_config` pattern for anything tunable.

---

## 7. Core loops & information architecture

Two loops drive everything. Keep the IA tiny.

**A) The compete loop (creator):** record a duel clip (kata or weapon) → matched to an opponent near your rating → both clips go live → crowd votes → reveal → rating + streak update → earn stickers/frame progress → share the reveal.

**B) The vote loop (audience — the volume game):** open app → `duel_vote_queue()` serves duels → watch (watch-to-vote gate) → vote challenger/opponent → optionally send a preset encouragement/sticker → streak + accuracy update → next duel. This loop is where viewership (= sponsor impressions) is created, so it must be frictionless and endless.

**Screens (minimum viable IA):**
1. **Arena / feed** — the vote queue (hero surface).
2. **My duels** — create, status, results (`my_duel_results()`).
3. **Team** — roster + standings (§9).
4. **Profile** — rating, streaks, frame, sticker book, Fan Favorite stat.
5. **Reveal** — the cinematic monthly/weekly reveal (reuse `[[monthly-reveal-ceremony]]`).

---

## 8. Voting incentives (make them vote, and vote often)

Votes are the heartbeat and the sponsor's impressions. Reward the *act* of voting, never *who* you vote for (integrity). Most of this is surfacing `voter_stats`:

- **Vote streaks** — daily `voter_stats.streak`; escalating sticker/cosmetic drops.
- **Voter XP / rank** — a status ladder for superfans (derive from `votes_cast`).
- **"Called it"** — predict the crowd winner before reveal; scored by `voter_stats.correct`/`accuracy` ("Sharp-Eye"). Already computed.
- **Voter-only rewards** — frames, raffle entries, early access gated to active voters.
- **Weekly voter leaderboard** — a board of its own.
- **Integrity rails (mandatory):** one vote per duel per competitor (DB unique constraint already exists), watch-to-vote (`watched`), vote stays private, rewards decoupled from the tally — removes vote-buying/collusion. Ties to `[[tournament-vote-integrity]]`.

---

## 9. Gamification layer

Four progression layers, deliberately different (see `STICKERS-SPEC.md` §1):

1. **Badges** — fixed achievements (existing engine, `[[badge-engine-coverage]]`).
2. **Living frames** — your border, auto-evolving with a metric (`[[living-frames]]`); also a sponsor placement.
3. **Stickers** — player-chosen + socially transferable; capped giftable wallet (give to make room), earned Honors bound to you, Fan Favorite board. Full design in `STICKERS-SPEC.md`. Builds on `duel_votes.encouragement_code`.
4. **Team page (NEW)** — roster with students' names + profile shots, dojo-vs-dojo standings, team forms. Turns individuals into a crew with something to defend; retains the middle/bottom of the ladder. NEW tables `duel_teams`, `team_members`.

Daily-loop mechanics to add: streaks, dailies/weeklies ("watch 5 duels", "vote in a weapons event"), collections/sets, a rotating weekly featured event. Event-format expansion: musical forms, weapons (bo/nunchaku/sword/kama), tricking/XMA ("special effects"), breaking, team forms, seasonal/themed events — each a new leaderboard board + division config.

**Hard line:** no pay-to-win, never charge kids for power or cosmetics. Reward drops can be *sponsor-funded* (§10), not kid-funded.

---

## 10. Safety & COPPA by design (the moat)

The product has **no channel for harm** — this is architecture, not moderation, and it is a genuine competitive advantage (a viral kids' video app that structurally can't host bullying is rare, and exactly what parents/schools trust).

- **No direct contact.** No competitor↔competitor or voter↔competitor messaging exists. Nothing to moderate.
- **No full names.** Minimal, team-based identity — you represent a dojo, not an exposed personal profile.
- **Preset-only expression.** `encouragement_code` and `duel_reports.reason` are enums; no free text, no custom images, no real-money trade (also the sticker library is curated art only).
- **Fair matchmaker.** `duel_ratings` keeps opponents close in skill; every bout feels winnable. Worst case for a kid is "fewer votes" — and a team softens even that.
- **Guardian consent + billing holder** already modeled; parental consent gates a minor going public. **This consent/moderation model is the #1 gate — finalize it before client code** (NMAO's #1 legal exposure is COPPA; reuse the 8 UGC-safety precautions from `[[tournament-ugc-safety-1-2]]`). **Full design: `DUEL-CONSENT-MODERATION-MODEL.md`** — the free model breaks Compete's payment-based VPC, so it specs a non-monetary VPC (e-sign release + $0 card auth), three separate consents (data / public-display / commercial), and a revocable gate ladder.
- **Moderation:** `duel_reports` (preset reasons) + `resolve-duel-report` EF + `duels.moderation_status`.
- **Content integrity:** weekly dueling hash-dedup prevents video reuse (`[[video-integrity-anti-reuse]]`).

---

## 11. Monetization — sponsorship only

Free to the consumer; the audience is monetized, not the family. Inventory from `NMAO-SPONSOR-MENU.md` (prices are calibration starting points — set to market):

- **Tiers:** Local Supporter $250–500/event · Regional $1.5k–3k/season · Season $6k–15k/season · Title $25k+/season. Targetable by age/region/event; category exclusivity at Season+.
- **À la carte:** duel interstitial (pre-vote), sponsored prize, event/division naming, collectible sponsored frame, monthly-reveal feature, store placement, engagement report.
- **NEW surfaces:** social page + highlight reels (biggest viewership), **local-business self-serve tier** (the wedge a salesperson works daily), sponsored challenge/reward drops (monetizes gamification without charging kids).
- **Impression logging** (`sponsor_impressions`) powers the engagement report that justifies renewals.
- **GTM:** one **head of sponsorship** — strong hourly base + commission + ambassador override on every account across all future NMAO products (same model as `[[partner-program-and-pricing]]`). Sells local businesses around each dojo first.

---

## 12. Content engine & cold-start

Virality dies if the feed is ever empty. Rules:

- **Seed bank before launch:** 20–40 hero-edited "super-saiyan" duels ready day one. This is a launch gate, not a nice-to-have.
- **The video editor is the engine,** not a side task — the overseas short-form editor already being hired (`[[va-hiring-kit]]`) feeds this.
- **One social page, one brand, one feed.** Adorable edits of the younger kids, intense edits of the older/advanced. The social page is itself sponsor inventory.
- **Share loop:** every reveal is a shareable clip with a link back into the app.

---

## 13. Replication & multi-country

- **One template, endless arenas.** The same engine refilled with: dance, music, gymnastics, cheer, spoken word, esports, … Dueling (martial arts) ships **first** because it's the easiest sell and starts sponsor revenue.
- **The upsell ladder:** Duel (free, viral) → Membership → Tournament → Accreditation — offered only on the permission-based "ask once" motion (§2).
- **Global from day one:** i18n (string externalization), currency-aware sponsorship + any future paid tiers, region-targeted sponsorship (the menu already targets by region), and region-aware content moderation/consent rules. Cheap to design in now, very expensive to retrofit.

---

## 14. Team & roles (lean by design)

- **Social media manager** — runs the single page, posting cadence, community.
- **Video editor** — the content factory (super-saiyan edits, highlight reels); the viral loop runs on their output.
- **Head of sponsorship** — the revenue hire (§10).
- Engineering stays Brad + Claude (`[[nmao-lean-team-roles]]`).

---

## 15. Metrics (north-star)

Not downloads. Track: **duels created/day**, **votes cast/day**, **watch-through rate** (the sponsor number), **viral coefficient K** (shares→installs), **DAU + streak retention**, **Fan Favorite distribution** (ladder-middle engagement), **sponsor-impression inventory filled vs. sold**.

---

## 16. Phased roadmap

- **v0 — Extraction:** stand up the thin client over the existing backend; dueling + voting + reveal working end-to-end, free (no `duel_memberships` gate). Seed content bank. Lock the consent/moderation model FIRST.
- **v1 — Free launch + social page:** one brand, one feed, share loop, hero-edit bank. North-star = duels+votes/day. No monetization.
- **v2 — Gamification:** stickers v1 (earn+place), vote streaks, dailies, team page, Fan Favorite. Then gifting/crews/"Called it" surfacing.
- **v3 — Sponsorship on:** wire the menu + impression logging + local self-serve tier; hire head of sponsorship; refine pricing on real audience numbers.
- **v4 — Replication:** second vertical (dance/music/gymnastics) on the same engine; multi-country rollout.

---

## 17. Open decisions (Brad)

1. **Brand:** NMAO-stamped vs. its own consumer brand?
2. **Client:** web-first PWA (rec, for the viral/share loop) vs. native RN/Expo first?
3. **Consent model specifics:** verifiable parental consent method + likeness/publicity release flow (gates everything — do first).
4. **Duel formats at launch:** kata + weapon only (as built), or add tricking/musical/team at launch?
5. **Interstitial pricing:** impression-based vs. flat (carried over from the sponsor menu's open item).
6. **Free forever vs. a later optional pro-cosmetic tier** (never pay-to-win) — park, but decide the principle.

---

## 18. Related

Specs/docs: `DUEL-CONSENT-MODERATION-MODEL.md` (the #1 gate), `STICKERS-SPEC.md`, `NMAO-SPONSOR-MENU.md`, pitch deck artifact `12483f3f-74e6-4cc8-b862-8cd26690ee7f`.
Code: `supabase/migrations/20260812000000_dueling_core.sql` (+ `_duel_queue_search`, `_duel_vote_queue_photo`, `_duel_reveal_rating_and_results`, `_quickwins_events_faceoff`), EF `resolve-duel-report`.
Memory: `[[nmao-dueling-redesign]]` (matchmaking RANDOM, cold-start), `[[tournament-vote-integrity]]`, `[[living-frames]]`, `[[badge-engine-coverage]]`, `[[monthly-reveal-ceremony]]`, `[[video-integrity-anti-reuse]]`, `[[tournament-ugc-safety-1-2]]`, `[[partner-program-and-pricing]]`, `[[va-hiring-kit]]`, `[[nmao-lean-team-roles]]`, `[[tournament-pricing-model]]` (never frame as "avoiding Apple fees"), `[[nmao-product-separation]]`.
