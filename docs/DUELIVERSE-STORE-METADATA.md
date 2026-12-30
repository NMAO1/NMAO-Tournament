# Dueliverse — Store Submission Metadata

**App:** Dueliverse (`duel/`, RN/Expo SDK 57) · bundle/package **`us.nmao.duel`** · EAS owner org `nmao3`
**Publisher / legal entity:** **Nmao Inc.**, Freeport, NY
**Support email:** support@nmao.us
**Backend:** shared Supabase project `oxzuavpyoetchwebdejp` (hosting + storage + Edge Functions)
**Scope:** This document covers the **standalone Dueliverse voter-first app only** — NOT the NMAO Membership app and NOT the paid Compete app, even though all three share the backend.
**Author:** Claude · 2026-12-30 · Status: draft for Brad + counsel review
**Method:** Every claim below was read from the `duel/` source, the shared `supabase/` migrations and the `docs/` specs — not assumed. Values only a human can supply are marked `【TODO: …】`.

---

## 0. Audit basis — what the code actually does

### 0.1 Identity & auth (`lib/auth.ts`, `lib/supabase.ts`, `lib/env.ts`)
- **Email + password only.** `signUp(email, password)` / `signInWithPassword(email, password)` via Supabase Auth. Password reset is an emailed link (`resetPasswordForEmail`). **No** magic link, **no** OAuth/social login, **no** phone/SMS, **no** biometrics.
- Email confirmation is supported (sign-up returns `needsConfirm` when no session is issued until the user confirms).
- The session is persisted in the **device secure enclave** via `expo-secure-store` (Keychain / Keystore), not in plaintext.
- The embedded `SUPABASE_ANON_KEY` is a **public** client key (RLS is the real boundary) — it is not a user secret.
- **Anonymous viewing is allowed:** the Arena is browsable with no account ("Not now — just let me watch"). An account is only needed to vote, build a streak, or compete.

### 0.2 What leaves the device — every network call enumerated
Edge Function calls (`supabase.functions.invoke` / direct `functions/v1` fetch):
| EF | Sends | Screen |
|---|---|---|
| `delete-account` | empty body (identity from JWT) | Profile → Delete my account |
| `join-school-by-code` | join code, competitor id | Team |
| `school-search` | school name, city, state (or school id + competitor id) | Team |
| `get-playback-url` | duel id (returns signed, expiring video URLs) | Arena / Reveal |

RPCs that transmit user-entered or user-action data (read-only sponsor/stat RPCs omitted):
| RPC | Data that leaves the device |
|---|---|
| `become_competitor` | first name, last name, **date of birth**, optional declared rank, optional declared style |
| `cast_duel_vote_as_voter` / `cast_duel_vote` | duel id, choice (challenger/opponent), seconds watched |
| `report_duel_as_voter` | duel id, target side, reason (fixed enum — no free text) |
| `block_duelist_as_voter` / `unblock_duelist_as_voter` | blocked competitor id |
| `request_duel`, `respond_to_duel`, `submit_duel_video` | event code, accept/decline, uploaded video storage path (competitors) |
| `enter_giveaway`, `claim_prize`, `set_equipped_sponsor_frame` | giveaway/prize/frame id (competitors) |
| `sponsor_click`, `duel_sponsor_impression`, `sponsor_ad_watch` | sponsor/ad/product id + seconds (first-party placement counters) |

