# Stickers — collectible, giftable reward layer (SPEC, not built)

**Status:** design spec, 2026-11-04. Not implemented. Tournament app (Compete) + Tournament DB (`oxzuavpyoetchwebdejp`, `nmao` schema).

## 1. Why it exists (vs. the systems we already have)
A fourth progression layer that is deliberately *different* from the three we have:
- **Badges** = fixed achievements. **Living frames** = your border, auto-evolving with a metric. **Medallion** = the seasonal collectible you assemble.
- **Stickers** = the only layer that is **player-chosen AND socially transferable** — decoration you *arrange* on your border, and tokens you *hand to each other* after duels. The peer-to-peer recognition is the point: it keeps mid-ladder / losing players engaged (the retention leak in every rating system).

Precedent: Pokémon GO's stickers (earned items attached to gifts) + Clash-Royale-style capped donations + bind-on-trade from MMO economies.

## 2. Two classes (the split does the heavy lifting)
| | **Encouragement** (commons) | **Honors** (rare / earned) |
|---|---|---|
| Earned by | completing/winning duels, watching+voting | hot streaks, undefeated runs, podiums, **Grand Champion**, season events |
| Transfer | **freely giftable** (transfer, capped) | **bound to you** — proof, can't be given away |
| Expiry | none (optional: *seasonal* commons sunset with the season) | **never** |

## 3. Economy — supply vs. sinks (every giftable economy inflates without sinks)
- **Supply:** RNG drops (participation + win + soft pity) and direct Honor awards.
- **Sinks:** bind-on-trade, common-inventory cap, daily send/receive caps, optional seasonal-common sunset.
- **Never a sink:** earned/bound Honors.
- Gifting is a **TRANSFER** (spend one from your unbound stock), **never a copy** (a copy floods supply).

**Drop table (illustrative, all tunable via config):**
| On a completed duel | Common | Uncommon | Rare | Bound Honor |
|---|---|---|---|---|
| Lost | ~25% | 3% | 0.5% | — |
| Won | ~60% | 12% | 3% | — |
| Hot streak / GC / season | — | — | — | guaranteed, bound |

**Soft pity:** per-competitor "winless-of-rare" counter → guarantee a Rare at threshold (e.g. 20) so RNG never feels like a rip-off.

## 4. Four anti-abuse rails (mandatory)
1. **Daily caps** — gifts sent/received per day (GO-style, stops bots/spam); max **1 sticker per competitor per duel you watched**.
2. **Bind-on-trade** — received stickers bind to the recipient; cannot be re-gifted (caps the chain).
3. **Common-inventory cap** — hold up to N commons; gift or place to make room (gentle "use it" pressure, NO expiry resentment).
4. **Decoupled from the vote** — gifting never touches the tally or rating, and the vote stays private → removes the vote-buying / collusion vector. (Ties to [[tournament-vote-integrity]].)

## 5. Safety / COPPA
Stickers are a **fixed, curated art library** — no user art, no free text, no custom messages, no real-money trade. That removes almost the entire UGC/harassment/COPPA surface (nothing to moderate). This is what makes the feature *safer than it looks*. (NMAO #1 exposure = COPPA.)

## 6. Fan Favorite
Track stickers **received** → a visible "Fan Favorite" stat + leaderboard board. Second status axis beyond win-rate: the entertaining/stylish competitor who loses more than they win can still top it. Retention for the middle of the ladder.

## 7. Placement / rendering
Each frame gets a few **sticker slots** (3–4, on the shelf/corners); player arranges them. Stickers render as an overlay *layer* on the existing `RingFrame` / `LivingFrame` at fixed slot coordinates — *alongside*, not replacing, the frame's own motifs. Cap the count so borders stay clean.

## 8. Data model (nmao schema)
- `sticker_defs` — id, code, name, rarity, class (encouragement|honor), season_id (nullable), art_key, giftable, expires (bool), active.
- `sticker_inventory` — competitor_id, def_id, **unbound_qty** (giftable stock), **bound_qty** (kept/placed). Gift = unbound_qty-- on sender, bound_qty++ on recipient. Honors awarded straight to bound_qty.
- `sticker_placements` — competitor_id, slot_index, def_id (what's on the border + order).
- `sticker_gifts` — from_competitor, to_competitor, def_id, duel_id, created_at (audit + daily caps + Fan Favorite tally).
- `sticker_award_config` — drop odds, pity threshold, daily caps, inventory cap (mirror the `dueling_award_config` pattern).

## 9. Award hooks
- `on_duel_completed` → roll drops (participation/win odds + pity counter) → grant unbound commons/uncommons/rares.
- streak / placement / Grand Champion (existing dueling + badge award engine) → grant **bound** Honor sticker.

## 10. UI surfaces
- **Sticker Book** (Honors tab): collection, counts, rarity, locked/unlocked.
- **Border editor**: drag stickers into frame slots.
- **Gift in the ring**: after watching a duel, tap a competitor → "Send a sticker" → pick from unbound stock → confirm (counts toward daily cap; either/both competitors; decoupled from vote).
- **Fan Favorite** stat on profile + a leaderboard board.

## 11. Phasing
- **v1 (low risk):** earn (drops + Honor awards) + Sticker Book + place-on-border + render. No gifting.
- **v2:** gifting in the ring + caps + bind-on-trade + Fan Favorite.

## 12. Open decisions (Brad)
1. Common-inventory **cap** instead of shelf-life? (rec: yes)
2. **Seasonal commons** that sunset with the season — in or out? (nice thematic sink, ties to medallion seasons)
3. Drops on **participation+win** (rec) or **win-only**?
4. Ship **v1 (earn+place) first**, gifting as a fast-follow? (rec: yes)

Related: [[living-frames]], [[badge-engine-coverage]], [[medallion-collectible]], [[tournament-vote-integrity]], [[monthly-reveal-ceremony]].
