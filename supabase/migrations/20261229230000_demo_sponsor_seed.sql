-- =====================================================================
-- DEMO sponsor seed — fills the Dueliverse Merch "SHOP SPONSORS" row with a
-- full storefront (tagline, products, service area) so the directory and the
-- "NEAR YOUR TEAM" badge are demoable end-to-end.
-- Clearly fake. Safe to remove (cascades to its products + entitlements):
--   delete from public.sponsors where id = '00000000-0000-4000-8000-000000000de0';
-- Idempotent: fixed id + guards; never duplicates or overwrites real data.
-- =====================================================================
do $$
declare
  v_sponsor uuid := '00000000-0000-4000-8000-000000000de0';
  v_lat numeric; v_lng numeric; v_st text;
begin
  -- Anchor the service area to a demo team school (prefer "Summit"), so a
  -- signed-in member of that school sees the NEAR YOUR TEAM badge.
  select s.lat, s.lng,
         upper(coalesce(nullif(trim(s.address->>'state'), ''), nullif(s.state, '')))
    into v_lat, v_lng, v_st
    from public.schools s
    order by (s.name ilike 'Summit%') desc, (s.lat is not null) desc, s.created_at
    limit 1;

  insert into public.sponsors
    (id, company_name, tagline, contact_name, contact_email, website, status, approved_at, notes,
     service_lat, service_lng, service_radius_miles, service_states)
  values
    (v_sponsor, 'Summit Pro Gear', 'Built for the mat — gear the whole dojo trusts.',
     'Demo Sponsor', 'demo-sponsor@nmao.us', 'https://nmao.us', 'active', now(),
     'DEMO seed sponsor — safe to delete (migration 20261229230000).',
     v_lat, v_lng, 100, case when v_st is not null then array[v_st] else '{}'::text[] end)
  on conflict (id) do nothing;

  -- product_listing entitlement (comp) so the products pass store_products_near's
  -- paid-entitlement gate; sponsor_spotlight so it reads as a directory storefront.
  insert into public.sponsor_entitlements (sponsor_id, offering_code, source, active)
  values (v_sponsor, 'product_listing', 'comp', true),
         (v_sponsor, 'sponsor_spotlight', 'comp', true)
  on conflict (sponsor_id, offering_code) do nothing;

  -- Products (active + approved so they render in the storefront).
  if not exists (select 1 from public.sponsor_products where sponsor_id = v_sponsor) then
    insert into public.sponsor_products
      (sponsor_id, name, description, price_display, product_url, active, approved_at, sort_order)
    values
      (v_sponsor, 'Summit Competition Gi', 'Competition-weight, bleached white', '$89', 'https://nmao.us', true, now(), 1),
      (v_sponsor, 'Hand Wraps (2-pack)',    '4m semi-elastic, thumb loop',        '$14', 'https://nmao.us', true, now(), 2),
      (v_sponsor, 'Boil-and-Bite Mouthguard', 'Fitted guard, case included',      '$12', 'https://nmao.us', true, now(), 3);
  end if;
end $$;
