# NMAO Duel — build blueprint

**Status:** build blueprint, 2026-12-28. The concrete technical plan for building the standalone Duel app, written to be locked from the start. Companion to `DUEL-STANDALONE-SPEC.md` (product), `DUEL-CONSENT-MODERATION-MODEL.md` + `DUEL-GUARDIAN-CONSENT-FLOW.md` (consent/safety). Backend: Tournament Supabase `oxzuavpyoetchwebdejp` (shared with Compete — all changes additive).

> **The vision this serves (Brad):** a free, team-based, crowd-voted performance-dueling platform that scales across verticals. Stage 1 martial arts → Stage 2 dance/music/gymnastics → Stage 3 any solo-judgeable practice → Stage 4 intermingle verticals, weighted against each other, for massive prizes. Free to sign up; you must belong to a team; attractive even to pure voters. Native on Android + iPhone from day one.

---

## 1. Platform architecture (codified)

**Decision: React Native / Expo — one codebase, both app stores, simultaneously.** Plus a thin web "watch & vote" surface for shared clips.

- **Why RN/Expo (not web-first PWA):** both stores from one codebase, real app-store presence (a concrete selling point to schools), native push, native video capture/playback, and it matches infrastructure NMAO already runs twice (`[[nmao-mobile-rewrite]]` Member+Staff live on both stores via EAS; Compete RN). This reverses the earlier interim "web-first" lean once "both platforms + large scale + school-sold" became hard requirements.
- **Native app = the full experience:** compete, vote, team, profile, reveal.
- **Thin web page = the viral loop:** a shared duel link opens in any browser (watch + cast one vote) with a "Get the app" CTA. Preserves frictionless sharing without sacrificing native. The guardian consent page (`consent/index.html`) is already web and fits here.
- **EAS / org:** mirror Compete's setup — **`nmao3` org, robot access token** for CI builds (`[[tournament-compete-appstore-submission]]`, `[[tournament-ugc-safety-1-2]]`). Decide: a brand-new Expo project vs. a second entry point in the Compete app. Recommendation: **separate Expo app** sharing a `packages/`-level lib + the design tokens, so Compete and Duel ship independently.
- **Shared code:** the `app/lib/*` RPC wrappers (duel.ts, consent.ts, etc.) and `@nmao/design-tokens` are reused, not forked.

**App-store note:** Duel is a UGC app with minors — it faces the same Apple 1.2 / Google Families gates as Compete. Reuse the 8-precaution mapping wholesale (`[[tournament-ugc-safety-1-2]]`).

---

## 2. The scale principle: build vertical-agnostic now, launch martial-arts-only

The engine already leans data-driven, so generalizing is extending data, not rewriting logic. Do the four generalizations below **in the data model now**, even though Stage 1 ships martial-arts-only. Retrofitting a discipline dimension after launch is the expensive path.

### 2.1 Add a `discipline` dimension (Stage-1 work, enables Stages 2–4)
- New reference table `disciplines` (e.g. `martial_arts`, `dance`, `music`, `gymnastics`, …), each with display + config.
- Tag **teams**, **event_types**, and **division schemes** with `discipline`. (`event_types.discipline` exists today but is martial-arts-scoped `forms|weapons` — widen the concept to a vertical taxonomy, or nest: discipline → event family → event.)
- Everything downstream (matchmaking, boards, sponsor targeting) filters by discipline. Stage 1 seeds only `martial_arts`.

