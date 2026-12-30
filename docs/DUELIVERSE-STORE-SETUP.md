# Dueliverse — store setup (credential-gated steps)

These are the steps that need Brad's accounts/credentials and so can't be scripted here.
Everything else (eas.json, placeholder assets, app.json field spec) is already in the repo.
App identity: name **Dueliverse**, slug `nmao-duel`, bundle/package **us.nmao.duel**,
Expo org **nmao3** (same org as Compete), Apple Team **BYS8GWQB7Y**.

## 1. Expo / EAS
1. `cd duel && eas login` (the nmao3 account).
2. `eas init` — creates the EAS project and writes `extra.eas.projectId` + `owner: "nmao3"`
   into app.json. (Apply the rest of the app.json field spec first — see the PR/commit note.)
3. First builds:
   - `eas build --profile development --platform ios` (simulator/dev-client) for local testing.
   - `eas build --profile preview --platform android` for an internal APK/AAB.
   - `eas build --profile production --platform all` once art + store records exist.

## 2. Apple — App Store Connect
1. **Reserve the name "Dueliverse"** in App Store Connect (brand is coined/distinctive; do a
   quick clearance first — see the app.json brand note).
2. Create the app record: bundle id **us.nmao.duel** (register it in the Apple Developer
   portal if not present), primary language, SKU.
3. Copy the numeric **ASC App ID** into `duel/eas.json` → `submit.production.ios.ascAppId`
   (currently `REPLACE_WITH_DUELIVERSE_ASC_APP_ID`).
4. Age rating questionnaire + **privacy nutrition labels** (declare: account/email, user
   content = videos, identifiers; third parties = none for tracking).
5. App Privacy → data deletion: the in-app "Delete my account" (this build) satisfies
   Guideline 5.1.1(v).
6. `eas submit --profile production --platform ios`.

## 3. Google — Play Console
1. Create the app: package **us.nmao.duel**; enable **Play App Signing**.
2. Reuse the existing Play **service-account key** (Play Developer API already provisioned for
   NMAO) — place it at `duel/play-service-account.json` (git-ignored; do NOT commit) or point
   `submit.production.android.serviceAccountKeyPath` at its real path.
3. **Data Safety** form (videos = user content, email, identifiers; no data sold/shared for
   ads) + target audience & content (UGC + minors → declare carefully) + IARC content rating.
4. Upload the **feature graphic** (1024×500) + screenshots.
5. `eas submit --profile production --platform android` to the `internal` track first.

## 4. Both stores — before review
- Final icon/splash/adaptive art dropped into `duel/assets/` (same paths).
- Privacy-policy URL + support URL live and linked in-app.
- A **reviewer demo account** that reaches the full flow (auth → consent → enter duel → vote →
  report), noted in the review notes along with the UGC/moderation and minor-consent design.
- Account-deletion EF (`delete-account`) deployed (Verify JWT ON) and reachable from Profile.
