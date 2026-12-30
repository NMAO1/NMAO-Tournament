-- =====================================================================
-- COPPA: gate the PUBLIC-feed entry on minor display consent.
-- Implements the §A TODO from 20261208120000: submit_duel_video is the ONLY
-- path that moves a duel to status='voting' (the public vote feed). Today it
-- does so unconditionally once both videos are in — so a real minor's clip can
-- enter public voting with NO duel_public_display consent on file.
--
-- Fix: when both videos are in, if either participant is a REAL (non-test)
-- minor who lacks an active duel_public_display consent, DO NOT publish. Hold
-- the duel at a new inert status 'withheld_consent' (never in any vote queue,
-- never resolved, videos never signed by get-playback-url) until consent is on
-- file and a publish path promotes it. Adults and consented minors publish as
-- before. Shared by Compete + Dueliverse — COPPA applies to both.
-- =====================================================================

create or replace function public.submit_duel_video(p_duel_id uuid, p_competitor_id uuid, p_video_url text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  d duels;
  v_both boolean;
  v_minor_blocked boolean;
begin
  if coalesce(p_video_url, '') = '' then raise exception 'video required' using errcode = '22023'; end if;
  select * into d from duels where id = p_duel_id for update;
  if not found then raise exception 'duel not found' using errcode = '23503'; end if;
  if p_competitor_id not in (select nmao.competitor_ids()) then
    raise exception 'not authorized as this competitor' using errcode = '42501';
  end if;
  if p_competitor_id not in (d.challenger_id, d.opponent_id) then
    raise exception 'not a participant in this duel' using errcode = '42501';
  end if;
  if d.status <> 'accepted' then
    raise exception 'not in the upload phase (status=%)', d.status using errcode = 'P0001';
  end if;
  if now() > d.upload_deadline then
    raise exception 'upload window closed' using errcode = 'P0001';
  end if;

  if p_competitor_id = d.challenger_id then
    update duels set challenger_video = p_video_url where id = p_duel_id;
  else
    update duels set opponent_video = p_video_url where id = p_duel_id;
  end if;

  select (challenger_video is not null and opponent_video is not null) into v_both
  from duels where id = p_duel_id;

  if not v_both then
    return 'accepted';
  end if;

  -- COPPA gate: any REAL minor participant without active duel_public_display
  -- consent blocks publication to the public vote feed.
  select bool_or(
           not coalesce(c.is_test, false)
           and c.dob is not null
           and extract(year from age(c.dob)) < 18
           and not exists (
             select 1 from consents cn
             where cn.competitor_id = c.id
               and cn.type = 'duel_public_display'
               and cn.revoked_at is null)
         )
    into v_minor_blocked
  from competitors c
  where c.id in (d.challenger_id, d.opponent_id);

  if coalesce(v_minor_blocked, false) then
    update duels set status = 'withheld_consent' where id = p_duel_id;
    return 'withheld_consent';
  end if;

  update duels
    set status = 'voting', opens_vote_at = now(), closes_vote_at = now() + interval '48 hours'
    where id = p_duel_id;
  return 'voting';
end;
$$;
revoke all on function public.submit_duel_video(uuid, uuid, text) from public, anon;
grant execute on function public.submit_duel_video(uuid, uuid, text) to authenticated;
