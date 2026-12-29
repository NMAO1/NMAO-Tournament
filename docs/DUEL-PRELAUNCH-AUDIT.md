# Duel App — Pre-Launch Readiness Audit

READ-ONLY audit of `duel/` (standalone "Duel" RN/Expo app) against pre-launch criteria.
Scope: `duel/` + its config only. Backend = shared Tournament project `oxzuavpyoetchwebdejp`.
Date: 2026-12-28.

## Verdict at a glance
The pure-voter crash surface is **well guarded** — every screen that needs a competitor id
(`MyDuels`, `Team`) null-checks `myCompetitors()[0]` before dereferencing, and the voter vote
path uses only `public`-schema RPCs. No hard P0 crash for a signed-in voter was found. The
blockers are **app-identity / deep-link / placeholder** issues that must be resolved before store
submission, plus one latent schema bug (`duel_gate_state`) that will break the moment the consent
gate is wired into UI.

Counts: **P0 = 2 · P1 = 5 · P2 = 6**

---

## 1. Crash / break risks for a pure VOTER (signed-in, no competitor record)

### P1 — `duelGateState()` calls an RPC that 404s over REST (latent; fires when wired)
- **Issue:** `gates.ts` calls `supabase.rpc("duel_gate_state", …)`. Confirmed via DB: this function
  lives in the **`nmao`** schema, not `public` — PostgREST will return 404/`PGRST202`. The reader
  "fails safe" to all-gates-false, so when it is wired into the duel/go-public UI, a legitimately
  consented competitor will be **silently blocked from dueling**. Not user-facing *yet* (see §5), so
  P1 not P0.
- **Evidence:** `duel/lib/gates.ts:10` (`supabase.rpc("duel_gate_state", …)`); DB confirms
  `duel_gate_state` → schema `nmao`. All other duel RPCs (`duel_spectator_queue`,
  `cast_duel_vote_as_voter`, `duel_vote_queue`, `cast_duel_vote`, `request_duel`, `my_duel_results`,
  `duel_reveal`, `my_competitor_school`) are in `public` and resolve fine.
- **Fix:** Add a `public.duel_gate_state` wrapper (SECURITY DEFINER) that calls the `nmao` fn, or
  move/expose it, before any screen imports `duelGateState`.

### P2 — "Enter a duel" button is inert (no `onPress`)
- **Issue:** The primary CTA on the My Duels tab renders but does nothing — a voter (or anyone)
  taps it and gets no response, which reads as broken.
- **Evidence:** `duel/screens/MyDuels.tsx:36-38` — `<TouchableOpacity>` with no `onPress`.
- **Fix:** Wire to the event picker / `requestDuel`, or disable/hide it until that slice ships.

### Verified safe (no action)
- `Arena` voter path: `spectatorQueue()` + `castVoteAsVoter()` take no competitor id; errors are
  caught and degrade to `[]`/toast, not a crash (`duel/lib/duel.ts:26-42`, `duel/screens/Arena.tsx:19-35`).
- `MyDuels`: guards `if (!comps.length) { setResults([]) }` before `myDuelResults(comps[0].id)`
  (`duel/screens/MyDuels.tsx:24-30`).
- `Team`: `comps[0] ?? null` → renders the "You're here as a voter" branch when null
  (`duel/screens/Team.tsx:20-23,41-47`).
- `Profile`: pure display; `session.user.email` only read inside a `session` branch
  (`duel/screens/Profile.tsx:35-37`).
- `reveal.ts` coerces every field defensively and returns `null` on malformed payloads
  (`duel/lib/reveal.ts:91-111`); only reachable once a competitor has settled duels.

---

## 2. Deep-link / app-identity mismatches

### P0 — Watch-page deep link uses the BUNDLE ID, not the registered URL scheme
- **Issue:** `app.json` registers the custom scheme **`nmao-duel`** (so the OS handles
  `nmao-duel://…`). The public watch page deep-links to **`us.nmao.duel://duel/<id>`** — that is the
  *bundle identifier*, not the scheme. No app is registered for `us.nmao.duel://`, so **every
  "open in app" deep link from the watch page will fail** and fall through to the store links.
- **Evidence (authoritative = `app.json`):**
  - `duel/app.json:5` → `"scheme": "nmao-duel"` (what the app actually registers).
  - `duel/web/watch.html:305` → `APP_SCHEME: "us.nmao.duel://"`; used at `watch.html:325` and
    referenced in the comment at `watch.html:10,323`.
- **Fix:** Make them identical. Either set `watch.html` `APP_SCHEME` to `"nmao-duel://"`, or decide
  the final scheme and set both. (Pick one as the brand decision in §3 is resolved.)

---

## 3. Placeholder identity (must be set before store submission)

### P0 — Bundle id / package / app name / slug are all explicitly placeholder
- **Issue:** Brand + ids are flagged as placeholder pending the consumer-brand decision; they must
  be locked before any App Store / Play submission.
