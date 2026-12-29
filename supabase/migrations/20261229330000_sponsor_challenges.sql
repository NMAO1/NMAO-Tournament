-- =====================================================================
-- sponsored_challenge — a sponsor-branded goal competitors chase ("win 3 duels
-- this season"). Progress is computed from the real dueling/voting stats; on
-- completion the challenge grants a badge (via the existing nmao.award_badge
-- engine) and/or a sponsored prize (prize_awards → dojo fulfillment), idempotently.
-- Gated on the sponsor being active + nmao.sponsor_has(sponsor,'sponsored_challenge').
-- COPPA: any prize reward routes to the competitor's dojo, never a home address.
-- =====================================================================

create table if not exists public.sponsor_challenges (
  id              uuid primary key default gen_random_uuid(),
  sponsor_id      uuid not null references public.sponsors(id) on delete cascade,
  title           text not null,
  description     text,
  image_url       text,
  metric          text not null check (metric in ('duel_wins','duels_fought','votes_cast','win_streak')),
  target          int  not null check (target > 0),
  time_window     text not null default 'all_time' check (time_window in ('all_time','season','month')),
  badge_code      text references public.badges(code),               -- optional reward badge
  reward_prize_id uuid references public.prizes(id) on delete set null, -- optional reward prize
  status          text not null default 'draft' check (status in ('draft','active','closed')),
  starts_at       timestamptz,
  ends_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists idx_sponsor_challenges_sponsor on public.sponsor_challenges(sponsor_id);

create table if not exists public.sponsor_challenge_completions (
  id            uuid primary key default gen_random_uuid(),
  challenge_id  uuid not null references public.sponsor_challenges(id) on delete cascade,
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  completed_at  timestamptz not null default now(),
  unique (challenge_id, competitor_id)
);
alter table public.sponsor_challenges            enable row level security;
alter table public.sponsor_challenge_completions enable row level security;

-- ---- metric computation over a window --------------------------------
-- all_time pulls the cumulative counters (duel_ratings/voter_stats); season/month
-- count the real event rows since the window start.
create or replace function nmao.challenge_metric(p_comp uuid, p_metric text, p_window text)
returns int language plpgsql stable security definer set search_path = public as $$
declare v_alltime boolean := p_window not in ('season','month'); v_start timestamptz; v int := 0;
begin
  if not v_alltime then
    v_start := case p_window
      when 'month' then date_trunc('month', now())
      else coalesce((select starts_at from seasons where status = 'active' order by starts_at desc nulls last limit 1),
                    date_trunc('year', now())) end;
  end if;

  if p_metric = 'duel_wins' then
    if v_alltime then select coalesce(wins,0) into v from duel_ratings where competitor_id = p_comp;
    else select count(*) into v from duels d where d.winner_id = p_comp and d.resolved_at >= v_start; end if;
  elsif p_metric = 'duels_fought' then
    if v_alltime then select coalesce(duels_fought,0) into v from duel_ratings where competitor_id = p_comp;
    else select count(*) into v from duels d where (d.challenger_id = p_comp or d.opponent_id = p_comp) and d.created_at >= v_start; end if;
  elsif p_metric = 'votes_cast' then
    if v_alltime then select coalesce(votes_cast,0) into v from voter_stats where competitor_id = p_comp;
    else select count(*) into v from duel_votes dv where dv.voter_competitor_id = p_comp and dv.created_at >= v_start; end if;
  elsif p_metric = 'win_streak' then
    select coalesce(best_streak,0) into v from duel_ratings where competitor_id = p_comp;  -- always cumulative best
  else
    v := 0;
  end if;
  return coalesce(v,0);
end $$;

-- ---- app read + self-evaluation --------------------------------------
-- Returns the active challenges with this competitor's progress; when progress
-- reaches target it records completion and grants the reward (idempotent).
create or replace function public.my_sponsor_challenges(p_competitor uuid)
returns table (id uuid, title text, description text, image_url text, sponsor_name text,
               metric text, target int, progress int, completed boolean,
               reward_badge text, reward_prize text)
language plpgsql volatile security definer set search_path = public as $$
declare r record; v_prog int; v_done boolean;
begin
  if not (p_competitor in (select nmao.competitor_ids())) then
    raise exception 'not your competitor' using errcode = '42501';
  end if;
  for r in
    select ch.*, sp.company_name, b.name as badge_name, pr.title as prize_title
    from sponsor_challenges ch
    join sponsors sp on sp.id = ch.sponsor_id and sp.status = 'active'
    left join badges b  on b.code = ch.badge_code
    left join prizes pr on pr.id = ch.reward_prize_id
    where ch.status = 'active'
      and nmao.sponsor_has(ch.sponsor_id, 'sponsored_challenge')
      and (ch.starts_at is null or ch.starts_at <= now())
      and (ch.ends_at   is null or ch.ends_at   >= now())
    order by ch.created_at desc
  loop
    v_prog := nmao.challenge_metric(p_competitor, r.metric, r.time_window);
    v_done := exists (select 1 from sponsor_challenge_completions cc
                      where cc.challenge_id = r.id and cc.competitor_id = p_competitor);
    if not v_done and v_prog >= r.target then
      insert into sponsor_challenge_completions (challenge_id, competitor_id)
        values (r.id, p_competitor) on conflict (challenge_id, competitor_id) do nothing;
      v_done := true;
      if r.badge_code is not null then
        perform nmao.award_badge(p_competitor, r.badge_code, null, jsonb_build_object('sponsor_challenge', r.id));
      end if;
      if r.reward_prize_id is not null then
        insert into prize_awards (prize_id, competitor_id, school_id)
          select r.reward_prize_id, p_competitor, c.school_id from competitors c where c.id = p_competitor
          on conflict (prize_id, competitor_id) do nothing;
      end if;
    end if;
    id := r.id; title := r.title; description := r.description; image_url := r.image_url;
    sponsor_name := r.company_name; metric := r.metric; target := r.target;
    progress := least(v_prog, r.target); completed := v_done;
    reward_badge := r.badge_name; reward_prize := r.prize_title;
    return next;
  end loop;
end $$;
revoke all on function public.my_sponsor_challenges(uuid) from public;
grant execute on function public.my_sponsor_challenges(uuid) to authenticated;

-- ---- staff management -------------------------------------------------
create or replace function public.admin_upsert_sponsor_challenge(p jsonb)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid := nullif(p->>'id','')::uuid; v_sponsor uuid := nullif(p->>'sponsor_id','')::uuid;
begin
  if not nmao.staff_can('sponsors') then raise exception 'Not authorized — staff only'; end if;
  if v_sponsor is null then raise exception 'sponsor_id required'; end if;
  insert into sponsor_challenges (id, sponsor_id, title, description, image_url, metric, target, time_window,
                                  badge_code, reward_prize_id, status, starts_at, ends_at)
  values (coalesce(v_id, gen_random_uuid()), v_sponsor, p->>'title', nullif(p->>'description',''), nullif(p->>'image_url',''),
          coalesce(nullif(p->>'metric',''),'duel_wins'), greatest(1, coalesce((p->>'target')::int,1)),
          coalesce(nullif(p->>'time_window',''),'all_time'), nullif(p->>'badge_code',''), nullif(p->>'reward_prize_id','')::uuid,
          coalesce(nullif(p->>'status',''),'draft'), nullif(p->>'starts_at','')::timestamptz, nullif(p->>'ends_at','')::timestamptz)
  on conflict (id) do update set
    title = excluded.title, description = excluded.description, image_url = excluded.image_url,
    metric = excluded.metric, target = excluded.target, time_window = excluded.time_window,
    badge_code = excluded.badge_code, reward_prize_id = excluded.reward_prize_id,
    status = excluded.status, starts_at = excluded.starts_at, ends_at = excluded.ends_at
  returning id into v_id;
  insert into sponsor_entitlements (sponsor_id, offering_code, source, active)
    values (v_sponsor, 'sponsored_challenge', 'auto', true)
    on conflict (sponsor_id, offering_code) do update set active = true;
  return v_id;
end $$;
grant execute on function public.admin_upsert_sponsor_challenge(jsonb) to authenticated;

create or replace function public.admin_list_sponsor_challenges(p_sponsor uuid)
returns table (id uuid, title text, metric text, target int, time_window text, status text, badge_code text, completions bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not nmao.staff_can('sponsors') then raise exception 'Not authorized — staff only'; end if;
  return query
    select ch.id, ch.title, ch.metric, ch.target, ch.time_window, ch.status, ch.badge_code,
           (select count(*) from sponsor_challenge_completions cc where cc.challenge_id = ch.id)
    from sponsor_challenges ch where ch.sponsor_id = p_sponsor order by ch.created_at desc;
end $$;
grant execute on function public.admin_list_sponsor_challenges(uuid) to authenticated;

update public.sponsor_offerings set live = true where code = 'sponsored_challenge';
