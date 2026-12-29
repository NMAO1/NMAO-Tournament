# NMAO Duel — consent & moderation model

**Status:** design spec, 2026-12-08. Companion to `DUEL-STANDALONE-SPEC.md` (§10). This is the **#1 gate**: nothing in the standalone client gets built until this model is decided, because it determines who may appear, how they got permission, and what happens when something goes wrong. Backend is the Tournament Supabase project `oxzuavpyoetchwebdejp` (same as Compete).

> **Not legal advice.** This is a product/engineering design written so counsel can approve or correct it. Every place marked **[COUNSEL]** is a question for the lawyer, not a settled answer. NMAO's single largest legal exposure is COPPA (`[[nmao-legal-prep-2026-08-22]]`); a free, viral, kids' video product *raises* that exposure, not lowers it. Treat this document as the thing you hand the lawyer first.

---

## 1. Why the free model breaks what Compete already does

Compete already has a verifiable-parental-consent (VPC) trail — but it is **payment-based**. `20260916140000_coppa_vpc_audit.sql` records a `coppa_vpc_payment` consent row the first time a guardian's card settles an entry, citing the Stripe reference. That is a recognized COPPA VPC method (16 CFR §312.5(b)(2)(B) — monetary transaction).

**The standalone Duel product is free to the consumer.** There is no guardian card charge, so **the one strong VPC method we currently rely on does not exist here.** This is the central problem the model must solve, and it is why consent cannot be an afterthought bolted onto a finished client.

Compounding it: Duel **publicly discloses** a minor's video and likeness (that is the whole point — the crowd votes, clips get shared, sponsors see audience). Public disclosure is the *high-stakes* branch of COPPA: the lightweight "email-plus" method is **not** available when a child's personal information is made public. So the free product needs a VPC method that is both **non-monetary** and **strong enough for public disclosure**. See §6.

---

## 2. Three consents, deliberately kept separate

The most common mistake here is collapsing everything into one "I agree" box. There are **three distinct permissions**, and the money angle makes the third one load-bearing. Keep them separate in the UI *and* in the data (`consents.type`):

1. **Data consent (COPPA VPC)** — permission to *collect and use* a child's personal information at all. Required before the child does anything beyond anonymous viewing.
2. **Public-display consent (likeness/media release)** — permission to *publish the child's video and image publicly* and let strangers watch and vote. Separate from #1: you can collect data for internal use without this; you cannot make a child public without it.
3. **Commercial-use consent (sponsor bright line)** — permission to show the child's content *in a sponsor-adjacent / revenue-generating context* (interstitials before their duel, highlight reels on the sponsored social page, "presented by" framing). The product is sponsor-funded, so a minor's likeness sits next to commercial value. Several states give minors special protection for commercial use of their likeness, and a few require more than a parent's signature. **[COUNSEL]** This consent, and whether it can be bundled with #2 or must stand alone, is the highest-risk open question in the whole product.

Compete today effectively has #1 (payment VPC) and a combined media/rules/terms acceptance at onboarding (`media_release`, `rules`, `terms` — see `[[tournament-ugc-safety-1-2]]`). Duel needs all three, explicitly, with #3 called out because of the sponsorship model.

---

## 3. What already exists to reuse (do not rebuild)

| Capability | Where it lives | Reuse in Duel |
|---|---|---|
| Consent record + audit | `consents` (competitor_id, guardian_id, type, method, reference, agreed_at, ip) | **Extend** — add non-monetary methods + the three types above |
| Consent type enum | `consents_type_check`: coppa_media, participation_waiver, media_release, rules, terms, coppa_vpc_payment | **Extend** with new VPC methods / `publicity_commercial` |
| Guardian identity | `guardians`, `guardian_competitors(guardian_id, competitor_id, relationship)` | **Keep** — guardian is the consent holder |
| The participation gate | `competitors.dueling_enabled` (synced from `student_tournament_settings` via `sync_dueling_enabled` trigger); `request_duel` refuses if not enabled | **Keep + extend** into a consent-aware gate ladder (§5) |
| Name privacy | `nmao.display_name()` → first name + last initial only ("Mia T."), enforced at the DB layer across cards/queue/boards | **Keep** — never expose full surnames |
| Age derivation | `nmao.age_bracket_of(dob)`, `extract(year from age(dob)) < 18` | **Keep** — drives the minor branch |
| Photo privacy | `profile-photos` bucket set `public=false`; videos via signed URLs (`get-playback-url`) | **Keep** — no unauthenticated media URLs, ever |
| Retention / deletion | `retention_purge` — purges dormant minors' video on `app_settings.retention_months` (default 12), anchored on account inactivity | **Keep + expose** guardian-initiated delete (§9) |
| Report | `duel_reports` (preset reason codes, no free text), `report_duel` | **Keep** |
| Moderation state | `duels.moderation_status` (ok / under_review / removed); feeds out of the vote queue | **Keep** |
| Remove-own-content | `withdraw_my_duel`, `my_live_duels` | **Keep** |
| Block | `block_competitor`, `my_blocked`, `unblock_competitor` | **Keep** |
| Eject offender (24h) | `resolve-duel-report` EF → `competitors.status='banned'` + `banned_at` + `banned_reason`; all paths gate `status='active'` | **Keep** |
| School promo license | `social_promotion_consent` (school-level), `approved_promo_tags` | **Related but different** — that is a *school's* license to be featured; it is **not** a guardian's consent for a child. Do not substitute one for the other. |

