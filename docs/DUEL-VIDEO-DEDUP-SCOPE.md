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
3. **Match check:** look for a prior `hashed` row with the same `sha256` (Phase 1) or a
   `phash` within the distance threshold (Phase 2), on a **different duel**. Scope:
   platform-wide (catches T2) but surface whether the match is same-competitor (T1) vs
   cross-competitor (T2) — different operator meaning.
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

Phase 1 is the low-risk win and makes the MC "duplicate video" flag real. Phase 2 is the
actual deterrent and is the part that needs a container + a small budget decision.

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

1. **How far to build now** — Phase 1 (exact, free, catches the lazy case) only, or commit
   to Phase 2 (perceptual, needs a container + small monthly cost) as the real deterrent?
2. **Match scope on a hit** — flag same-competitor reuse only, or platform-wide
   cross-competitor too? (Cross-competitor has more false positives: shared school clips.)
3. **Worker host** for Phase 2 — Fly.io / Cloud Run / Railway (whatever the ops comfort is).
4. **Hashing vs weekly password (§11)** — do we want both, or is the password cheaper and
   enough? They catch different things (reuse vs staleness).

---

## 11. Complement, not a substitute: the weekly spoken password

The judged side already uses a **monthly password** the competitor states on camera,
proving the footage was filmed in-window. The dueling equivalent is a **weekly password**
(the original "weekly" cadence). It's cheap (no ffmpeg, human-verifiable), and it catches
**T3 staleness**, which hashing cannot. Hashing catches **reuse of a known clip**; the
password catches **old footage that matches nothing on file**. The strongest, cheapest
combination is likely **weekly password + Phase-1 exact hash**, with perceptual (Phase 2)
added only if cheating proves real. This doc scopes the hashing half; the password is a
separate small build (a per-week code surfaced in the duel app + shown/said in the clip,
checked at review).
