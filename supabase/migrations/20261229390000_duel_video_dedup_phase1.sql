-- =====================================================================
-- Duel video dedup — PHASE 1 (exact SHA-256). Scope: docs/DUEL-VIDEO-DEDUP-SCOPE.md
-- Tables + enqueue trigger + atomic hash/match/flag fn + staff read.
-- The EF `hash-duel-video` computes the digest and calls record_duel_video_hash.
-- Detection FLAGS for an operator (moderation_status→under_review + a system
-- duel_report), never auto-punishes. phash/duration columns are reserved for Phase 2.
-- =====================================================================

-- ---------- one row per submitted duel video ----------
create table if not exists duel_video_hashes (
  id            uuid primary key default gen_random_uuid(),
  duel_id       uuid not null references duels(id) on delete cascade,
  competitor_id uuid not null references competitors(id) on delete cascade,
  side          text not null check (side in ('challenger','opponent')),
  storage_path  text not null,
  sha256        text,                        -- hex; null until the EF hashes it
  phash         bytea,                       -- Phase 2 (perceptual) — reserved
  duration_s    numeric,                     -- Phase 2 — reserved
  bytes         bigint,
  status        text not null default 'pending'
                  check (status in ('pending','hashed','failed','skipped')),
  attempts      int not null default 0,
  last_error    text,
  hashed_at     timestamptz,
  created_at    timestamptz not null default now(),
  unique (duel_id, side)
);
create index if not exists duel_video_hashes_sha_idx     on duel_video_hashes(sha256) where sha256 is not null;
create index if not exists duel_video_hashes_comp_idx    on duel_video_hashes(competitor_id);
create index if not exists duel_video_hashes_pending_idx on duel_video_hashes(created_at) where status in ('pending','failed');

-- ---------- detected collisions (evidence/audit; resolution lives on duel_reports) ----------
create table if not exists duel_video_matches (
  id              uuid primary key default gen_random_uuid(),
  hash_id         uuid not null references duel_video_hashes(id) on delete cascade,  -- the newly-flagged video
  matched_hash_id uuid not null references duel_video_hashes(id) on delete cascade,  -- the prior video it matched
  kind            text not null default 'exact' check (kind in ('exact','perceptual')),
  distance        int  not null default 0,     -- 0 for exact; Hamming distance for perceptual
  created_at      timestamptz not null default now(),
  unique (hash_id, matched_hash_id)
);
create index if not exists duel_video_matches_hash_idx on duel_video_matches(hash_id);

alter table duel_video_hashes  enable row level security;
alter table duel_video_matches enable row level security;
revoke all on duel_video_hashes  from anon, authenticated;
revoke all on duel_video_matches from anon, authenticated;
-- No anon/authenticated policy = deny-all; the EF uses the service role (bypasses RLS)
-- and operators read via the staff-gated RPC below.

-- RETENTION NOTE: purge-expired-videos only removes storage objects and NULLs
-- duels.challenger_video/opponent_video — it never deletes the duel row, so these
-- hash rows survive a video purge (intended: the hash is what enables cross-time
-- dedup and carries no footage).

-- ---------- enqueue trigger: a newly-set duel video → a pending hash job ----------
create or replace function nmao.enqueue_duel_video_hash()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if NEW.challenger_video is not null
     and (TG_OP = 'INSERT' or NEW.challenger_video is distinct from OLD.challenger_video) then
    insert into duel_video_hashes (duel_id, competitor_id, side, storage_path, status)
    values (NEW.id, NEW.challenger_id, 'challenger', NEW.challenger_video, 'pending')
    on conflict (duel_id, side) do update
      set storage_path = excluded.storage_path, status = 'pending',
          sha256 = null, bytes = null, attempts = 0, last_error = null, hashed_at = null;
  end if;
  if NEW.opponent_video is not null
     and (TG_OP = 'INSERT' or NEW.opponent_video is distinct from OLD.opponent_video) then
    insert into duel_video_hashes (duel_id, competitor_id, side, storage_path, status)
    values (NEW.id, NEW.opponent_id, 'opponent', NEW.opponent_video, 'pending')
    on conflict (duel_id, side) do update
      set storage_path = excluded.storage_path, status = 'pending',
          sha256 = null, bytes = null, attempts = 0, last_error = null, hashed_at = null;
  end if;
  return NEW;
