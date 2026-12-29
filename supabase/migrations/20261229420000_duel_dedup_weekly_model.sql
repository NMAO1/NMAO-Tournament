-- =====================================================================
-- Duel video dedup — weekly-video model correction.
-- Product rule (confirmed 2026-12-29): a competitor uploads ONE dueling video
-- per WEEK (not per duel), saying that week's on-screen password, and it is
-- reused across all of that week's duels. So the SAME video on multiple duels in
-- the SAME week by the SAME competitor is LEGITIMATE and must NOT be flagged.
--
-- A hash match is a violation only when it is:
--   • a DIFFERENT competitor (cross-competitor theft/sharing), or
--   • the SAME competitor in a DIFFERENT week (stale reuse — last week's clip;
--     the weekly spoken password independently catches this too).
-- Week is bucketed on the hash row's created_at (≈ submit time) until a formal
-- dueling-week schedule exists; swap date_trunc for that schedule when it lands.
-- =====================================================================

create or replace function public.record_duel_video_hash(p_hash_id uuid, p_sha256 text, p_bytes bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_duel uuid; v_comp uuid; v_side text; v_created timestamptz; v_match duel_video_hashes;
begin
  update duel_video_hashes
     set sha256 = p_sha256, bytes = p_bytes, status = 'hashed', hashed_at = now(), last_error = null
   where id = p_hash_id
   returning duel_id, competitor_id, side, created_at into v_duel, v_comp, v_side, v_created;
  if not found then return jsonb_build_object('ok', false, 'error', 'hash row not found'); end if;

  -- earliest prior video with the same bytes on a DIFFERENT duel that is a real
  -- violation: different competitor, OR same competitor but a different week.
  select * into v_match from duel_video_hashes
   where sha256 = p_sha256 and status = 'hashed' and duel_id <> v_duel
     and ( competitor_id <> v_comp
           or date_trunc('week', created_at) <> date_trunc('week', v_created) )
   order by created_at asc limit 1;
  if not found then return jsonb_build_object('ok', true, 'match', false); end if;

  insert into duel_video_matches (hash_id, matched_hash_id, kind, distance)
  values (p_hash_id, v_match.id, 'exact', 0)
  on conflict (hash_id, matched_hash_id) do nothing;

  update duels set moderation_status = 'under_review' where id = v_duel and moderation_status = 'ok';

  if not exists (select 1 from duel_reports where duel_id = v_duel and reason = 'duplicate_video' and status = 'pending') then
    insert into duel_reports (duel_id, reporter_competitor_id, target, reason, status)
    values (v_duel, null, v_side, 'duplicate_video', 'pending');
  end if;

  return jsonb_build_object('ok', true, 'match', true,
    'same_competitor', (v_match.competitor_id = v_comp),
    'cross_week', (date_trunc('week', v_match.created_at) <> date_trunc('week', v_created)),
    'matched_duel', v_match.duel_id);
end $$;
revoke all on function public.record_duel_video_hash(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.record_duel_video_hash(uuid, text, bigint) to service_role;
