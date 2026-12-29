# NMAO Duel — standalone app (skeleton)

Thin RN/Expo client over the **shared Tournament backend** (`oxzuavpyoetchwebdejp`) — a second client beside Compete, not a new backend. Built per `docs/DUEL-BUILD-BLUEPRINT.md` (Track D). Separate Expo app sharing `../packages/design-tokens`.

## Status: SKELETON
Navigation shell + screen stubs + wired Supabase client. Not yet feature-complete, not installed, not built.

- **Shell:** 4-tab IA — Arena (hero vote feed) · My Duels · Team · Profile. Opens on the Arena (voter-first). Reveal is a modal stub (`screens/Reveal.tsx`), reached from a settled duel, not a tab.
- **Backend:** `lib/supabase.ts` (proven client copied from Compete, same RN 0.86 header fix), `lib/duel.ts` (voteQueue/castVote/requestDuel/myDuelResults over the shared RPCs), `lib/gates.ts` (`duel_gate_state` consent reader).
- **Placeholders to revisit:** brand name / `slug` / bundle id (`us.nmao.duel`) in `app.json` — pending the brand decision (BLUEPRINT §8). Auth is a stub (no login screen yet). Screens render IA placeholders, not live data.

## Run
```
cd duel
npm install
npx expo run:ios      # or: npx expo run:android
```
(First install also builds the native projects via prebuild. EAS/store config comes later — nmao3 org, like Compete.)

## Next (to make it real)
1. Auth / voter-first onboarding (sign up as a voter without a competitor).
2. Bind Arena to `duel_vote_queue` + `cast_duel_vote` (needs the voter-identity cutover — BLUEPRINT §2.3 / migration `20261228120200` §A).
3. My Duels → event picker + `request_duel` (+ the consent "ask my parent" trigger for gated minors).
4. Team roster/standings; Profile rating + voter stats; Reveal ceremony.