- **Evidence:** `duel/app.json:3` `"name": "NMAO Duel"`, `:4` `"slug": "nmao-duel"`,
  `:9` `"comment": "PLACEHOLDER brand/ids — revisit once the consumer brand is locked…"`,
  `:12` `"bundleIdentifier": "us.nmao.duel"`, `:16` `"package": "us.nmao.duel"`;
  `duel/README.md:10` repeats "Placeholders to revisit".
- **Fix:** Lock the brand, set final name/slug/bundle id/package, remove the `comment` key.

### P1 — No app icon / splash configured; default Expo icon in place
- **Issue:** `app.json` declares no `icon` or `splash`. The only icon asset is a single
  `App-Icon-1024x1024@1x.png` (default Expo placeholder) and there is no `duel/assets/` dir.
  Submission needs a real branded icon + splash.
- **Evidence:** `duel/app.json` (no `icon`/`splash` keys); `ls duel/assets` → absent;
  `duel/ios/NMAODuel/Images.xcassets/AppIcon.appiconset/App-Icon-1024x1024@1x.png` (lone default).
- **Fix:** Add branded icon + splash assets and reference them in `app.json`.

### P1 — No EAS project config (no `eas.json`, no `extra.eas.projectId`)
- **Issue:** EAS/store config not set up; cannot build/submit as-is. README acknowledges it is
  deferred ("nmao3 org, like Compete").
- **Evidence:** no `duel/eas.json`; `app.json` has no `extra.eas.projectId`; `duel/README.md:19-20`.
- **Fix:** Create `eas.json`, link the `nmao3` EAS project, add `extra.eas.projectId`.

### P1 — Watch-page store links are literal `TODO`
- **Issue:** App Store / Play fallback URLs on the public watch page point at `idTODO` /
  `?id=TODO` — broken links for any user without the app.
- **Evidence:** `duel/web/watch.html:307-308` (`APP_STORE_URL`, `PLAY_STORE_URL`).
- **Fix:** Replace with the real store listings at launch.

### P2 — `version` is `0.0.1`
- **Evidence:** `duel/app.json:6`, `duel/package.json:3`. Bump to a real launch version.

---

## 4. Env / anon-key correctness

### OK (no issue) — credentials target the correct project and nothing secret is committed
- `duel/lib/env.ts:5` `SUPABASE_URL = https://oxzuavpyoetchwebdejp.supabase.co` ✓ (Tournament project).
- `duel/lib/env.ts:7-8` anon key JWT decodes to `ref: oxzuavpyoetchwebdejp`, `role: anon` ✓ — a
  publishable client key, correctly in source (RLS is the boundary). No `service_role` key present.
- `duel/lib/supabase.ts:27-36` constructs the client with this URL/key and the proven RN-0.86
  header workaround; session persisted via `expo-secure-store` ✓.

### P2 — Anon key is duplicated inline in the watch page (drift risk)
- **Issue:** The same anon key is hard-coded a second time in `watch.html`. Fine to expose (anon),
  but two copies can drift if the key is ever rotated.
- **Evidence:** `duel/lib/env.ts:8` and `duel/web/watch.html:303`.
- **Fix:** Note the two must be rotated together, or source the watch page from a shared constant.

---

## 5. Dead / stub code, TODO markers, mock data on user-facing paths

### P1 — Mock duels are shown to signed-out users as real duels
- **Issue:** Signed-out Arena renders `mockDuels` (fabricated competitors/schools — "Ava K." vs
  "Mateo R." @ "Summit Martial Arts", etc.) styled identically to live duels. At launch a logged-out
  visitor sees fake content presented as the real feed.
- **Evidence:** `duel/screens/Arena.tsx:7,38` (`const feed = session ? duels : mockDuels`);
  `duel/lib/mockDuels.ts:8-37`.
- **Fix:** Replace the signed-out teaser with the live `spectatorQueue()` (or a clearly-labeled
  demo), and drop `mockDuels` from the user-facing path before launch.

### P2 — `gates.ts` (`duelGateState`) is defined but imported nowhere
- **Evidence:** no non-`node_modules` reference to `duelGateState`/`gates` (grep). Dead until wired;
  see the §1 schema bug it carries.

### P2 — Unused RPC wrappers in `lib/duel.ts`
- **Issue:** `voteQueue` (competitor queue; Arena uses `spectatorQueue` instead), `castVote`
  (legacy competitor path), and `requestDuel` are exported but unused by any screen.
- **Evidence:** `duel/lib/duel.ts:16,46,54`.
- **Fix:** Keep if the competitor slice is imminent; otherwise prune to reduce surface.

### P2 — Skeleton copy visible in the UI
- **Issue:** User-visible "Skeleton — will open the event picker…" and "…voter_stats) — skeleton."
  strings ship as-is.
- **Evidence:** `duel/screens/MyDuels.tsx:40`, `duel/screens/Profile.tsx:27`.
- **Fix:** Replace with real content or remove before launch.

### P2 — Profile stats are hard-coded "—" placeholders
- **Issue:** Rating / win streak / "called it" and voter-stats card are static placeholders, not
  bound to `voter_stats`.
- **Evidence:** `duel/screens/Profile.tsx:20-28`.
- **Fix:** Bind to `voter_stats` (the voter-first value prop) before launch, or soften framing.