The structural safety facts are also already true and are themselves consent-relevant: **random, rank-and-age-bracketed matchmaking** (`[[nmao-dueling-redesign]]`), **no competitor↔competitor or voter↔competitor messaging**, **preset-only expression** (`encouragement_code`, `duel_reports.reason` are enums). There is no private channel to a child.

---

## 4. The legal surface (plain-English, for the counsel brief)

Each of these is a **[COUNSEL]** item; listed so the lawyer sees the full shape.

- **COPPA (US, under-13).** Verifiable parental consent before collection; strong method required because of **public disclosure**; clear privacy notice; data-minimization; parental access + deletion rights; retention limits. The payment VPC we use in Compete is gone here (§1).
- **Right of publicity / likeness (US, state law).** Publishing a minor's image, especially in a commercial / sponsor-funded context. Some states treat minors' commercial likeness specially; a parent signature may not be the end of it. This is the sponsorship model's sharpest edge.
- **State minor-privacy / "age-appropriate design" laws.** California AADC and similar: design defaults must favor the child (high-privacy by default, no dark patterns, data-minimization). Our defaults (private photos, masked names, no messaging) already lean this way — document it as intentional.
- **GDPR-K (EU) / UK Age-Appropriate Design Code / other national rules.** "Global from day one" means a per-country consent + age-gate + moderation posture, not one US form shown worldwide (§8 of the main spec; §10 here).
- **App Store Guideline 1.2 & Google Play UGC/Families policy.** Compete's 8 precautions (`[[tournament-ugc-safety-1-2]]`) are the baseline; Duel must satisfy the same store rules as a UGC app with minors. Reuse the mapping wholesale (§8).
- **FTC "sponsor-adjacent to kids" scrutiny.** Advertising around children's content is a live FTC topic; the engagement-report / impression model must not become behavioral ad-targeting of children. Sponsorship here is **context/placement-based, not profile-based** — keep it that way and say so.

---

## 5. The consent gate ladder (how a child reaches "public")

Model consent as a **ladder of gates**, each a column/row check, each independently revocable. A competitor advances only as far as the guardian has permitted. This replaces the single `dueling_enabled` boolean with a small, explicit state.

```
Gate 0  ACCOUNT          guardian creates/links the child account (guardian = consent holder)
Gate 1  DATA (COPPA VPC) verified parental consent on file  → child may be collected/used
Gate 2  DUELING          dueling_enabled = true             → child may create/receive duels
Gate 3  PUBLIC           public_display consent on file      → the child's video enters the vote feed
Gate 4  COMMERCIAL       commercial/sponsor consent on file  → the child's content may appear in sponsored surfaces
```

- **Default is the floor.** A brand-new minor account is view-only of *nothing identifying* until Gate 1. Each gate is **opt-in, off by default** (age-appropriate-design posture).
- **Each gate = a `consents` row** (type + method + guardian_id + agreed_at + ip), not just a boolean, so every gate has an audit trail. `dueling_enabled` stays as the fast runtime flag but is *derived from / guarded by* the presence of the required consent rows.
- **Revocation cascades downward.** Pull Gate 3 → the child's live duels are withdrawn (`withdraw_my_duel` path) and they leave the feed, but their account and history survive. Pull Gate 1 → full deletion path (§9).
- **`request_duel` already enforces a consent check** before matching; extend it so it refuses unless the required gate rows exist, rather than only checking `dueling_enabled`.
- **Adults (18+) collapse the ladder.** `extract(year from age(dob)) >= 18` → the competitor is their own consent holder; Gates 1–4 become a single self-acceptance. Keep the branch the matchmaker already uses.