Direct table reads (`.from(...)`): `competitors`, `guardian_competitors` (the user's own profile + guarded wards, scoped to their `auth_user_id`).
Storage: one private bucket, **`entry-videos`** — uploaded duel videos, written under the competitor's own folder.
Stored **locally only** (never transmitted): the EULA-accepted flag (`duel_eula_accepted_v1` in SecureStore).

### 0.3 User-generated content
- **Videos** are uploaded **only by competitors** (not pure voters), selected from the device media library via `expo-image-picker` (`launchImageLibraryAsync`, videos, max 150s, 1080p export). There is **no in-app camera capture** — selection from the library only.
- **Crowd voting** is the core interaction; votes, a "day streak," and a "Sharp-Eye" accuracy stat are derived server-side.
- User-to-user surface is deliberately minimal: **no competitor↔competitor or voter↔competitor messaging**, report reasons are a **fixed enum (no free text)**, and display names are **first name + last initial only** (`nmao.display_name()`), enforced at the DB layer.

### 0.4 SDKs / libraries (`package.json`, `app.json`) — collection surface
`@supabase/supabase-js`, `expo-video` (playback), `expo-image-picker` (video selection), `expo-haptics` (vibration), `expo-secure-store` (session + EULA flag), `expo-linear-gradient`, `expo-font`, `expo-status-bar`, `@expo/vector-icons`, `react-native-url-polyfill`.
Device permissions declared: **media library only** (video selection — iOS `NSPhotoLibraryUsageDescription` present). **No microphone/`RECORD_AUDIO`, no camera**, no location, contacts, calendar, or push-notification permissions are declared. (Camera + mic were trimmed from the expo-image-picker defaults in the store-cleanup pass, since the app only *picks* existing library videos and never records — a picked video keeps its own audio regardless.)

> **Confirmed — NO tracking, advertising, or analytics SDK.** There is **no** AdMob/Facebook/ad network, **no** Sentry/Crashlytics/crash reporter, **no** Segment/Amplitude/Mixpanel/Firebase/Google Analytics, **no** IDFA/ATT, and **no** payment/Stripe SDK anywhere in the `duel/` client. The only thing labeled "tracking" in the code (`lib/sponsor.ts`, `components/SponsorAd.tsx`) is **first-party server-side counters** for sponsor impressions/clicks — placement/context-based, no device identifiers, no cross-app or cross-site tracking.

### 0.5 Payments — NONE in this app
There is **no in-app purchase, subscription, or checkout** in Dueliverse. Merch is a **link-out to an external website** (`no in-app checkout, v1` — `screens/Merch.tsx`), the Reveal sponsor card's "Shop" opens an external URL, and giveaways/prizes are **free** and **routed to the dojo**. Stripe is used by the paid Compete app and elsewhere on the shared backend, **but the Dueliverse client calls no payment code.** (Flag this if a future version adds in-app gear sales.)

### 0.6 COPPA / minors (migrations + `docs/DUEL-CONSENT-MODERATION-MODEL.md`)
- **Date of birth** is collected only at the become-a-competitor step; it drives the minor branch.
- **Dueling gate** (`request_duel`, migration `20261017140000`): a real (non-test) minor **cannot open a duel** without a guardian consent row on file.
- **Public-display gate** (`submit_duel_video`, migration `20261230020000`): once both videos are in, if either participant is a **real minor lacking active `duel_public_display` consent**, the duel is held at an inert `withheld_consent` status — it **never enters any vote queue, is never resolved, and its videos are never signed** for playback. A minor's clip therefore cannot reach public voting without display consent.
- **Current build reality:** the guardian-consent flow is **counsel-gated OFF** (`lib/onboard.ts`, `lib/gates.ts`). Minors are shown a "needs a guardian's OK" state and **cannot duel or upload** today — so no minor UGC enters the public feed in the shipping client. Minors can still create an account and **vote**.
- **Three separate consents** are modeled (`consents.type`): (1) data/COPPA-VPC, (2) public-display/likeness, (3) commercial/sponsor-adjacent use. The payment-based VPC that Compete relies on does **not** exist in a free product — this is the **#1 open legal question**.
- **Privacy-by-default already true:** private `profile-photos` bucket, videos only via short-lived signed URLs (no public media URLs ever), masked display names, no private channel to a child.
- **Prize/giveaway fulfillment routes to the dojo, never a minor's home address**; there is **no sponsor↔minor contact**; sponsorship is placement-based, not profile/behavior-based; **no minor video is sent to any third-party API.**
- **Deletion & retention:** `delete-account` anonymizes the competitor (PII scrubbed, `status='deleted'`), hard-deletes private journals/notifications/profile photos and all `entry-videos` clips, and deletes the guardian row + auth login. `retention_purge` purges dormant minors' video (`app_settings.retention_months`, default 12).

---

## A. Privacy Policy (full draft — ready to host)

> **【TODO: Effective date】** · **【TODO: public hosting URL, e.g. https://nmao.us/dueliverse/privacy】** · Controller: **Nmao Inc.**, **【TODO: full legal mailing address, Freeport, NY】** · Contact: **support@nmao.us**

**Dueliverse Privacy Policy**

Dueliverse is a free, crowd-voted martial-arts "dueling" app published by Nmao Inc. ("we," "us"). This policy explains what we collect, why, and the choices you have. Plain language first; the specifics follow.

**1. The short version.** You can watch duels without an account. To vote you create a free account with your email. Competitors can upload a short martial-arts video for the crowd to vote on. We do **not** sell your data, we do **not** show third-party ads, and we do **not** use any advertising, analytics, or tracking SDKs. We collect only what the app needs to work.

**2. Information we collect.**
- **Account information:** your email address and a password (the password is handled by our authentication provider and stored only in hashed form; we never see it in plain text).
- **If you become a competitor:** your first name, last name, date of birth, and optional declared rank and style.
- **Content you submit:** duel videos you choose from your device's library and upload; votes you cast; reports and blocks you create.
- **Activity needed to run features:** which duels you voted on and how long you watched (to enforce "watch before you vote" and compute your voting streak and accuracy), your team/school affiliation, and sponsor-placement counts (how many times a sponsor card was shown or tapped — aggregate, first-party, not tied to advertising profiles).
- **On your device only (never sent to us):** your acceptance of the community rules.

**3. Information we do NOT collect.** We do not collect precise or coarse location, your contacts, your device advertising identifier (IDFA/GAID), browsing history, or biometric data. We do not operate in-app purchases or take payment information in this app.

**4. Device permissions.** With your permission the app accesses your **media library** so you can pick a video to upload. That is the only device permission it requests — no camera, no microphone, no location. You can decline; you simply won't be able to upload a video.

**5. How we use information.** To create and secure your account; to run voting, streaks, and accuracy; to match competitors and run duels; to show you your team and any sponsor offers; to operate safety features (reporting, blocking, moderation); and to respond to support requests. **Legal bases (where GDPR/UK GDPR applies):** performance of the contract (providing the app you asked for), your consent (video upload, and — for minors — guardian consent), and our legitimate interest in a safe, functioning service.

**6. How information is shared.** We share information only with service providers that run the app on our behalf, under contract, and only as needed:
- **Hosting, database, authentication, file storage, and serverless functions:** Supabase (project `oxzuavpyoetchwebdejp`).
- Email delivery for account confirmation and password resets **【TODO: name the email/SMTP provider if one is used (e.g. Supabase default, Resend, Postmark)】**.
We do **not** share data with advertising networks, data brokers, or analytics companies, and we do **not** sell or "share" personal information for cross-context behavioral advertising. We may disclose information if required by law or to protect safety.

**7. Sponsors.** Dueliverse is sponsor-funded. Sponsor logos, offers, and optional branded "frames" are shown based on **placement and context** (e.g. which event you're viewing or your team's region), **never** by building an advertising profile of you, and **never** by sharing your personal information with a sponsor. Tapping a sponsor opens their external site, governed by their own policy.

**8. Children's privacy (COPPA & minors).** Dueliverse is used by young martial artists, so we treat minors' data with heightened care.
- A person under 18 can create an account and **watch and vote**, but **cannot compete, upload a video, or be shown publicly** until the required **guardian consent** is on file.
- We keep three permissions separate: (a) consent to collect a child's information, (b) consent to publicly display the child's video and likeness, and (c) consent for sponsor-adjacent/commercial display. A child's video **cannot enter public voting** without active public-display consent — the system holds it inert until consent exists.
- We practice data minimization for minors: **display names are first name + last initial only**, profile photos and videos are **private and served only through short-lived signed links** (never public URLs), there is **no messaging** between members, and report reasons are preset (no free text).
- Any physical prize or giveaway is **shipped to the child's dojo/school, never to a home address**, and sponsors never contact a minor directly.
- We never send a minor's video to any third-party API.
- **Guardian rights:** a parent or guardian can review, and request deletion of, their child's information at any time by using in-app account deletion or contacting support@nmao.us.
- **【TODO: counsel to confirm the verifiable-parental-consent (VPC) method for a FREE product and whether commercial-use consent may be bundled with public-display consent — this is the top open legal item.】**

**9. Data retention & deletion.** You can delete your account at any time in **Profile → Delete my account**. Deletion removes your account login and your personal data: your profile is de-identified, and your private journals, notifications, profile photos, and uploaded videos are permanently deleted. Some de-identified competition records (e.g. a duel's outcome) are retained so other participants' histories stay intact. Dormant minors' videos are automatically purged after a retention period (default 12 months of inactivity). **【TODO: confirm the exact retention window you want to publish.】**

**10. Security.** Data is encrypted in transit (HTTPS/TLS). Your login session is stored in your device's secure keystore. Access to stored data is restricted by row-level security and signed, expiring media links.

**11. International users.** The app is operated from the United States and data is processed in the United States **【TODO: confirm processing region(s); add an EU/UK transfer basis (e.g. Standard Contractual Clauses) if you accept EU/UK users】**. If you use the app from outside the US, you consent to this processing.

**12. Your rights.** Depending on where you live, you may have rights to access, correct, delete, or port your data, or to object to or restrict certain processing. Exercise them via support@nmao.us. California residents: we do **not** sell or share personal information and do not use it for cross-context behavioral advertising.

**13. Changes.** We'll post changes here and update the effective date; material changes will be highlighted in the app.

**14. Contact.** Nmao Inc., **【TODO: address】**, support@nmao.us.

---

## B. Apple App Privacy ("nutrition label")

Overall: **Data is NOT used for tracking** anywhere (no ATT prompt needed — no cross-app/website tracking, no data shared with data brokers or ad networks).

| Apple category | Collected? | Linked to identity? | Used for tracking? | Purpose |
|---|---|---|---|---|
| **Contact Info → Email Address** | Yes | Yes | No | App Functionality, Account Management |
| **User Content → Photos or Videos** | Yes (competitors only) | Yes | No | App Functionality (the duel you submit) |
| **User Content → Customer Support / Other** | Yes (reports, blocks) | Yes | No | App Functionality, Safety/Moderation |
| **Identifiers → User ID** | Yes (account/competitor ID) | Yes | No | App Functionality |
| **Identifiers → Device ID / Advertising ID** | **No** | — | — | Not collected |
| **Usage Data → Product Interaction** | Yes (votes, watch time, sponsor impression/click counts) | Yes | No | App Functionality (watch-to-vote, streak, accuracy), Analytics (first-party, non-advertising) |
| **Diagnostics (crash/performance)** | **No** | — | — | No crash/diagnostics SDK present |
| **Sensitive Info** | See note | — | — | **Date of birth** is collected for competitors to enforce minor protections. Apple has no "DOB" line; declare under **Other Data** (Linked: Yes; Tracking: No; Purpose: App Functionality) — **【TODO: confirm with App Review how you want DOB categorized】** |
| **Location, Contacts, Health, Financial Info, Browsing History, Search History, Purchases** | **No** | — | — | Not collected |

Also set: **Account deletion = supported** (App Privacy → Data Deletion), satisfying Guideline 5.1.1(v).

---

## C. Google Play — Data safety

- **Does your app collect or share user data?** Yes (collect). **Share with third parties?** No (service providers that process on our behalf, e.g. hosting, are not "sharing" under Play's definition).
- **All data encrypted in transit?** **Yes.**
- **Users can request data deletion?** **Yes** — in-app (Profile → Delete my account) and via support@nmao.us. Provide the **【TODO: public account-deletion / data-deletion instructions URL required by Play】**.
- **No data is collected for advertising or marketing; no data is sold.**

| Data type | Collected | Shared | Processing | Purpose |
|---|---|---|---|---|
| **Personal info → Email address** | Yes | No | Optional? No (required for an account) | Account management, App functionality |
| **Personal info → Name** | Yes (competitors) | No | Required to compete | App functionality |
| **Personal info → Date of birth** | Yes (competitors) | No | Required to compete | App functionality, Minor-safety / legal compliance |
| **Photos & videos → Videos** | Yes (competitors) | No | User-initiated upload | App functionality |
| **App activity → App interactions** | Yes (votes, watch time, taps) | No | — | App functionality, Analytics (first-party) |
| **App activity → Other user-generated content** | Yes (reports, blocks) | No | — | App functionality, Safety |
| **App info & performance → Crash logs / Diagnostics** | No | — | — | Not collected |
| **Device or other IDs / Advertising ID** | No | — | — | Not collected |
| **Location / Contacts / Financial / Health** | No | — | — | Not collected |

Target audience & content: declare that the app **contains UGC and is used by minors** (see §D) — do not mis-declare as adults-only, because minors legitimately use it (as voters today, as guardian-consented competitors later).

---

## D. Age & content ratings

### Content facts to feed both questionnaires
- **User-generated content:** yes — uploaded video + crowd voting. Moderated with **reporting** (spectator + competitor, with false-report warning), **block**, a **first-run EULA with a zero-tolerance objectionable-content policy and acceptance gate**, server-side moderation state (`ok / under_review / removed`), and a stated **24-hour** report-action commitment.
- **Violence:** depictions of **martial-arts sport** (forms/sparring). This is mild, sport-context, real-person video — not graphic or gratuitous. Zero tolerance for "violence beyond the sport."
- **No** sexual content, profanity-driven content, gambling, drugs/alcohol, or in-app purchases. **No** unrestricted web access (sponsor "Shop" links open the external browser).
- **User interaction / shares content:** users can interact indirectly (voting on others' content) and can upload content that others see. **No** direct messaging. **No** location sharing.

### Apple age-rating questionnaire (answers)
- Cartoon/Fantasy Violence: **None.**
- Realistic Violence: **Infrequent/Mild** (martial-arts sport).
- Sexual Content/Nudity, Profanity, Horror, Mature/Suggestive, Alcohol/Tobacco/Drugs, Gambling, Contests: **None.**
- **Unrestricted Web Access:** No (external links open Safari; no in-app browser).
- **User-Generated Content:** **Yes** — and confirm the required moderation controls (filtering/flagging, reporting, blocking, published contact for complaints). All are present.
- Medical/Treatment info: None.

### Google Play / IARC questionnaire (answers)
- Violence: mild/sport martial arts.
- Sex, Nudity, Language, Controlled substances, Gambling (real or simulated): None.
- **Users interact / share content:** Yes (UGC video + voting; no direct messaging).
- **Shares user location:** No.
- **Digital purchases / in-app purchases:** No.
- Target age group: **【TODO: choose Play target-age bands — see recommendation + open question below】**. If any band includes under-13, the app enters Google Play **Families** policy obligations.

### Recommended rating + justification
- **Apple:** recommend **17+** under the legacy bands (≈ **16+/Mature** under Apple's 2025 age-band system), justified by **unmoderated-at-scale UGC** plus **mild realistic (sport) violence**. 17+ is the conservative, defensible choice for a UGC app whose moderation is still maturing.
- **Google Play / IARC:** likely resolves to **Teen (ESRB) / PEGI 12 / 16** with the "Users Interact" and "Shares Info/UGC" descriptors; the exact label is IARC-assigned from the answers above.

> ⚠️ **Genuine tension to resolve (open question):** the product's *purpose* is for **young martial artists** to compete (with guardian consent), yet a **17+** store rating effectively bars minors from downloading it. You cannot both rate 17+ *and* court under-18 competitors without a contradiction App Review will notice. Options: (a) rate 17+ and treat the app as adults-plus-guardian-managed (minors participate only via a guardian-controlled path); (b) pursue a **lower rating + Google Play Families / Apple Kids-adjacent** posture with the full consent and moderation stack live; (c) keep minors as **voters only** at launch and defer minor competitors. **This is a Brad + counsel decision and should be settled before you pick the rating** — it drives the whole store posture. (It also interacts directly with the counsel-gated consent flow, which is currently OFF.)

---

## E. Open questions for Brad

1. **Age-rating strategy (blocking).** Resolve the 17+-vs-minors tension in §D before submitting. This is the single biggest store-posture decision and it's a legal/product call, not a code fact.
2. **VPC method for a free product (top legal item).** The payment-based verifiable parental consent that Compete uses doesn't exist here. Counsel must confirm an acceptable non-monetary VPC method strong enough for **public disclosure**, and whether commercial-use consent can be bundled with public-display consent. The guardian-consent flow is **counsel-gated OFF** today — confirm whether launch ships with minor-competing disabled (voters only) or with the flow enabled.
3. **Hosting URLs.** Public **Privacy Policy URL** and **account/data-deletion instructions URL** (Play requires the latter even though deletion is in-app). The in-app EULA currently links to `https://nmao.us/terms` — confirm that page exists and will also carry (or link) this privacy policy.
4. **Legal identity details.** Full legal mailing address for Nmao Inc. (Freeport, NY) and the privacy-policy **effective date**.
5. **Email/SMTP sub-processor.** Name the provider that sends confirmation/reset emails (Supabase default vs. a third party) so §6 lists it accurately.
6. **Processing region / international.** Confirm the data-processing region and whether you intend to accept EU/UK users (if so, add an SCC/transfer basis and a GDPR-K age-gate posture — the consent model already flags "global from day one").
7. **Retention window to publish.** Confirm the minor-video retention period you want stated (code default is 12 months of inactivity).
8. **DOB declaration on Apple.** Apple has no dedicated DOB field; confirm how you want date-of-birth categorized in App Privacy (suggested: "Other Data," Linked, not for Tracking).
9. **ASC App ID.** `eas.json` still has `REPLACE_WITH_DUELIVERSE_ASC_APP_ID`; reserve "Dueliverse" in App Store Connect and fill it in (per `app.json` TODO).
10. **Future in-app sales.** This policy/labels assume **no in-app purchases** (Merch is link-out). If you add in-app gear sales or paid features, Stripe/IAP data practices and the labels in §B/§C must be revised.
