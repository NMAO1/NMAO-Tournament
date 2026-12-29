# Duel Video Dedup / Anti-Reuse — Build Scope

**Status:** SCOPE (not built). Supersedes the "weekly dueling hash dedup" line in
the video-integrity notes, which was a one-liner with no design.
**Product:** Dueliverse (Tournament backend `oxzuavpyoetchwebdejp`).
**Author:** Claude · 2026-12-29.

---

## 1. Goal & threat model

Duelists upload a video each time they duel. The integrity risk is **video reuse**:

| # | Threat | Example | Catchable by |
|---|--------|---------|--------------|
| T1 | **Self re-use** | A competitor banks one strong clip and re-submits it in a later week / duel as if freshly filmed. | hash (exact if re-uploaded as-is; perceptual if re-encoded) |
| T2 | **Cross-competitor re-use** | Two accounts (or a coach feeding students) submit the same clip. | hash (exact or perceptual) |
| T3 | **Stale footage** | Old performance passed off as current — not a byte-match to anything on file, just not filmed recently. | NOT a hash problem — needs a freshness proof (see §11) |
| T4 | **Re-encode evasion** | Same performance, re-exported/trimmed so bytes differ. | perceptual hash only (exact hash fails) |

Hashing addresses **T1, T2, T4**. It does **not** address **T3** (that's the
weekly-password idea in §11). This scope is the hashing pipeline; §11 flags the
complement so the two aren't confused again.

**Design stance:** detection **flags for an operator**, never auto-punishes. A hash
match sets the duel to `moderation_status='under_review'` and surfaces in Mission
Control; a human decides no_contest / forfeit / dismiss. False positives (legit
rematch footage, a shared school highlight) are expected, so no auto-forfeit.

---

## 2. Current state (grounded in the repo)

- **Storage:** duel videos live in the **private `entry-videos`** bucket, under the
  competitor's own folder (shared with judged-entry + in-house video). 500 MB cap,
  `mp4` / `mov` / `webm`. Competitor-scoped RLS.
- **DB:** `duels.challenger_video` / `duels.opponent_video` hold the **storage path**
  (not a public URL). Set by `submit_duel_video(p_duel_id, p_competitor_id, p_video_url)`
  (SECURITY DEFINER; validates participant + `status='accepted'` upload phase).
- **Moderation machinery already exists** → reuse it, don't rebuild:
  `duels.moderation_status` (`ok` | `under_review` | `removed`), `duel_reports`
  (with a `status` workflow + `resolved_by`/`resolved_at`), and the
  `resolve-duel-report` Edge Function.
- **Retention:** `purge-expired-videos` cron removes objects + nulls the DB video
  columns after ~12 months of competitor inactivity.
- **NO** hash / fingerprint column or table anywhere today.
- **Tooling reality:** Supabase **Edge Functions run on Deno with no ffmpeg**.
  `crypto.subtle.digest` (SHA-256) IS available there; **frame/perceptual hashing is
  not** — that needs ffmpeg, which exists only outside the EF runtime (a worker/container).

---

## 3. Hash approaches & trade-offs

| | **Exact (SHA-256 of bytes)** | **Perceptual (frame-sampled fingerprint)** |
|---|---|---|
| Catches | Literal re-upload of the same file | Same performance even if re-encoded/trimmed/resized |
| Cost | Trivial | ffmpeg frame-sample + pHash per frame; heavier |
| Runs in an EF? | **Yes** (stream object → `crypto.subtle.digest`) | **No** — needs ffmpeg → a worker/container |
| Evadable by | Any re-encode (phones re-encode on share/trim!) | Only by re-performing; robust to encode changes |
| Match test | equality on `sha256` (indexed) | Hamming distance over fingerprint < threshold |

**Reality check:** phones routinely re-encode on trim/share, so **exact hash alone will
miss a motivated cheater** but is near-free and catches the lazy case immediately.
Perceptual is the real anti-reuse but costs infra. → phase them (§8).

**Why not a third-party video-fingerprint API (Pex, Videntifier, AWS Rekognition):**
these are the videos of **minors**. Sending them to a third party needs a DPA and
widens the COPPA surface for marginal benefit. Prefer a **self-hosted ffmpeg worker**
so minors' footage never leaves our infra. (See §9.)

---

## 4. Data model

