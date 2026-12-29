-- =====================================================================
-- Split sponsorships into two PROGRAMS: 'tournament' and 'dueliverse'.
-- A sponsor record belongs to one program (same company sponsoring both =
-- two records, separate pricing/contracts). The offerings catalog is tagged
-- by product so each operator console shows only its own offerings.
--   • sponsors.product            — which program this sponsor belongs to
--   • sponsor_offerings.product   — tournament | dueliverse | both
--   • admin_list_sponsors(p_product)         — filter the operator list
--   • admin_sponsor_entitlements(.., p_product) — filter the offering catalog
--   • admin_upsert_sponsor now accepts "product"
-- Tournament project only. Consumer (app) RPCs are unchanged — they are
-- already scoped by which product-specific entitlements exist.
-- =====================================================================

alter table public.sponsors add column if not exists product text not null default 'tournament'
  check (product in ('tournament','dueliverse'));

alter table public.sponsor_offerings add column if not exists product text not null default 'dueliverse'
  check (product in ('tournament','dueliverse','both'));

-- Tag the catalog. Offerings that render in BOTH the Compete (tournament) app
-- and the Dueliverse app are 'both'; everything else is Dueliverse-only.
update public.sponsor_offerings set product = 'both'
  where code in ('ad_space','product_listing','reveal_sponsor','title_sponsor');
update public.sponsor_offerings set product = 'dueliverse'
  where code in ('store_featured','logo_banner','custom_frame','sponsored_prize',
                 'sponsored_challenge','discount_code','giveaway_sampling',
                 'sponsor_spotlight','newsletter_placement');

-- Backfill: any sponsor already holding a Dueliverse-only offering is a
-- Dueliverse sponsor; the demo "Summit Pro Gear" is Dueliverse.
update public.sponsors s set product = 'dueliverse'
where s.id = '00000000-0000-4000-8000-000000000de0'
   or exists (select 1 from public.sponsor_entitlements e
              where e.sponsor_id = s.id
                and e.offering_code in ('custom_frame','store_featured','logo_banner',
                  'sponsor_spotlight','discount_code','sponsored_challenge',
                  'giveaway_sampling','sponsored_prize','newsletter_placement'));

-- ---- admin_upsert_sponsor: carry product on create/update -------------
create or replace function public.admin_upsert_sponsor(p jsonb)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid;
begin
  if not nmao.is_staff() then raise exception 'Not authorized — staff only'; end if;
  v_id := nullif(p->>'id','')::uuid;
  if v_id is null then
    insert into public.sponsors (company_name, tagline, contact_name, contact_email, contact_phone, website, logo_url, tier_id, status, notes, product)
    values (p->>'company_name', p->>'tagline', p->>'contact_name', p->>'contact_email', p->>'contact_phone',
            p->>'website', p->>'logo_url', nullif(p->>'tier_id','')::uuid, coalesce(nullif(p->>'status',''),'pending'), p->>'notes',
            coalesce(nullif(p->>'product',''),'tournament'))
    returning id into v_id;
  else
    update public.sponsors set
      company_name = coalesce(p->>'company_name', company_name),
      tagline      = coalesce(p->>'tagline', tagline),
      contact_name = coalesce(p->>'contact_name', contact_name),
      contact_email= coalesce(p->>'contact_email', contact_email),
      contact_phone= coalesce(p->>'contact_phone', contact_phone),
      website      = coalesce(p->>'website', website),
      logo_url     = coalesce(p->>'logo_url', logo_url),
      tier_id      = coalesce(nullif(p->>'tier_id','')::uuid, tier_id),
      notes        = coalesce(p->>'notes', notes),
      product      = coalesce(nullif(p->>'product',''), product),
      updated_at   = now()
    where id = v_id;
  end if;
  return v_id;
end $$;

-- ---- admin_list_sponsors(p_product): operator list, program-scoped -----
drop function if exists public.admin_list_sponsors();
create or replace function public.admin_list_sponsors(p_product text default null)
returns table (id uuid, company_name text, status text, tier_id uuid, tier_name text, logo_url text,
               tagline text, contact_email text, ad_count int, product_count int,
               impressions bigint, clicks bigint, created_at timestamptz,
               website text, service_lat numeric, service_lng numeric,
               service_radius_miles numeric, service_states text[], product text)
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
      s.website, s.service_lat, s.service_lng, s.service_radius_miles, s.service_states, s.product
    from public.sponsors s
    left join public.sponsor_tiers t on t.id = s.tier_id
    where (p_product is null or s.product = p_product)
    order by s.created_at desc;
end $$;
grant execute on function public.admin_list_sponsors(text) to authenticated;

-- ---- admin_sponsor_entitlements(.., p_product): catalog, program-scoped
drop function if exists public.admin_sponsor_entitlements(uuid);
create or replace function public.admin_sponsor_entitlements(p_sponsor uuid, p_product text default null)
returns table (code text, name text, category text, live boolean, has boolean, source text, sort_order int, product text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not nmao.is_staff() then raise exception 'Not authorized — staff only'; end if;
  return query
    select o.code, o.name, o.category, o.live, coalesce(e.active, false), e.source, o.sort_order, o.product
    from public.sponsor_offerings o
    left join public.sponsor_entitlements e on e.offering_code = o.code and e.sponsor_id = p_sponsor
    where o.active
      and (p_product is null or o.product = p_product or o.product = 'both')
    order by o.sort_order;
end $$;
grant execute on function public.admin_sponsor_entitlements(uuid, text) to authenticated;
