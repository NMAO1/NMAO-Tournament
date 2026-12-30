# Dueliverse (duel/) — App Store + Google Play submission checklist

**Purpose:** everything still needed to take the standalone Dueliverse app (`duel/`,
"Dueliverse", slug `nmao-duel`, bundle `us.nmao.duel`) from its current shell state to
a submittable build on both stores. This is the PRE-SCAN punch list; a full thorough
scan comes after and will verify each item on-device.
**Author:** Claude · 2026-12-29. Status keys: ✅ done · ⛔ blocker · ◻️ to do.

---

## A. Core functionality (the app can't do its job without these)

- ⛔ **Video playback.** The app is "core-RN, no expo-video" — `ClipPane` renders a static
  placeholder, so spectators cannot actually WATCH duel clips. A voting app that can't play
  the videos is not shippable. Add `expo-video` (native dep → a rebuild), wire real signed
  URLs into `VoteCard`/`ClipPane`, and enforce the watch-to-vote gate against real playback
  position. (Also unlocks real sponsor-video frames — currently the same deferred work.)
- ⛔ **Duel creation + video upload.** "Enter a duel" on MyDuels is a skeleton; there is no
  camera/library picker and `submit_duel_video` is wired only in Compete (`app/`). A
  standalone duelist currently cannot start or complete a duel in-app. Decide the model
  (upload in `duel/` vs. hand off to Compete) and build: event picker → `request_duel`
  → record/pick (expo-image-picker or camera) → `uploadDuelVideo` → `submit_duel_video`,
  with the weekly-password reminder at capture (helper already added).
- ◻️ **Consent gate on dueling (minors).** `lib/gates.ts` `duelGateState()` exists but "Enter
  a duel" isn't gated by it. Block/branch dueling for minors into the guardian-consent flow
  before `request_duel`. (Consent model is built server-side — see the consent-flow spec.)
- ◻️ **Replace mock data.** Arena falls back to `mockDuels` when signed out and clips are
  placeholders; Profile is a skeleton (rating / win-streak / living frame / voter_stats not
  wired). Wire live reads and remove the mock shell before release.
- ◻️ **Full navigation/empty/error states.** Confirm every tab (Arena, MyDuels, Team,
  Merch, Profile, Reveal) has real data, loading, empty, and error handling.

## B. Minor safety / UGC / COPPA (store gating — Apple 1.2, Play UGC, COPPA)

- ◻️ **Account deletion in-app** (Apple 5.1.1(v), Play data-deletion). Add a delete-account
  path + the server-side deletion. Required for both stores.
- ◻️ **UGC safety parity with Compete** (Apple Guideline 1.2). Compete shipped 8 UGC
  precautions. Dueliverse now has **✅ reporting** (spectator + competitor, with the
  false-report warning). Still needs: **block/mute a competitor**, an **EULA with
  zero-tolerance for objectionable content + acceptance gate**, a visible **report/why path**,
  and a defined **moderation SLA** (the moderation.html queue + resolve-duel-report back it).
- ◻️ **Guardian consent / COPPA end-to-end** for under-13 (and minors generally): collect DOB
  (Onboard has a DOB field), route to verifiable parental consent before any UGC/dueling,
  and keep prize fulfillment to the dojo (never a home address).
- ◻️ **Privacy policy + disclosures URL** covering video, the weekly password, retention
  (12-mo inactivity purge), and the dedup hashing. Linked in-app + in both store listings.

## C. Build / release infrastructure

- ⛔ **No EAS setup.** `extra.eas` is empty and there is **no `eas.json`**. Run `eas init`
  for `nmao-duel` (decide the Expo org/account), add dev/preview/production build profiles,
  and a submit profile for both stores.
- ◻️ **App icon + splash/adaptive icon.** `icon` is null and there is no splash. Add iOS icon,
  Android adaptive icon (fore/background), and a splash screen.
- ◻️ **Version/build numbers.** Currently `0.0.1`, no `ios.buildNumber` / `android.versionCode`.
  Set a real 1.0.0 + build/version codes (EAS can auto-increment).
- ◻️ **Permission usage strings.** If capture is added: camera, microphone, photo-library
  `Info.plist` strings (iOS) + Android manifest permissions, each with a user-facing reason.
- ◻️ **Store app records.** Create the iOS app in App Store Connect (bundle `us.nmao.duel`)
  and the Play Console app (package `us.nmao.duel`); enable Play App Signing. Encryption
  declaration is present (`ITSAppUsesNonExemptEncryption`).
- ◻️ **Push / OTA (if used).** No `expo-notifications` / `expo-updates` deps yet — add +
  configure APNs/FCM and update channel only if the launch needs them.

## D. Store listing assets

- ◻️ **Screenshots** — iPhone 6.7"/6.5", iPad (if iPad supported), Android phone + tablet;
  Play **feature graphic** (1024×500).
- ◻️ **Listing copy** — name, subtitle/short description, full description, keywords, category,
  support URL, marketing URL, privacy-policy URL.
- ◻️ **Age rating / content** — Apple age rating questionnaire + Play IARC rating (UGC +
  minors → answer carefully). **Apple privacy nutrition labels** + **Play Data Safety** form.
- ◻️ **Reviewer demo account** — a login that reaches the full flow (Apple requires it; the
  UGC + minors nature means the reviewer must see consent + report/moderation).

## E. Pre-submission QA (the thorough scan will cover)

- ◻️ On-device end-to-end: auth → onboard/consent → enter duel → upload (password said) →
  vote (watch gate on real video) → report (confirmation/warning) → reveal → merch/sponsor.
- ◻️ Live integrity checks: dedup hashing populates (MC "Video reuse" card), weekly password
  shows + rotates, wrong-password quorum hides correctly, safety quorum behaves.
- ◻️ Crash/perf, deep links, offline/slow network, accessibility, light/dark, RTL/locale,
  and a security/RLS pass on the duel RPCs.

---

## Already done (so it's not re-litigated)
Voting (watch-to-vote, spectator + competitor paths), sponsor frames/ads/spotlight/giveaway/
challenge surfaces, the monthly reveal, the weekly-password banner, and **reporting with
anti-grief + the false-report warning** are built. Mission Control has the Dueliverse console
(sponsors, live duels, voting & integrity incl. the gate toggle, dedup card, weekly-password
card). Backend (dueling engine, dedup Phase 1, passwords, reporting) is deployed.

## Likely true blockers (do first)
1. **expo-video playback** (A) — nothing else matters if clips don't play.
2. **Duel creation + upload** (A) — duelists can't participate without it.
3. **EAS + icon/splash + store records** (C) — can't build or submit at all.
4. **Account deletion + EULA/block + consent gate** (B) — hard store-review gates.