### 2.2 Generalize "school" → "team / org"
- A competitor **must belong to a team** (the vision's requirement). Today that's `school_id`. Keep the column, broaden the concept: a team has a `discipline` and a type (dojo / studio / club / independent).
- Matchmaking stays **within (discipline × level × age × event)** so every bout is fair and like-vs-like — the existing `request_duel` dimensions (declared_rank, age_bracket, event, geo) generalize directly; "rank" becomes a per-discipline **level** scale.
- The join-by-code funnel (`[[competitor-school-join-funnel]]`) generalizes to any team type — this is the distribution engine (§4).

### 2.3 Decouple "voter" from "competitor" (first-class voter identity)
- Today voting is tied to competitor records (`voter_stats` keyed to `competitor_id`). To make Duel "attractive even to only voters," a **pure spectator** must be able to sign up, vote, build streaks + accuracy, and climb the voter leaderboard **without ever competing**.
- Model change: a `user`/`fan` identity that can vote; `competitor` becomes an opt-in performer role layered on top. Scope the migration carefully — it touches `voter_stats`, `duel_votes.voter_*`, and the voter leaderboard. **This is the highest-leverage model change for scale** (voters are unbounded; competitors are not).

### 2.4 Cross-vertical prize engine — design now, build at Stage 4
- **Never compare raw performance across verticals** (a kata vs a ballet solo is not objectively rankable).
- Compare **normalized standing**: ELO is already vertical-neutral, so a top-of-pool dancer and a top-of-pool martial artist are directly comparable *as standings*.
- Mega-prize mechanic: seed a cross-vertical bracket by **normalized standing** (e.g. top X% of each discipline) and decide it by **crowd vote** among each vertical's champions. Crowd-vote resolution sidesteps the apples-to-oranges judging problem entirely and is on-brand (the crowd already decides duels).
- Codify the config shape now (a `prize_events` / cross-vertical standings config) even though the engine is Stage 4.

---

## 3. Phased replication roadmap

| Stage | Scope | New build beyond prior stage |
|---|---|---|
| **1** | **Martial arts only.** Free, team-based, crowd-voted dueling on native iOS+Android. | Thin RN client over existing engine; consent substrate live; discipline dimension seeded with `martial_arts`; first-class voter identity; team model; seed content bank. |
| **2** | **Dance, music, gymnastics.** | Seed new `disciplines` + their level/event/division taxonomies; onboard studios via the (generalized) join funnel; per-discipline leaderboards; discipline-aware content/social. |
| **3** | **Any solo-judgeable practice** (spoken word, cheer, tricking, …). | Mostly configuration — new discipline rows + taxonomies. Proves the engine is truly generic. |
| **4** | **Intermingle — cross-vertical weighted mega-prizes.** | The normalized cross-vertical prize engine (§2.4); cross-vertical crowd-vote finals; large sponsor-funded prize pools. |

Each stage multiplies sponsor inventory (new audiences) and distribution (new teams recruiting their own members). Monetization stays sponsorship-only; free to the user throughout.

---

## 4. The distribution engine (why "free + team" is the growth model)

"Free, but you must belong to a team" is not just pricing — it's acquisition:
- A school/studio that joins **recruits its own members onto the platform** (join code → pending → approve), so each team is a batch of users + a content source + a sponsor-sellable local audience.
- This is the school-facing selling point: *a free, safe, moderated way to give every one of your students a stage and your dojo a spotlight.*
- Voters scale independently of competitors (§2.3) — the viewership (= sponsor impressions) comes from the voter base, not the performer base.

---

## 5. Reuse map — what already exists (do not rebuild)

| Capability | Where | Duel action |
|---|---|---|
| Duel lifecycle, matchmaking queue, ELO | `duels`, `duel_queue`, `duel_ratings`, `request_duel` | Keep; generalize matchmaking dims to discipline×level×age×event |
| Voting, watch-to-vote, accuracy/streaks | `duel_votes`, `voter_stats`, `duel_vote_queue` | Keep; decouple voter identity (§2.3) |
| Settlement + reveal | `settle_duel`, `duel_reveal`, `my_duel_results` | Keep |
| Moderation + eject | `duel_reports`, `moderation_status`, `resolve-duel-report`, ban cols | Keep |
| Name masking / privacy | `display_name()`, private photo bucket, signed video URLs | Keep |
| Consent/safety substrate | `consent_requests`, 4 EFs, consent page, `duel_gate_state()`, `AskParentPrompt` | Keep; wire + flip after counsel |
| Team join funnel | join-by-code → pending → approve | Generalize to any team type |
| Client RPC wrappers + tokens | `app/lib/*`, `@nmao/design-tokens` | Share into the new RN app |

---

## 6. Build sequence (dependency-ordered)

**Track A — Legal (longest pole, start day 1, runs in parallel):** counsel sign-off on the two VPC methods (e-sign + $0 card). Nothing ships to real users until this clears; the `DUEL_CONSENT_ENABLED` flag enforces it. (`[[nmao-legal-prep-2026-08-22]]`.)

**Track B — Data-model generalization (do before client, cheap now):**
1. `disciplines` table + tag teams/events/divisions; seed `martial_arts`.
2. Generalize school→team concept (keep `school_id`, broaden meaning + add discipline/type).
3. First-class voter identity (decouple from competitor).
4. Cross-vertical prize config shape (stub, not wired).

**Track C — Consent substrate finish (behind the flag):** Path A inline-at-signup consent; wire `AskParentPrompt` into the duel-attempt flow; fold the `§A` gate into the live `request_duel`; deploy EFs (flag off); test the full link flow on test accounts.

**Track D — The RN client (the big build):** new Expo app (nmao3), shared lib + tokens; screens: Arena/vote feed (hero), My Duels (create/status/results), Team (roster + standings), Profile (rating/streaks/frame/stickers), Reveal. Free — no paywall. Voter-first onboarding.

**Track E — Thin web watch/vote page:** shareable duel links → browser watch + one vote + "Get the app."

**Track F — Content seed bank (launch gate):** 20–40 hero-edited martial-arts duels so the feed is never empty day one; feed from the overseas editor hire (`[[va-hiring-kit]]`).

**Later (Stage 2+):** gamification (stickers, team page, streak drops), sponsorship wiring (menu + impression logging + head-of-sponsorship hire), additional disciplines.

---

## 7. Realistic one-week target (Brad off, high gear)

Finishable in a week (all code; launch itself waits on counsel + seed content):
- Track B data-model generalizations (1–4), additive migrations.
- Track C consent substrate end-to-end behind the flag + tested.
- Track D client scaffolded and running over the real backend (vote + create + reveal working).
- Track A kicked off day 1; Track F briefed to the editor so edits render in parallel.

**Not compressible into 7 days:** a live public launch — gated by counsel sign-off (Track A) and a stocked seed bank (Track F). Plan the build week to end with "everything is built and tested behind the flag," then flip when legal + content are ready.

---

## 8. Open decisions

1. **Separate Expo app vs. second entry point in Compete** (rec: separate app, shared lib).
2. **How aggressively to generalize at Stage 1** — minimum is the `discipline` column + voter decoupling; the cross-vertical engine is config-only until Stage 4.
3. **Brand** — NMAO-stamped vs. its own consumer brand (carried from `DUEL-STANDALONE-SPEC.md`).
4. **"Independent" competitors** — is a team always required, or is there a default/independent team for solo practitioners with no school? (Vision says team-required; confirm the edge case.)
5. **Consent VPC method** — the standing `[COUNSEL]` gate for all of the above.

---

## 9. Launch readiness — what to prepare (ship fast + well done)

**Principle:** shipping fast = starting the slow, out-of-your-control items on day 1 in parallel with the build. Three long poles are **not code** — counsel, app-store review, seed content — and each can run concurrently with everything I build. "Well done" = the quality gates in (E) are not skipped for speed.

### A. Long-lead — start TODAY (mostly Brad)
- **Counsel.** Sign-off on the two VPC methods (e-sign + $0 card) **and** a Duel-specific privacy policy + consent copy — the existing `legal/video-consent-waiver.html` is scoped to paid Tournament competition; a free, publicly-voted product needs its own. Package exists: `~/Desktop/NMAO-Assets/NMAO-Legal-Prep/` (`[[nmao-legal-prep-2026-08-22]]`). **This is the gate that holds the launch; every day it isn't started is a day added to the end.**
- **App-store records.** Create a NEW app on App Store Connect + Play Console (separate from Compete's ASC 6812842694). Apple **Guideline 1.2 (UGC with minors)** review is strict — budget 2–3 review cycles. Prep now: the 8-precaution review notes (`[[tournament-ugc-safety-1-2]]`), demo/review accounts, age-rating questionnaire answers (answer honestly → youth rating, not reflexive 18+), Apple privacy labels + Google Data Safety form.
- **Brand + store art.** Lock the name/identity (NMAO-stamped vs own consumer brand), then produce icon, splash, and store screenshots. Blocks both the listing and the client shell.
- **Seed content (launch gate).** Source raw duel footage and brief the editor (`[[va-hiring-kit]]`) so 20–40 hero edits render *during* the build week. Decide where the raw footage comes from (your school? demo competitors?).

### B. Decisions to lock this week (cheap, unblock the build)
- Separate Expo app vs. Compete entry point (rec: separate).
- Brand / app name.
- Bundle ids / app names (e.g. `us.nmao.duel`).
- Team-always-required vs. a default "independent" team.
- Launch geography = **US-only first** (simplest COPPA posture).
- Stage-1 disciplines = `martial_arts` only.

### C. Accounts / secrets / infra to provision (Brad provisions; I stub)
- **EAS:** new app under the `nmao3` org + build creds; Apple Team ID `BYS8GWQB7Y`, an APNs key (push), an ASC API key; Play service account already exists (`[[play-developer-api-access]]`).
- **EF secrets:** `STRIPE_PUBLISHABLE_KEY` (new), `RESEND_API_KEY`, `EMAIL_FROM`, `CONSENT_URL`, and `DUEL_CONSENT_ENABLED` (stays `0` until counsel clears).
- **Domains/DNS:** `consent.nmao.us` + the brand / web-watch-vote domain (GitHub Pages).
- **Deep links:** `apple-app-site-association` + Android `assetlinks.json` so a shared web clip can hand off to the app — and fix the known AASA Team-ID punch item (`[[presubmission-systems-check-2026-08-20]]`).
- **Supabase:** CLI already linked for `db push` (`[[tournament-db-connected]]`); EF deploy preserves `verify_jwt` (`[[ef-deploy-verify]]`).

### D. What I build in parallel (no external blockers)
- Track B migrations (disciplines, voter decoupling, team generalization) — additive.
- Track C consent substrate finished behind the flag + tested.
- Track D RN client skeleton + core screens over the real backend.
- Track E thin web watch/vote page.
- Store-listing copy + the 1.2 review-notes doc.

### E. "Well done" quality gates (do not skip for speed)
- **End-to-end test plan:** both consent paths (inline + link), the parked-account state, moderation + 24h eject, matchmaking fairness (rank/age bands), watch-to-vote.
- **Review/demo seed accounts** mirroring Compete's `test-competitor@nmao.us`.
- **North-star instrumentation from day 1:** duels/day, votes/day, watch-through, viral K — these are the sponsor numbers; retrofitting analytics is painful.
- **Moderation capacity staffed** via the Mission Control queue (`[[mission-control-rbac]]`).
- **Security pass before the flip** (kids' UGC app) — reuse the multi-agent audit pattern (`[[tournament-presubmission-audit]]`).
- **Real-device testing on both iOS and Android**, plus accessibility.

---

## 10. Related

Docs: `DUEL-STANDALONE-SPEC.md`, `DUEL-CONSENT-MODERATION-MODEL.md`, `DUEL-GUARDIAN-CONSENT-FLOW.md`, `STICKERS-SPEC.md`.
Memory: `[[duel-standalone-spec]]`, `[[duel-consent-moderation-model]]`, `[[duel-guardian-consent-flow]]`, `[[nmao-dueling-redesign]]`, `[[nmao-mobile-rewrite]]` (RN+EAS proof), `[[tournament-compete-appstore-submission]]`, `[[tournament-ugc-safety-1-2]]`, `[[competitor-school-join-funnel]]`, `[[tournament-leaderboard-config]]` (data-driven divisions), `[[nmao-legal-prep-2026-08-22]]`, `[[va-hiring-kit]]`, `[[nmao-product-separation]]`.
```