end $$;

drop trigger if exists duels_enqueue_video_hash on duels;
create trigger duels_enqueue_video_hash
  after insert or update of challenger_video, opponent_video on duels
  for each row execute function nmao.enqueue_duel_video_hash();

-- Backfill any duels that already have videos (idempotent via the unique upsert).
insert into duel_video_hashes (duel_id, competitor_id, side, storage_path, status)
  select id, challenger_id, 'challenger', challenger_video, 'pending' from duels where challenger_video is not null
  union all
  select id, opponent_id, 'opponent', opponent_video, 'pending' from duels where opponent_video is not null
on conflict (duel_id, side) do nothing;

-- ---------- atomic: record a computed hash, detect an exact match, flag for moderation ----------
create or replace function public.record_duel_video_hash(p_hash_id uuid, p_sha256 text, p_bytes bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_duel uuid; v_comp uuid; v_side text; v_match duel_video_hashes;
begin
  update duel_video_hashes
     set sha256 = p_sha256, bytes = p_bytes, status = 'hashed', hashed_at = now(), last_error = null
   where id = p_hash_id
   returning duel_id, competitor_id, side into v_duel, v_comp, v_side;
  if not found then return jsonb_build_object('ok', false, 'error', 'hash row not found'); end if;

  -- earliest prior video on a DIFFERENT duel with the same bytes
  select * into v_match from duel_video_hashes
   where sha256 = p_sha256 and status = 'hashed' and duel_id <> v_duel
   order by created_at asc limit 1;
  if not found then return jsonb_build_object('ok', true, 'match', false); end if;

  insert into duel_video_matches (hash_id, matched_hash_id, kind, distance)
  values (p_hash_id, v_match.id, 'exact', 0)
  on conflict (hash_id, matched_hash_id) do nothing;

  -- auto-hide pending review (never override a prior 'removed')
  update duels set moderation_status = 'under_review' where id = v_duel and moderation_status = 'ok';

  -- one system report per duel (no duplicate while one is still pending)
  if not exists (select 1 from duel_reports where duel_id = v_duel and reason = 'duplicate_video' and status = 'pending') then
    insert into duel_reports (duel_id, reporter_competitor_id, target, reason, status)
    values (v_duel, null, v_side, 'duplicate_video', 'pending');
  end if;

  return jsonb_build_object('ok', true, 'match', true,
    'same_competitor', (v_match.competitor_id = v_comp),
    'matched_duel', v_match.duel_id);
end $$;
revoke all on function public.record_duel_video_hash(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.record_duel_video_hash(uuid, text, bigint) to service_role;

-- ---------- staff read for Mission Control ----------
create or replace function public.admin_duel_video_matches(p_limit int default 60)
returns table (match_id uuid, created_at timestamptz,
  duel_id uuid, competitor text, side text, moderation_status text, report_status text,
  matched_duel_id uuid, matched_competitor text, same_competitor boolean, kind text, distance int)
language plpgsql stable security definer set search_path = public as $$
begin
  perform _require_staff();
  return query
    select m.id, m.created_at,
      h.duel_id, (c.first_name || ' ' || c.last_name), h.side, d.moderation_status,
      (select r.status from duel_reports r where r.duel_id = h.duel_id and r.reason = 'duplicate_video'
        order by r.created_at desc limit 1),
      mh.duel_id, (mc.first_name || ' ' || mc.last_name), (mh.competitor_id = h.competitor_id), m.kind, m.distance
    from duel_video_matches m
    join duel_video_hashes h  on h.id  = m.hash_id
    join duel_video_hashes mh on mh.id = m.matched_hash_id
    join duels d              on d.id  = h.duel_id
    left join competitors c   on c.id  = h.competitor_id
    left join competitors mc  on mc.id = mh.competitor_id
    order by m.created_at desc
    limit greatest(1, least(200, coalesce(p_limit, 60)));
end $$;
revoke all on function public.admin_duel_video_matches(int) from public, anon;
grant execute on function public.admin_duel_video_matches(int) to authenticated;
