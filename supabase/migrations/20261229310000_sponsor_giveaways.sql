-- =====================================================================
-- Sponsored giveaways / product sampling (offering: giveaway_sampling).
--
-- A sponsor puts up a limited quantity of a product; competitors claim a spot
-- first-come-while-supplies-last. Fulfillment routes to the competitor's DOJO
-- (school) — NEVER a home address, and no sponsor↔minor contact (COPPA).
--
-- Access is exclusively via the SECURITY DEFINER RPCs below (RLS on, no policies).
-- =====================================================================

create table if not exists public.sponsor_giveaways (
  id                  uuid primary key default gen_random_uuid(),
  sponsor_id          uuid not null references public.sponsors(id) on delete cascade,
  title               text not null,
  description         text,
  image_url           text,
  quantity            int  not null default 1,
  claimed             int  not null default 0,
  status              text not null default 'draft' check (status in ('draft','active','closed')),
  fulfillment_channel text not null default 'dojo',
  closes_at           timestamptz,
  created_at          timestamptz not null default now()
);
create index if not exists idx_sponsor_giveaways_sponsor on public.sponsor_giveaways(sponsor_id);

create table if not exists public.giveaway_entries (
  id            uuid primary key default gen_random_uuid(),
  giveaway_id   uuid not null references public.sponsor_giveaways(id) on delete cascade,
  competitor_id uuid not null references public.competitors(id) on delete cascade,
  status        text not null default 'won' check (status in ('won','fulfilled','waitlist')),
  school_id     uuid references public.schools(id),   -- ships to the dojo
  created_at    timestamptz not null default now(),
  unique (giveaway_id, competitor_id)
);
create index if not exists idx_giveaway_entries_competitor on public.giveaway_entries(competitor_id);

alter table public.sponsor_giveaways enable row level security;
alter table public.giveaway_entries  enable row level security;

-- =====================================================================
--  APP: open giveaways + enter + my entries
-- =====================================================================

-- Active giveaways a competitor can enter. p_viewer is a competitor id (nullable);
-- `entered` is true when that competitor already holds an entry.
create or replace function public.open_giveaways(p_viewer uuid default null)
returns table (id uuid, title text, description text, image_url text, remaining int,
               sponsor_name text, sponsor_logo text, entered boolean)
language sql stable security definer set search_path = public as $$
  select g.id, g.title, g.description, g.image_url,
         greatest(0, g.quantity - g.claimed) as remaining,
         sp.company_name, sp.logo_url,
         (p_viewer is not null and exists (
            select 1 from public.giveaway_entries e
            where e.giveaway_id = g.id and e.competitor_id = p_viewer)) as entered
  from public.sponsor_giveaways g
  join public.sponsors sp on sp.id = g.sponsor_id
  where g.status = 'active' and g.quantity > g.claimed
    and (g.closes_at is null or g.closes_at > now())
    and sp.status = 'active' and nmao.sponsor_has(g.sponsor_id, 'giveaway_sampling')
  order by g.created_at desc;
$$;
revoke all on function public.open_giveaways(uuid) from public;
grant execute on function public.open_giveaways(uuid) to anon, authenticated;