---

## 6. VPC method for a free product (the core decision)

We need a **non-monetary** VPC method strong enough for **public disclosure**. Realistic options, with a recommendation:

**A. E-signed media-release + publicity form (RECOMMENDED primary).**
Guardian receives a link (email/SMS to the guardian contact already on file), reviews a plain-language release covering Gates 1/3/4, and e-signs. Record: `consents` row with `method='esign_release'`, `reference` = signature/envelope id, plus `ip` and timestamp. $0 to the family, works globally, produces a defensible artifact. Counsel-approved release language already exists in the legal-prep package (`[[nmao-legal-prep-2026-08-22]]`, `[[grand-finale-live-legal]]`) — adapt it. **[COUNSEL]** confirm an e-signature satisfies VPC for public disclosure in our target states/countries.

**B. $0 card authorization (RECOMMENDED fallback, reuses existing plumbing).**
Keep the card-based VPC *mechanism* from Compete but make it free: a $0 (or small, immediately-voided/refunded) authorization on the guardian's card purely to verify an adult payment instrument — **no product is sold**. This reuses the `coppa_vpc_payment` audit path almost verbatim (new `method='card_auth_zero'`, `reference` = the auth id). Gives a second strong method for guardians who prefer it over signing. **[COUNSEL]** confirm a $0/voided auth qualifies as the monetary-transaction method and that framing it as "verification, not a sale" is sound. Note: this must **never** read as charging families for a free product (`[[tournament-pricing-model]]` — never frame as avoiding fees / never a hidden charge).

**C. School-assisted onboarding (CONVENIENCE LAYER, not a consent substitute).**
A school/instructor can *initiate* and *vouch for* a family (they know the kids), but the flow still routes to a **guardian** signature via A or B. The school is a trusted courier, not the consent-giver. **[COUNSEL]** the FTC "school consent" exception is scoped to *educational* use for the school's benefit; a sponsor-funded viral product is commercial, so school consent most likely does **not** cover public/commercial disclosure. Treat school-consent as out of scope unless counsel says otherwise.

**D. Heavier methods (gov-ID match, knowledge-based, video call) — hold in reserve.**
Available if counsel wants belt-and-suspenders for the commercial-likeness angle, but they add friction that kills the viral loop. Default to A, offer B.

**Recommendation:** ship **A as primary, B as fallback**, both landing as explicit `consents` rows with method + reference; **C only as a courier**; **D reserved**. This closes the §1 hole with a $0 path and keeps one strong fallback that reuses code we already trust.

---

## 6a. Age-tier split — under-13 vs 13–17 (DECIDED 2026-12-28, Brad)

The gate currently treats everyone `<18` identically (`request_duel` checks `age < 18`). We split it, because the legal bar is not uniform:

| Tier | Consent required | Method |
| --- | --- | --- |
| **Under 13** | **Full COPPA VPC** (strict) | A (e-sign release) or B (card / **notifying** transaction) — the strong path |
| **13–17** | Guardian consent, **not COPPA-grade VPC** | Lighter: guardian notice-and-assent / e-sign; **no card auth required** **[COUNSEL: confirm the bar]** |
| **18+** | None | — |

**Why:** COPPA's strict VPC obligation binds only **under-13**. Most of the competitor base is **13–17**, so forcing the whole minor population through card-grade VPC would kill the viral loop for no legal gain. Reserve the heaviest method for the youngest, and give teens a low-friction guardian path.

