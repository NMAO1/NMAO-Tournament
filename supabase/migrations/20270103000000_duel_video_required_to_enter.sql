-- =====================================================================
-- Video-required-to-enter dueling (Dueliverse decision 2026-12-30, #10).
--
-- Old model (match-first): request_duel(competitor,event) matches/queues → duel
-- 'pending' → respond_to_duel → both upload via submit_duel_video → 'voting'.
-- This allows a no-show: matched, then one side never uploads.
--
-- New model (video-first) for Dueliverse: a competitor uploads their clip FIRST,
-- then enters the queue WITH it. You cannot be matched without a video, so there
-- is no post-match upload and no no-show. When two video-bearing duelists match,
-- the duel is created straight into 'voting' (both clips attached) — or held at
-- 'withheld_consent' if either is a real minor lacking duel_public_display
-- consent (same COPPA gate as submit_duel_video; the release cron unsticks it).
--
-- request_duel is SHARED with the Compete app (app/), which still uses the
-- match-first 2-arg flow. To avoid breaking it we:
--   1) add duel_queue.video_url (nullable) — Compete entries stay NULL;
--   2) ADD a 3-arg overload request_duel(uuid,text,text) for the video-first flow
--      that matches ONLY waiters WITH a video;
--   3) add one guard to the 2-arg so it matches ONLY waiters WITHOUT a video,
--      so the two flows never cross-match. (No-op for Compete: its entries are all
--      NULL video_url, so "video_url is null" always holds.)
-- The 2-arg guard is applied surgically via pg_get_functiondef (fail-closed),
-- same technique as 20261228170000 — we never re-paste the large body.
--
-- Additive + Tournament-only ([[nmao-product-separation]]). Supabase wraps each
-- migration in its own transaction.
-- =====================================================================

alter table duel_queue add column if not exists video_url text;

-- 1) Guard the existing 2-arg (Compete) matcher: only match no-video waiters.
do $mig$
declare src text; nsrc text;
begin
  src := pg_get_functiondef('public.request_duel(uuid,text)'::regprocedure);
  if position('and q.video_url is null' in src) = 0 then
    nsrc := replace(
      src,
      $a$and q.expires_at > now()$a$,
      $a$and q.expires_at > now()
    and q.video_url is null$a$
    );
    if nsrc = src then
      raise exception 'request_duel(2-arg): queue-matcher anchor not found — aborting (drift?)';
    end if;
    execute nsrc;
  end if;
end
$mig$;

-- 2) The video-first 3-arg overload.
create or replace function public.request_duel(p_competitor_id uuid, p_event text, p_video_url text)
returns uuid
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_id uuid; v_cap int := nmao.duel_weekly_cap(); ch competitors; v_opp uuid; v_opp_video text;
  v_week int; v_rating int; v_rank_idx int; v_age_bracket text; v_age_idx int; v_minor_blocked boolean;
