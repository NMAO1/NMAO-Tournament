-- DEMO: give "Summit Pro Gear" a placeholder logo so the logo_banner strip +
-- storefront logo render (logo_banners() requires logo_url). Idempotent;
-- reversible with the demo-sponsor delete.
update public.sponsors
   set logo_url = 'https://dummyimage.com/240x240/2dd4bf/0b0b0b.png&text=Summit+Pro'
 where id = '00000000-0000-4000-8000-000000000de0'
   and (logo_url is null or logo_url = '');
