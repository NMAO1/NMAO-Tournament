-- =====================================================================
-- Sponsor service-area admin (Phase C follow-up)
-- Staff can set a sponsor's "near your team" service area (lat/lng + radius and/
-- or a list of local states) from Mission Control. Powers store_products_near()
-- / sponsor_is_local() (migration 20261229120000). Also surfaces the service
-- fields (and website, which the MC detail already reads) in admin_list_sponsors
-- so the editor prefills.
-- =====================================================================

-- Writer: staff with the 'sponsors' capability only. Normalizes states to
-- upper-case 2-letter codes; blanks clear that dimension.
create or replace function public.admin_set_sponsor_service_area(
  p_sponsor uuid,
  p_lat numeric default null,
  p_lng numeric default null,
  p_radius_miles numeric default null,
  p_states text[] default null
)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_states text[];
begin
  if not nmao.staff_can('sponsors') then
    raise exception 'Not authorized — staff only';
  end if;

  -- normalize: trim + upper, drop blanks; null/empty -> empty array (no state match)
  v_states := coalesce((
    select array_agg(distinct upper(trim(s)))
    from unnest(coalesce(p_states, '{}'::text[])) as s
    where trim(s) <> ''
  ), '{}'::text[]);

  update public.sponsors set
    service_lat          = p_lat,
    service_lng          = p_lng,
    service_radius_miles = p_radius_miles,
    service_states       = v_states,
    updated_at           = now()
  where id = p_sponsor;

  if not found then
    raise exception 'Sponsor not found: %', p_sponsor;
  end if;
end $$;

grant execute on function public.admin_set_sponsor_service_area(uuid, numeric, numeric, numeric, text[]) to authenticated;

-- Re-create admin_list_sponsors to also return website + the service-area fields
-- (appended at the end, so existing callers are unaffected). Gate unchanged
-- (nmao.is_staff(), matching migration 20260819100000). Must DROP first:
-- CREATE OR REPLACE can't change a function's OUT/return-table columns (42P13).
drop function if exists public.admin_list_sponsors();
create or replace function public.admin_list_sponsors()
returns table (id uuid, company_name text, status text, tier_id uuid, tier_name text, logo_url text,
               tagline text, contact_email text, ad_count int, product_count int,
               impressions bigint, clicks bigint, created_at timestamptz,
               website text, service_lat numeric, service_lng numeric,
               service_radius_miles numeric, service_states text[])
language plpgsql stable security definer set search_path = public as $$
begin
  if not nmao.is_staff() then raise exception 'Not authorized — staff only'; end if;
  return query
    select s.id, s.company_name, s.status, s.tier_id, t.name, s.logo_url, s.tagline, s.contact_email,
      (select count(*) from public.duel_sponsors d where d.sponsor_id = s.id)::int,
      (select count(*) from public.sponsor_products p where p.sponsor_id = s.id)::int,
      coalesce((select sum(d.impressions) from public.duel_sponsors d where d.sponsor_id = s.id), 0)::bigint,
      (coalesce((select sum(d.clicks) from public.duel_sponsors d where d.sponsor_id = s.id), 0)
        + coalesce((select sum(p.clicks) from public.sponsor_products p where p.sponsor_id = s.id), 0))::bigint,
      s.created_at,
      s.website, s.service_lat, s.service_lng, s.service_radius_miles, s.service_states
    from public.sponsors s
    left join public.sponsor_tiers t on t.id = s.tier_id
    order by s.created_at desc;
end $$;

grant execute on function public.admin_list_sponsors() to authenticated;
