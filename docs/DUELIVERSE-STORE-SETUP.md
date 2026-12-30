# Dueliverse — store setup runbook (credential-gated steps)

The steps that need Brad's accounts/credentials, so they can't be scripted here. Everything
code-side (eas.json, app.json, native project, EFs, COPPA gates, metadata answers) is in the repo.
Form answers (privacy labels, data-safety, age-rating) are drafted in **`docs/DUELIVERSE-STORE-METADATA.md`** — copy from there.

**App identity:** name **Dueliverse** · slug `nmao-duel` · bundle/package **us.nmao.duel** ·
Expo org **nmao3** · projectId `7daa8512-190b-45a8-bcc9-2ee1d9ea0134` · Apple Team **BYS8GWQB7Y**.

---

## ⚠️ 0. Decide these FIRST — they gate everything below
Both are in `DUELIVERSE-STORE-METADATA.md` §E. Picking the store rating/labels before these are settled means redoing them.
- ☐ **Age-rating strategy.** A UGC + mild-sport-violence app points to Apple **17+**, but 17+ bars the under-18 competitors the product courts. Choose: (a) adults + guardian-managed minor path, (b) lower rating with the full consent/moderation stack live, or (c) **voters-only at launch, defer minor competitors** (lowest-risk fastest path). Drives the whole store posture.
- ☐ **Consent collection on/off at launch (counsel).** The guardian-consent VPC flow is env-gated OFF (`DUEL_CONSENT_ENABLED`). If launching voters-only (option c), it can stay off and minors simply can't upload. If minors compete at launch, counsel must approve a non-monetary VPC method first.

---

## 1. Expo / EAS
- ✅ `eas login` (nmao3) + `eas init` — projectId written to `app.json`.
- ✅ iOS **simulator dev build** built, installed, facade verified on-device.
- ☐ **Android internal build:** `cd duel && eas build --profile preview --platform android` → internal APK/AAB for testing.
- ☐ **Production builds** (after art + store records exist): `eas build --profile production --platform all`.

## 2. Apple — App Store Connect
- ☐ **Reserve the name "Dueliverse"** (coined/distinctive; do a quick clearance first — see the brand note in `app.json`).
- ☐ Register bundle id **us.nmao.duel** in the Apple Developer portal (if not already), then create the ASC app record (primary language, SKU).
- ☐ Copy the numeric **ASC App ID** into `duel/eas.json` → `submit.production.ios.ascAppId` (currently `REPLACE_WITH_DUELIVERSE_ASC_APP_ID`).
- ☐ **App Privacy "nutrition label"** — enter from metadata doc **§B**. (No ATT prompt: nothing is used for tracking.)
- ☐ **Age rating** questionnaire — answers in metadata doc **§D** (depends on decision 0).
- ✅ **Data deletion** requirement (Guideline 5.1.1(v)) — satisfied by in-app Profile → Delete my account (`delete-account` EF, Verify JWT ON, deployed).
- ☐ Screenshots (needs final art) + privacy-policy URL (decision in §E).
- ☐ `eas submit --profile production --platform ios`.

## 3. Google — Play Console
- ☐ Create the app: package **us.nmao.duel**; enable **Play App Signing**.
- ☐ **Service-account key** — reuse the existing Play Developer API service account (already provisioned for NMAO; see memory). Place at `duel/play-service-account.json` (git-ignored — **do NOT commit**) or point `submit.production.android.serviceAccountKeyPath` at its path.
- ☐ **Data safety** form — from metadata doc **§C**.
- ☐ **Content rating (IARC)** questionnaire — from metadata doc **§D**; set target-age bands per decision 0. (Any under-13 band ⇒ Google Play **Families** obligations.)
- ☐ **Data-deletion URL** (Play requires a public URL even though deletion is in-app) — §E item 3.
- ☐ Feature graphic (1024×500) + screenshots (needs final art).
- ☐ `eas submit --profile production --platform android` → **internal** track first.

## 4. Both stores — before submitting for review
- ☐ **Final art** dropped into `duel/assets/` at the same paths (`icon.png`, `splash.png`, `adaptive-icon.png`) — replaces the gold placeholders. Then rebuild production.
- ☐ **Privacy-policy URL** + **support URL** live and linked (the in-app EULA points at `https://nmao.us/terms` — confirm it exists / carries the policy; §E item 3).
- ☐ **Reviewer demo account** that reaches the full flow (sign up → vote; and, if minors compete at launch, the guardian-consent path). Note it in review notes **with** the UGC/moderation design (report + block + EULA zero-tolerance + 24h action) and the minor-consent model — reviewers scrutinize UGC apps (Apple 1.2 / Play UGC policy).
- ✅ `delete-account` EF deployed (Verify JWT ON), reachable from Profile.
- ✅ Camera/mic permissions removed (only media-library remains) — nothing extra to justify in review.

---

### Pointers
- Form answers: `docs/DUELIVERSE-STORE-METADATA.md` (privacy policy, Apple labels §B, Play data-safety §C, ratings §D, open questions §E).
- Full engineering status + COPPA model: memory `dueliverse-submission-checklist`.