**Retail-store insight (feeds the VPC method choice):** we will run a store where guardians have a **card on file** and make **real purchases**. A $0 auth (Method B as written) is the *weakest* card variant because banks often don't notify on $0 — and COPPA's card method is really "a transaction that **notifies the account holder**." So for the under-13 tier, prefer folding consent into a **real, small, notifying transaction** (e.g., a nominal fee applied as store credit, or the family's first merch purchase) over a throwaway $0 auth: stronger evidence *and* it seeds the payment relationship instead of being pure overhead. Must never read as charging families for a free product (`[[tournament-pricing-model]]`). **[COUNSEL]** confirm a small real/refunded store transaction with statement notification qualifies as under-13 VPC.

**What this changes (build TODO, not yet written):**
- `request_duel` and `nmao.duel_gate_state()` become **tier-aware** — classify by DOB into `under_13 | teen | adult`, and require the tier's consent set rather than a flat "any consent row for `<18`".
- The `send-consent-link` / consent EFs pick the method menu by tier (teens never see the card step).
- `consent_requests.gates` + the guardian page copy branch on tier.

---

## 7. Data model changes

Minimal, additive, mirrors existing patterns.

- **Extend `consents.type`** to carry the three permissions explicitly and the new methods. Candidate additions: `duel_public_display`, `duel_commercial_use`, and keep `coppa_media` / `media_release` for data+release. (Final enum is a naming call — keep it small.)
- **Extend `consents.method`** vocabulary: `esign_release`, `card_auth_zero` (alongside the existing `monetary_transaction`).
- **One consent row per (competitor, type)** — unique index per type, mirroring `uq_consents_vpc_per_competitor`.
- **Gate flags stay derived.** `dueling_enabled` remains the runtime flag; add a view or helper (`nmao.duel_gate_state(competitor_id)`) that reports which gates are satisfied, so the client and `request_duel` read one source of truth.
- **Guardian contact for the consent link.** Reuse `guardians.email` / `phone`; the e-sign link goes to the guardian, never to the child.
- **Revocation** is a row state, not a delete — keep an audit of grant→revoke. Add `revoked_at` to `consents` (null = active).
- **No new PII.** Do not collect anything the gate ladder doesn't require. Age-appropriate-design = data-minimization by default.

`[[nmao-product-separation]]` caution: these tables live in the Tournament project and are shared with Compete. Any `consents` change must not break Compete's existing payment-VPC trail — all changes here are additive (new enum values, new nullable columns), never destructive.

---

## 8. Moderation model — layered defense

Moderation is **mostly structural**: the architecture removes the channels where harm happens, so there is very little to police. Ordered from strongest (prevents the harm existing) to last-resort:

1. **Structural (no channel for harm).** No messaging of any kind; preset-only expression (enum `encouragement_code`, enum report reasons); random rank/age-bracketed matchmaking so no one is singled out; masked identity (first name + last initial, no full surname, private photos). *Nothing to moderate because the surface doesn't exist.* This is the moat.
2. **Gate-time (consent as a filter).** A child is only ever public if Gate 3 is satisfied; revoking it removes them immediately. Banned accounts (`status<>'active'`) are excluded from matchmaking, boards, and voting everywhere.
3. **Report.** `duel_reports` with preset reason codes (no free-text abuse vector), `report_duel`.
4. **Review.** Flagged content → `duels.moderation_status='under_review'` → pulled from the vote feed pending review. `resolve-duel-report` EF decides.
5. **Act within 24h (store requirement).** Uphold → remove the content (`moderation_status='removed'`) **and eject the offender** (`status='banned'`, `banned_at`, `banned_reason`) — the exact behavior Compete already ships.
6. **Self-serve.** Guardian/competitor can remove their own videos (`withdraw_my_duel` / `my_live_duels`) and block (`block_competitor`). Guardian can revoke any gate at any time.
7. **Content integrity.** Weekly dueling hash-dedup prevents video reuse / impersonation (`[[video-integrity-anti-reuse]]`); filming-location rules are a counsel item there.

**New for Duel (small):**
- A **guardian-facing moderation view** (see your child's duels, remove any, revoke any gate) — a thin client surface over existing RPCs, no new engine.
- **Moderator capacity for scale.** At viral volume, `resolve-duel-report` needs a human queue with SLA; wire it into the Mission Control console RBAC (`[[mission-control-rbac]]`, `[[mission-control-console]]`) rather than building a new tool.
- **Sponsor-surface moderation.** A child flagged/removed must also drop out of any sponsored highlight reel / social post instantly — the removal must cascade to the social pipeline, not just the in-app feed.

---

## 9. Retention, deletion & guardian rights

- **Retention is already modeled.** `retention_purge` purges dormant minors' video after `app_settings.retention_months` (default 12), anchored on account inactivity — an actively-competing family keeps their archive; abandoned footage ages out. Keep it; it sits dormant until ~a year post-launch.
- **Guardian access + deletion (COPPA right).** Build the guardian-facing surface: view the child's data, revoke consent, delete. Revoking Gate 1 triggers the deletion path (purge video + de-identify), not just a flag flip. Deletion must cascade to sponsored surfaces (§8).
- **Deletion ≠ scoreboard wipe by default, but guardian can force it.** Least-destructive default (remove media, keep anonymized rating history) unless the guardian asks for full erasure — then honor it. **[COUNSEL]** confirm the default is acceptable or must be full erasure on request.
- **No unauthenticated media.** Enforced already (private photo bucket, signed video URLs). Any new media surface (stickers, social reels) inherits this rule.

---

## 10. International (global from day one)

Design the consent + moderation layer to be **per-country**, not one US form worldwide:

- **Age threshold is a config, not a constant.** COPPA says under-13; GDPR-K ranges 13–16 by member state. Store the "minor" threshold per region and derive the gate branch from it (reuse the `age_bracket_of` plumbing, add a region-aware threshold).
- **Consent method per region.** The e-sign release (§6A) is the most portable; some regions may require a specific mechanism — keep `method` free enough to record it.
- **Moderation / takedown rules per region.** String-externalize all consent/legal copy; keep the release versioned (`agreement_version`, as `social_promotion_consent` already does).
- **Data residency / transfer** is a **[COUNSEL]** + infra question before any non-US launch, not a v1 US blocker — but design the schema so it isn't a rewrite later.

---

## 11. App-store compliance mapping

Duel is a UGC app with minors; it faces the same store gates as Compete. Reuse the 8-precaution mapping verbatim (`[[tournament-ugc-safety-1-2]]`): age rating via the honest questionnaire, no-tolerance EULA, filtering (affiliation + moderation queue), flag, block, remove-own, 24h remove-and-eject, in-app contact (support@nmao.us). The only Duel-specific additions are the guardian moderation view (§8) and the sponsor-surface cascade. Answer Apple's age questionnaire honestly — do not reflexively self-select 18+, which wrongly deters the very parents the model depends on; the guardian-gated, moderated, non-anonymous design supports a youth rating (that argument is already on record with Apple).

---

## 11a. Sponsor videos & advertising to minors (the pre-duel interstitial)

Duel plays a sponsor video before duels. Because the audience includes under-13s, this is the sharpest edge of the sponsor model — but it is viable if the **kind** of ad is right. The viability lever is the ad *type*, not the age rating (a store rating does not exempt the app from COPPA if under-13s use it, and raising the age floor would gut the real audience — most students are 6–12).

**The bright line (enforce in the sponsor pipeline):**
- ✅ **Contextual sponsorship only.** A curated brand spot chosen by *placement* — event / region / duel context — identical for everyone in that context, with **no personal data used to select it.** Viable even to under-13 because no personal information is used to serve it. ("This duel presented by [sponsor].")
- ❌ **No behavioral advertising.** No third-party ad SDK, no programmatic network, no targeting from a profile or persistent identifier. This is what COPPA restricts for under-13 and what triggers the strict app-store kids-ad regimes. Refuse it regardless of revenue upside — this is the same `placement-based, not profile-based` line already in §4/§11.

**Posture:**
- **Mixed-audience classification, not a Kids-Category app.** DOB + guardian consent are already on file, so the app knows who is a minor and can serve the right thing per user. Do **not** enter Apple's Kids Category or Google's Designed-for-Families ad program — those force certified-ad-SDK-only stacks that a self-served sponsor reel doesn't fit, and the mixed-audience path doesn't need them.
- **To minors:** only contextual, pre-approved, age-appropriate sponsor spots; no ad SDKs; no persistent-identifier targeting. Serving is fine; *targeting* is the problem.
- **Sponsor content policy + human review (mandatory).** Every sponsor video is human-reviewed before it airs; a spot shown to kids must itself be kid-appropriate (no alcohol, gambling, dating, supplements, weapons, etc.). Store this as an approval gate on the sponsor asset, mirroring `publish-border-asset`'s dormant approval pattern.
- **No ad-purpose data collection.** Impression logging (`sponsor_impressions`, §11) counts placements for the engagement report — it must not become per-child behavioral profiling. Aggregate/contextual only.
- **Store rating** lands around 9+/Teen off an honest questionnaire — a labeling exercise; compliance comes from the ad *type* above, not the number.

**[COUNSEL]** confirm against the 2025 FTC COPPA amendments and any state minor-advertising laws; confirm the mixed-audience classification and that contextual-only serving to under-13 is sound. Framing matters: contextual brand *sponsorship* ("presented by") is more defensible than product *advertising* — keep spots sponsor-brand, not hard-sell.

---

## 12. Implementation phases

Tie into the main spec's roadmap (`DUEL-STANDALONE-SPEC.md` §16). Consent/moderation is **v0, before client code**.

- **v0 (gate before anything):** finalize §6 VPC method with counsel; extend `consents` (additive); build the gate ladder (§5) + `request_duel` enforcement; guardian consent-link flow (e-sign primary, $0 card fallback) — **full mechanics in `DUEL-GUARDIAN-CONSENT-FLOW.md`**; confirm the structural-safety invariants hold in the standalone client (no messaging, masked names, private media).
- **v1 (launch):** guardian moderation view; reuse report/block/withdraw/eject; moderation queue wired to Mission Control; store-compliance pass.
- **v2 (gamification):** stickers inherit preset-only + curated-library safety (`STICKERS-SPEC.md`); team page exposes only masked identity (first name + last initial + profile shot *only if* Gate 3 covers it).
- **v3 (sponsorship on):** the commercial-use gate (#3) becomes load-bearing; sponsor-surface removal cascade; confirm placement-based (not profile-based) targeting with counsel.
- **v4 (replication / international):** per-region thresholds + methods + residency.

---

## 13. Open decisions

**For Brad:**
0. ~~**Age tiers**~~ — **DECIDED 2026-12-28:** split under-13 (strict COPPA VPC) vs 13–17 (lighter guardian consent) vs 18+ (none). See §6a.
1. **Primary VPC method** — e-sign release (rec) vs $0 card auth vs offer both at launch? *(Now scoped to the under-13 tier only. Open sub-question: use a real small notifying store transaction instead of a $0 auth — see §6a.)*
2. **Bundle or split consents** — one guardian signing session covering Gates 1/3/4, vs separate explicit steps? (Legal risk vs friction; the viral loop wants fewer steps, the lawyer may want more.)
3. **School's role** — courier only (rec), or do you want a school-initiated fast path, accepting it still needs a guardian signature?
4. **Deletion default** — anonymized-history-kept (rec) vs full erasure on any revoke?
5. **Launch geography** — US-only v1 (simplest), or design the per-region layer live from launch?

**For counsel [COUNSEL] — the brief:**
- **Age-tier bar:** confirm the 13–17 tier needs only guardian consent (not COPPA-grade VPC), and that our tier split (under-13 strict / 13–17 light / 18+ none) is sound for our target states.
- **Retail-transaction VPC:** given we'll run a store with guardian cards on file, does a **small real, statement-notifying transaction** (applied as store credit / first purchase) qualify as the under-13 monetary-transaction VPC — and is it stronger than a $0 auth that may not notify?
- Does a $0/voided card auth qualify as the COPPA monetary-transaction VPC method? Does an e-signature satisfy VPC for **public disclosure** in our target states?
- Commercial use of a minor's likeness in a sponsor-funded product — does guardian consent suffice in all target states, or do any require more (court approval, trust accounting, separate release)?
- Is the "school consent" exception ever available to us given the commercial model, or is it off the table?
- Default deletion scope; data-residency obligations before any non-US launch; AADC/GDPR-K design-default sufficiency of our high-privacy defaults.

---

## 14. Related

Docs: `DUEL-STANDALONE-SPEC.md` (parent, §10), `STICKERS-SPEC.md`.
Code: `supabase/migrations/20260804000000_base_reference_people.sql` (consents/guardians), `20260916140000_coppa_vpc_audit.sql` (payment VPC we're replacing), `20260818000000_private_display_names.sql` (name masking), `20260916160000_profile_photos_private.sql`, `20260916240000_retention_purge.sql`, `20260924160000_ugc_safety.sql` (withdraw/ban), `20260928150000_social_promotion_consent.sql` (school license — different thing); EF `resolve-duel-report`.
Memory: `[[nmao-legal-prep-2026-08-22]]` (COPPA = #1 exposure), `[[tournament-ugc-safety-1-2]]` (the 8 precautions), `[[nmao-dueling-redesign]]` (random rank/age matchmaking), `[[video-integrity-anti-reuse]]`, `[[mission-control-rbac]]`, `[[tournament-pricing-model]]` (never frame as a hidden charge), `[[nmao-product-separation]]` (shared tables — additive changes only), `[[grand-finale-live-legal]]`.
```