```sql
-- one row per submitted duel video
create table duel_video_hashes (
  id              uuid primary key default gen_random_uuid(),
  duel_id         uuid not null references duels(id) on delete cascade,
  competitor_id   uuid not null references competitors(id) on delete cascade,
  side            text not null check (side in ('challenger','opponent')),
  storage_path    text not null,              -- entry-videos path at submit time
  sha256          text,                        -- hex; null until hashed (Phase 1)
  phash           bytea,                       -- frame-fingerprint; null until Phase 2
  duration_s      numeric,                     -- from ffprobe (Phase 2)
  bytes           bigint,
  status          text not null default 'pending'
                    check (status in ('pending','hashed','failed','skipped')),
  hashed_at       timestamptz,
  created_at      timestamptz not null default now(),
  unique (duel_id, side)
);
create index duel_video_hashes_sha_idx  on duel_video_hashes(sha256) where sha256 is not null;
create index duel_video_hashes_comp_idx on duel_video_hashes(competitor_id);
```

- **Keep the hash row even after `purge-expired-videos` nulls the video** — the hash
  is the whole point of cross-time dedup. Hashes are tiny and carry no footage. Add a
  carve-out so retention does NOT delete `duel_video_hashes` (only the objects).
- A separate `duel_video_matches` (hash_id, matched_hash_id, kind exact|perceptual,
  distance, created_at) records detected collisions for the operator view & audit.

---

## 5. Pipeline flow

**Submit-time (primary):**
1. `submit_duel_video` succeeds → enqueue a hash job (insert `duel_video_hashes` row
   `status='pending'`; trigger the worker via `pg_net`/webhook, or let the sweep pick it up).
2. Worker/EF pulls the object from `entry-videos` (service role), computes the hash(es),
   writes `sha256` (+ `phash`/`duration_s` in Phase 2), sets `status='hashed'`.
3. **Match check (weekly-model aware):** a competitor uploads **one video per dueling
   week** and it is **reused across all that week's duels** — so the same bytes on many
   duels in the **same week by the same competitor is LEGITIMATE** and is suppressed. A
   match is a violation only when the prior video with the same `sha256` is (a) a
   **different competitor** (theft/sharing, any week), or (b) the **same competitor in a
   different week** (stale reuse of an old clip — the weekly spoken password catches this
   too). Week is bucketed on the hash row's `created_at` until a formal dueling-week
   schedule exists. (Implemented in `record_duel_video_hash`, migration 20261229420000.)
4. On a match → insert `duel_video_matches`, set `duels.moderation_status='under_review'`,
   create a **system** `duel_reports` row (`reason='duplicate_video'`,
   `reporter_competitor_id=null`), and let the existing report/MC flow take over.

**Nightly/weekly sweep (backstop):** a cron hashes any `pending`/`failed` rows the
submit path missed and re-runs perceptual matching as new fingerprints land. This is the
"weekly dueling hash dedup" cadence from the original note.

---

## 6. Compute placement

- **Phase 1 (exact):** an Edge Function `hash-duel-video` streams the storage object and
  digests it with `crypto.subtle.digest('SHA-256', …)` over a **chunked Web Stream**
  (never buffer a 500 MB file in memory). Triggered on submit + by the sweep. No new infra.
- **Phase 2 (perceptual):** a small **ffmpeg worker container** (Fly.io / Cloud Run /
  Railway) with a `POST /hash {path}` endpoint: service-role-downloads the object,
  `ffmpeg` samples N frames (e.g. 1 fps or keyframes) → per-frame dHash/pHash → a compact
  fingerprint + `ffprobe` duration, writes back to `duel_video_hashes`. The EF/cron calls
  it; the container holds ffmpeg (impossible inside the EF). Budget a few $/mo idle.

---

## 7. Mission Control surfacing

- **Voting & integrity** already flags burst/unwatched/lopsided (shipped 2026-12-29).
  Add a **"duplicate video"** flag when a duel has an open `duel_video_matches` row,
  linking to the matched prior duel, with same-vs-cross-competitor labeling.
- **Moderation page** (`moderation.html`) is where the `duplicate_video` `duel_reports`
  land for resolve (uphold → no_contest/forfeit via existing `admin_*` actions; dismiss).
- New staff-gated read `admin_duel_video_matches(p_limit)` (`_require_staff()` +
  revoke public/anon, grant authenticated) feeding both.