-- Claim a spot — first-come, while-supplies-last, race-safe. Routes to the dojo.
create or replace function public.enter_giveaway(p_giveaway uuid, p_competitor uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_school uuid; v_got boolean := false;
begin
  if not (p_competitor in (select nmao.competitor_ids())) then
    raise exception 'Not your competitor';
  end if;
  -- already entered → no-op (idempotent)
  if exists (select 1 from public.giveaway_entries
             where giveaway_id = p_giveaway and competitor_id = p_competitor) then
    return;
  end if;
  select c.school_id into v_school from public.competitors c where c.id = p_competitor;
  -- atomically grab a unit only if the giveaway is active and has stock left
  update public.sponsor_giveaways
     set claimed = claimed + 1
   where id = p_giveaway and status = 'active' and claimed < quantity
     and (closes_at is null or closes_at > now())
  returning true into v_got;
  if not coalesce(v_got, false) then
    raise exception 'This giveaway is fully claimed.';
  end if;
  insert into public.giveaway_entries (giveaway_id, competitor_id, status, school_id)
  values (p_giveaway, p_competitor, 'won', v_school)
  on conflict (giveaway_id, competitor_id) do nothing;
end $$;
grant execute on function public.enter_giveaway(uuid, uuid) to authenticated;

-- A competitor's giveaway entries.
create or replace function public.my_giveaway_entries(p_competitor uuid)
returns table (entry_id uuid, title text, sponsor_name text, status text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select e.id, g.title, sp.company_name, e.status, e.created_at
  from public.giveaway_entries e
  join public.sponsor_giveaways g on g.id = e.giveaway_id
  left join public.sponsors sp on sp.id = g.sponsor_id
  where e.competitor_id = p_competitor
    and e.competitor_id in (select nmao.competitor_ids())
  order by e.created_at desc;
$$;
grant execute on function public.my_giveaway_entries(uuid) to authenticated;

-- =====================================================================
--  STAFF: manage giveaways
-- =====================================================================
create or replace function public.admin_upsert_giveaway(p jsonb)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid; v_sponsor uuid := nullif(p->>'sponsor_id','')::uuid;
begin
  if not nmao.staff_can('sponsors') then raise exception 'Not authorized — staff only'; end if;
  v_id := nullif(p->>'id','')::uuid;
  if v_id is null then
    if v_sponsor is null then raise exception 'sponsor_id required'; end if;
    insert into public.sponsor_giveaways (sponsor_id, title, description, image_url, quantity, status, fulfillment_channel, closes_at)
    values (v_sponsor, p->>'title', p->>'description', p->>'image_url',
            coalesce((p->>'quantity')::int, 1),
            coalesce(nullif(p->>'status',''), 'active'),
            coalesce(nullif(p->>'fulfillment_channel',''), 'dojo'),
            nullif(p->>'closes_at','')::timestamptz)
    returning id into v_id;
  else
    update public.sponsor_giveaways set
      title       = coalesce(p->>'title', title),
      description = coalesce(p->>'description', description),
      image_url   = coalesce(p->>'image_url', image_url),
      quantity    = coalesce((p->>'quantity')::int, quantity),
      status      = coalesce(nullif(p->>'status',''), status),
      fulfillment_channel = coalesce(nullif(p->>'fulfillment_channel',''), fulfillment_channel),
      closes_at   = case when p ? 'closes_at' then nullif(p->>'closes_at','')::timestamptz else closes_at end
    where id = v_id;
  end if;
  return v_id;
end $$;
grant execute on function public.admin_upsert_giveaway(jsonb) to authenticated;

create or replace function public.admin_list_giveaways(p_sponsor uuid)
returns table (id uuid, title text, description text, image_url text, quantity int, claimed int,
               status text, closes_at timestamptz, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not nmao.staff_can('sponsors') then raise exception 'Not authorized — staff only'; end if;
  return query
    select g.id, g.title, g.description, g.image_url, g.quantity, g.claimed,
           g.status, g.closes_at, g.created_at
    from public.sponsor_giveaways g
    where g.sponsor_id = p_sponsor
    order by g.created_at desc;
end $$;
grant execute on function public.admin_list_giveaways(uuid) to authenticated;

-- Optional: mark an entry fulfilled (shipped to the dojo).
create or replace function public.admin_fulfil_giveaway_entry(p_entry uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not nmao.staff_can('sponsors') then raise exception 'Not authorized — staff only'; end if;
  update public.giveaway_entries set status = 'fulfilled' where id = p_entry;
end $$;
grant execute on function public.admin_fulfil_giveaway_entry(uuid) to authenticated;

-- This offering now has a real in-app surface.
update public.sponsor_offerings set live = true where code = 'giveaway_sampling';