begin
  if coalesce(p_video_url, '') = '' then raise exception 'A video is required to enter a duel.' using errcode = '22023'; end if;
  if p_competitor_id not in (select nmao.competitor_ids()) then raise exception 'not authorized to duel as this competitor' using errcode = '42501'; end if;
  if not exists (select 1 from event_types where code = p_event) then raise exception 'unknown event: %', p_event using errcode = '22023'; end if;

  select * into ch from competitors where id = p_competitor_id;
  if coalesce(ch.status, 'active') <> 'active' then raise exception 'This account is suspended and cannot duel.' using errcode = '42501'; end if;
  if not coalesce(ch.dueling_enabled, false) then raise exception 'dueling is not enabled for you yet (ask your school)' using errcode = 'P0001'; end if;
  -- COPPA: a real minor must have guardian consent on file before dueling.
  if not coalesce(ch.is_test, false)
     and extract(year from age(ch.dob)) < 18
     and not exists (select 1 from consents cn where cn.competitor_id = ch.id) then
    raise exception 'Guardian consent is required before this competitor can duel.' using errcode = 'P0001';
  end if;

  select count(*) into v_week from duels
    where challenger_id = p_competitor_id and created_at > now() - interval '7 days' and status not in ('declined','cancelled');
  if v_week >= v_cap then raise exception 'weekly duel limit reached (% per week)', v_cap using errcode = 'P0001'; end if;

  select coalesce(dr.rating, 1200) into v_rating from duel_ratings dr where dr.competitor_id = p_competitor_id;
  v_rating := coalesce(v_rating, 1200);
  v_rank_idx := nmao.rank_tier_idx(ch.declared_rank);
  v_age_bracket := nmao.age_bracket_of(ch.dob);
  v_age_idx := nmao.age_bracket_idx(v_age_bracket);

  delete from duel_queue where expires_at <= now();

  -- Match a WAITING opponent who ALSO brought a video (video-first only).
  select q.competitor_id, q.video_url into v_opp, v_opp_video
  from duel_queue q
  join competitors op on op.id = q.competitor_id
  left join duel_ratings dr on dr.competitor_id = q.competitor_id
  where q.event = p_event
    and q.video_url is not null
    and q.competitor_id <> p_competitor_id
    and q.expires_at > now()
    and coalesce(op.is_test, false) = coalesce(ch.is_test, false)
    and coalesce(op.status, 'active') = 'active'
    and coalesce(op.dueling_enabled, false)
    and nmao.duel_geo_allowed(ch.school_id, op.school_id)
    and (coalesce(op.is_test, false)
         or extract(year from age(op.dob)) >= 18
         or exists (select 1 from consents cn where cn.competitor_id = op.id))
    and abs(v_rank_idx - nmao.rank_tier_idx(op.declared_rank)) <= 1
    and abs(v_age_idx - nmao.age_bracket_idx(nmao.age_bracket_of(op.dob))) <= 1
    and not exists (select 1 from duels d where d.status in ('pending','accepted','live','voting','withheld_consent')
        and ((d.challenger_id = p_competitor_id and d.opponent_id = op.id)
          or (d.challenger_id = op.id and d.opponent_id = p_competitor_id)))
    and not exists (select 1 from blocked_competitors b
        where (b.blocker_competitor_id = p_competitor_id and b.blocked_competitor_id = op.id)
           or (b.blocker_competitor_id = op.id and b.blocked_competitor_id = p_competitor_id))
  order by
    (abs(v_rank_idx - nmao.rank_tier_idx(op.declared_rank)) + abs(v_age_idx - nmao.age_bracket_idx(nmao.age_bracket_of(op.dob)))) asc,
    abs(coalesce(dr.rating, 1200) - v_rating) asc,
    q.created_at asc
  limit 1
  for update of q skip locked;

  if v_opp is not null then
    -- Both clips are in hand → create the duel ready to vote. COPPA gate: if
    -- either participant is a real minor without active duel_public_display
    -- consent, hold at withheld_consent (the release cron promotes it later).
    select bool_or(
             not coalesce(c.is_test, false)
             and c.dob is not null
             and extract(year from age(c.dob)) < 18
             and not exists (
               select 1 from consents cn
               where cn.competitor_id = c.id and cn.type = 'duel_public_display' and cn.revoked_at is null)
           )
      into v_minor_blocked
    from competitors c
    where c.id in (p_competitor_id, v_opp);

    if coalesce(v_minor_blocked, false) then
      insert into duels (challenger_id, opponent_id, type, status, challenger_video, opponent_video)
      values (p_competitor_id, v_opp, p_event, 'withheld_consent', p_video_url, v_opp_video)
      returning id into v_id;
    else
      insert into duels (challenger_id, opponent_id, type, status, challenger_video, opponent_video, opens_vote_at, closes_vote_at)
      values (p_competitor_id, v_opp, p_event, 'voting', p_video_url, v_opp_video,
              now(), now() + (nmao.duel_cfg_int('duel_vote_window_hours', 72) * interval '1 hour'))
      returning id into v_id;
    end if;

    delete from duel_queue where competitor_id in (v_opp, p_competitor_id) and event = p_event;
    return v_id;
  end if;

  -- Nobody waiting → enqueue the requester WITH their video and wait.
  insert into duel_queue (competitor_id, event, declared_rank, age_bracket, rating, is_test, school_id, video_url, created_at, expires_at)
  values (p_competitor_id, p_event, ch.declared_rank, v_age_bracket, v_rating, coalesce(ch.is_test, false), ch.school_id, p_video_url, now(), now() + interval '7 days')
  on conflict (competitor_id, event) do update set created_at = now(), expires_at = now() + interval '7 days', rating = excluded.rating, video_url = excluded.video_url;
  return null;
end $function$;

grant execute on function public.request_duel(uuid, text, text) to authenticated;