---

## 8. Phasing & rough effort

| Phase | Deliverable | Infra | Effort | Catches |
|---|---|---|---|---|
| **1 — Exact hash** | `duel_video_hashes` + `duel_video_matches` tables, `hash-duel-video` EF (streamed SHA-256), submit enqueue, match→moderation, MC flag + `admin_duel_video_matches`, retention carve-out | none (EF only) | ~1 focused session | T1/T2 **when re-uploaded as-is** |
| **2 — Perceptual** | ffmpeg worker container + `phash`/`duration` columns populated, Hamming-distance matcher, nightly sweep re-match | 1 small container (~$/mo) | ~1–2 sessions + deploy | T1/T2/T4 incl. re-encodes |
| **3 — Ops/tuning** | thresholds, appeal/allowlist (legit rematch), metrics, retention-of-hashes audit | none | small | — |

Phase 1 is the low-risk win and makes the MC "duplicate video" flag real. **With the weekly
freshness password (§11) now the confirmed direction, Phase 2 (perceptual) is downgraded to
"only if cheating proves real"** — the password covers most of what perceptual would, without
a container or monthly cost.

---

## 9. COPPA / privacy / retention

- Videos are **minors'** footage. The pipeline only reads bytes to hash; **no human sees
  anything unless a match flags it** into the existing moderation review.
- **Keep footage on our own infra** — self-hosted ffmpeg worker, no third-party
  fingerprint API (would need a DPA + widen the minors surface for little gain).
- **Retain the hash rows past video purge** (§4) but never the footage beyond the current
  12-mo retention; align with `purge-expired-videos` (exclude `duel_video_hashes` from its
  delete; it already only touches objects + the `duels.*_video` columns).
- Store fingerprints, not frames. No thumbnail/preview extraction in Phase 2 unless an
  operator review explicitly needs it (and that's the moderation flow, already consented).

---

## 10. Open decisions (need Brad)

1. ~~How far to build now~~ **RESOLVED:** Phase 1 (exact) is built; Phase 2 (perceptual)
   deferred — the weekly freshness password (§11) is the chosen complement instead.
2. ~~Hashing vs weekly password~~ **RESOLVED:** both — hashing (reuse) + weekly password
   (staleness) are complementary, neither redundant.
3. **Password verification at scale** (§11) — deterrent + check-on-flag + spot-check now, or
   invest in ASR auto-verify later? (dueling has no judge watching every clip.)
4. **Formal dueling-week schedule** — currently week is bucketed on `created_at`; do we want
   an explicit weekly window/schedule table (which the password cadence would also use)?
5. **Phase-2 trigger** — only revisit perceptual if real re-encode cheating shows up.

---

## 11. Freshness password — the confirmed complement (CHOSEN DIRECTION)

Confirmed 2026-12-29: dueling will use an **on-screen password said each week**, and the
same password for the whole week is acceptable. This is the freshness half that hashing
cannot do, and together with Phase-1 exact hash it is the full integrity story — so
**perceptual hashing (Phase 2) is downgraded to "only if cheating proves real."**

**Model:**
- **One video per dueling week per competitor**, reused across that week's duels (so
  same-week reuse is legitimate — see §5). The video **says that week's password on screen**.
- **Window = week; one password per week** (everyone that week says the same phrase). This
  proves *filmed-this-week* (freshness) across weeks. It does **not** distinguish within a
  week — that's still the hash's job for cross-competitor theft.

**What it catches that hashing can't:** T3 staleness — old footage that matches nothing on
file but was filmed before this week's password existed.

**Verification (the real design question — dueling has no judge watching):**
- **Deterrent + check-on-flag:** competitors know the password is required and checked;
  the password becomes a review criterion whenever a duel reaches moderation — including
  when a **hash match or a report** sends it there (same `moderation_status` / `duel_reports`
  surface this pipeline already uses, visible on the "Video reuse" MC card).
- **Spot-check** a random sample each week.
- **Later / optional:** ASR auto-verify the spoken phrase (on-platform only — minors' audio,
  COPPA) to check-at-scale without a human.

**Build (separate, small, upcoming):** issue a weekly password (reuse/extend the judged
side's password mechanism + a schedule), surface it in the duel app before filming, and add
"wrong/absent password" to the moderation review path. No ffmpeg, no new infra.
