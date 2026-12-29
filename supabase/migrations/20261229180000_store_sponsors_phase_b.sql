-- =====================================================================
--  Phase B — sponsor directory + activate the reveal/spotlight surfaces.
--
--  (1) store_sponsors(): a public directory of active sponsors with their
--      profile (name, logo, tagline, website) + product count — so the Store
--      can show a brand's spotlight even with zero products, and surface the
--      sponsor's site. Complements store_products() (which is product-rows).
--      This is the sponsor_spotlight surface for Dueliverse's Merch tab.
--
--  (2) Flip two offerings "live" now that their in-app surface is wired in both
--      Compete and Dueliverse this phase:
--        - reveal_sponsor   → end-card on the monthly/duel Reveal
--        - sponsor_spotlight → the Store's per-sponsor page (store_sponsors())
--
--  Dated after the parallel Phase C (…120000 geo) and Phase D (…160000 portal)
--  migrations so it never clashes. Read-only reads; no schema changes.
-- =====================================================================

create or replace function public.store_sponsors()
returns table (id uuid, name text, logo_url text, tagline text, website text, product_count bigint)
language sql stable security definer set search_path = public as $$
  select sp.id, sp.company_name, sp.logo_url, sp.tagline, sp.website,
         count(p.id) filter (where p.active and p.approved_at is not null) as product_count
  from public.sponsors sp
  left join public.sponsor_products p on p.sponsor_id = sp.id
  where sp.status = 'active'
  group by sp.id, sp.company_name, sp.logo_url, sp.tagline, sp.website
  order by sp.company_name;
$$;

revoke all on function public.store_sponsors() from public;
grant execute on function public.store_sponsors() to anon, authenticated;

update public.sponsor_offerings set live = true where code in ('reveal_sponsor', 'sponsor_spotlight');
