# Dueliverse store assets

Marketing screenshots + Google Play feature graphic for the standalone **Dueliverse** app
(`duel/`, bundle `us.nmao.duel`). Built from **real** app screens captured on an iPhone 17
Pro Max simulator (native 1320×2868), framed in branded crimson↔azure panels with headlines.
Regenerated from `scratchpad/build_store.py` (SVG background via Chrome headless + PIL device
framing); source captures are the real signed-in Arena / Reveal / Verdicts / My Duels / Profile.

The in-app tagline stays **"The crowd decides. Every duel."** — the headlines below are
marketing copy for the store listing only.

## Screenshots (same 5, rendered per store size)

| # | File | Screen shown | Headline |
|---|------|--------------|----------|
| 1 | `01-you-are-the-judge` | Arena live showdown (Diego vs Ryan, VS, vote bar) | YOU ARE **THE JUDGE** |
| 2 | `02-the-crowd-crowns-the-champion` | Reveal crown ceremony (Ava wins, tally, sponsor) | THE CROWD CROWNS **THE CHAMPION** |
| 3 | `03-enter-a-duel-free` | My Duels (Enter a duel, weekly password, results) | ENTER A DUEL **IT'S FREE** |
| 4 | `04-did-you-call-it` | Your Verdicts (100% call rate, Called it ✓) | DID YOU **CALL IT?** |
| 5 | `05-win-sponsor-prizes` | Profile (stats, Sharp-Eye, prizes → dojo) | WIN REAL **SPONSOR PRIZES** |

## Store slots

- **`app-store-iphone-6.9/`** — 1320×2868. Apple's primary iPhone size (6.9"); App Store
  Connect auto-scales this for the 6.5"/6.7" slots, so no separate set needed.
- **`app-store-ipad-12.9/`** — 2048×2732. Required because `app.json` has `supportsTablet: true`.
- **`google-play-phone/`** — 1080×2340. Play phone screenshots (min 2; all 5 recommended).
- **`google-play-feature-graphic-1024x500.png`** — required Play feature graphic (logo lockup).

## Notes
- The clip panes show the 🥋 placeholder because the demo/seeded duels have no uploaded video;
  with real uploads those panes play the actual clips (`expo-video` is wired).
- To regenerate after a UI change: re-capture the 5 screens (`xcrun simctl io <udid> screenshot`)
  into `scratchpad/caps/`, then run `build_store.py`.
- Still Brad-side for submission: privacy-policy URL, age rating, ASC/Play app creation,
  reviewer demo account (see `docs/DUELIVERSE-STORE-METADATA.md` + `docs/DUELIVERSE-STORE-SETUP.md`).
