-- =====================================================================
--  Phase C — LOCAL sponsor geo targeting (sponsor flow).
--
--  Lets the in-app Store flag/sort sponsors as "near your team". Geo keys on
--  the viewer's TEAM/school location (schools.lat/lng/state) — NOT the duelist.
--  Decision (Brad, 2026-12-29): BOTH a lat/lng RADIUS and the existing
--  state/region array targeting. This adds a per-sponsor SERVICE AREA and a
--  store read RPC; it does not change store_products() or any existing flow.
-- =====================================================================

-- ---- per-sponsor service area ---------------------------------------------
alter table public.sponsors add column if not exists service_lat          numeric(9,6);
alter table public.sponsors add column if not exists service_lng          numeric(9,6);
alter table public.sponsors add column if not exists service_radius_miles numeric(7,1);           -- null = no radius targeting
alter table public.sponsors add column if not exists service_states       text[] not null default '{}';  -- extra state-level reach (upper-cased, e.g. {NY,NJ})

comment on column public.sponsors.service_radius_miles is
  'With service_lat/lng, the sponsor is "local" to any team within this many miles (haversine). null = no radius targeting.';
comment on column public.sponsors.service_states is
  'Upper-cased state codes this sponsor also counts as "local" (state-level reach), combined with the radius.';

-- ---- radius primitive ------------------------------------------------------
-- Is this sponsor local to a point (a team school's lat/lng)? Radius only;
-- state-level reach is layered in store_products_near (which has the school).
create or replace function nmao.sponsor_is_local(p_sponsor uuid, p_lat numeric, p_lng numeric)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_lat is null or p_lng is null then false
    else exists (
      select 1 from public.sponsors s
      where s.id = p_sponsor
        and s.service_lat is not null and s.service_lng is not null
        and s.service_radius_miles is not null
        and nmao.miles_between(s.service_lat, s.service_lng, p_lat, p_lng) <= s.service_radius_miles
    )
  end;
$$;
revoke all on function nmao.sponsor_is_local(uuid, numeric, numeric) from public;

-- ---- store read, localized to a team --------------------------------------
-- Same columns as public.store_products() PLUS near_team: within the sponsor's
-- service radius OR the team's state is in the sponsor's service_states.
-- Sorted local-first. Anon-safe (mirrors store_products()'s grant).
create or replace function public.store_products_near(p_school_id uuid)
returns table (id uuid, sponsor_id uuid, sponsor_name text, sponsor_logo text, name text,
               description text, image_url text, price_display text, product_url text,
               sort_order int, near_team boolean)
language sql stable security definer set search_path = public as $$
  with school as (
    select s.lat, s.lng,
           upper(coalesce(nullif(trim(s.address->>'state'), ''), nullif(s.state, ''))) as st
    from public.schools s
    where s.id = p_school_id
  )
  select p.id, p.sponsor_id, sp.company_name, sp.logo_url, p.name, p.description,
         p.image_url, p.price_display, p.product_url, p.sort_order,
         coalesce(
           nmao.sponsor_is_local(sp.id, (select lat from school), (select lng from school))
           or ( (select st from school) is not null
                and array_length(sp.service_states, 1) is not null
                and (select st from school) = any (sp.service_states) ),
           false) as near_team
  from public.sponsor_products p
  join public.sponsors sp on sp.id = p.sponsor_id
  where p.active and p.approved_at is not null and sp.status = 'active'
  order by near_team desc, sp.company_name, p.sort_order, p.name;
$$;

revoke all on function public.store_products_near(uuid) from public;
grant execute on function public.store_products_near(uuid) to anon, authenticated;
