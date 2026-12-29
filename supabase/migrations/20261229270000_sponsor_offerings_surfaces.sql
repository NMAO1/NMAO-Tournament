-- =====================================================================
-- Activate the remaining sponsor placement offerings with real read surfaces
-- + staff controls, so each renders end-to-end in Dueliverse:
--   sponsor_spotlight  — brand-story content (bio / gallery / links) on the
--                        per-sponsor Store page (store_sponsors already lists them)
--   store_featured     — pin a sponsor to the top of the Store
--   logo_banner        — a sponsor logo strip (Store home / header)
--   discount_code      — a promo code shown on the sponsor's spotlight page
-- (title_sponsor + sponsored_prize already have read RPCs — this only renders
--  them in Dueliverse; no backend change needed there.)
--
-- Brand content (bio/gallery/links/promo) lives on the sponsors row, next to the
-- existing company_name/logo_url/tagline/website. Presence of a placement is the
-- entitlement (nmao.sponsor_has); featured rank lives in the entitlement config.
-- =====================================================================

-- ---- 1 · brand-story + promo content on the sponsor row -------------
alter table public.sponsors add column if not exists spotlight_bio     text;
alter table public.sponsors add column if not exists spotlight_gallery text[] not null default '{}';
alter table public.sponsors add column if not exists spotlight_links   jsonb  not null default '[]'::jsonb;  -- [{label,url}]
alter table public.sponsors add column if not exists promo_code        text;
alter table public.sponsors add column if not exists promo_blurb       text;

-- ---- 2 · store_sponsors(): add a featured flag, featured-first order --
-- Additive columns; Dueliverse reads the new ones. Return-type change → drop.
drop function if exists public.store_sponsors();
create or replace function public.store_sponsors()
returns table (id uuid, name text, logo_url text, tagline text, website text,
               product_count bigint, featured boolean, has_spotlight boolean)
language sql stable security definer set search_path = public as $$
  select sp.id, sp.company_name, sp.logo_url, sp.tagline, sp.website,
         count(p.id) filter (where p.active and p.approved_at is not null) as product_count,
         nmao.sponsor_has(sp.id, 'store_featured')  as featured,
         nmao.sponsor_has(sp.id, 'sponsor_spotlight')
           and (sp.spotlight_bio is not null or array_length(sp.spotlight_gallery,1) is not null
                or sp.spotlight_links <> '[]'::jsonb) as has_spotlight
  from public.sponsors sp
  left join public.sponsor_products p on p.sponsor_id = sp.id
  where sp.status = 'active'
  group by sp.id
  order by nmao.sponsor_has(sp.id, 'store_featured') desc,
           coalesce((select (e.config->>'rank')::int from public.sponsor_entitlements e
                     where e.sponsor_id = sp.id and e.offering_code = 'store_featured' and e.active), 999),
           sp.company_name;
$$;
revoke all on function public.store_sponsors() from public;
grant execute on function public.store_sponsors() to anon, authenticated;

-- ---- 3 · logo_banners(): sponsors entitled to a logo-strip placement --
create or replace function public.logo_banners()
returns table (id uuid, name text, logo_url text, website text)
language sql stable security definer set search_path = public as $$
  select sp.id, sp.company_name, sp.logo_url, sp.website
  from public.sponsors sp
  where sp.status = 'active' and sp.logo_url is not null
    and nmao.sponsor_has(sp.id, 'logo_banner')
  order by sp.company_name;
$$;
revoke all on function public.logo_banners() from public;
grant execute on function public.logo_banners() to anon, authenticated;

-- ---- 4 · sponsor_spotlight(sponsor): the brand-story page payload -----
-- Returns content only for the fields the sponsor is entitled to show:
-- spotlight bio/gallery/links require sponsor_spotlight; promo requires discount_code.
create or replace function public.sponsor_spotlight(p_sponsor uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when sp.id is null then null else jsonb_build_object(
    'id', sp.id,
    'name', sp.company_name,
    'logo_url', sp.logo_url,
    'tagline', sp.tagline,
    'website', sp.website,
    'bio',     case when nmao.sponsor_has(sp.id,'sponsor_spotlight') then sp.spotlight_bio else null end,
    'gallery', case when nmao.sponsor_has(sp.id,'sponsor_spotlight') then to_jsonb(sp.spotlight_gallery) else '[]'::jsonb end,
    'links',   case when nmao.sponsor_has(sp.id,'sponsor_spotlight') then sp.spotlight_links else '[]'::jsonb end,
    'promo_code',  case when nmao.sponsor_has(sp.id,'discount_code') then sp.promo_code else null end,
    'promo_blurb', case when nmao.sponsor_has(sp.id,'discount_code') then sp.promo_blurb else null end,
    'product_count', (select count(*) from public.sponsor_products p
                      where p.sponsor_id = sp.id and p.active and p.approved_at is not null)
  ) end
  from public.sponsors sp
  where sp.id = p_sponsor and sp.status = 'active';
$$;
revoke all on function public.sponsor_spotlight(uuid) from public;
grant execute on function public.sponsor_spotlight(uuid) to anon, authenticated;

-- ---- 5 · staff controls -------------------------------------------------
-- Brand-story + promo content.
create or replace function public.admin_set_sponsor_spotlight(
  p_sponsor uuid, p_bio text, p_gallery text[], p_links jsonb,
  p_promo_code text, p_promo_blurb text)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not nmao.staff_can('sponsors') then raise exception 'Not authorized — staff only'; end if;
  update public.sponsors set
    spotlight_bio     = nullif(btrim(coalesce(p_bio,'')),''),
    spotlight_gallery = coalesce(p_gallery, '{}'),
    spotlight_links   = coalesce(p_links, '[]'::jsonb),
    promo_code        = nullif(btrim(coalesce(p_promo_code,'')),''),
    promo_blurb       = nullif(btrim(coalesce(p_promo_blurb,'')),'')
  where id = p_sponsor;
end $$;
grant execute on function public.admin_set_sponsor_spotlight(uuid, text, text[], jsonb, text, text) to authenticated;

-- Pin / unpin a sponsor in the Store (grants/sets the store_featured entitlement + rank).
create or replace function public.admin_set_store_featured(
  p_sponsor uuid, p_featured boolean, p_rank int default 1)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not nmao.staff_can('sponsors') then raise exception 'Not authorized — staff only'; end if;
  if p_featured then
    insert into public.sponsor_entitlements (sponsor_id, offering_code, source, active, config)
    values (p_sponsor, 'store_featured', 'comp', true, jsonb_build_object('rank', greatest(1, coalesce(p_rank,1))))
    on conflict (sponsor_id, offering_code) do update
      set active = true, config = coalesce(sponsor_entitlements.config,'{}'::jsonb)
                                    || jsonb_build_object('rank', greatest(1, coalesce(p_rank,1)));
  else
    update public.sponsor_entitlements set active = false
    where sponsor_id = p_sponsor and offering_code = 'store_featured';
  end if;
end $$;
grant execute on function public.admin_set_store_featured(uuid, boolean, int) to authenticated;

-- ---- 6 · these offerings now have real in-app surfaces → live ----------
update public.sponsor_offerings set live = true
 where code in ('store_featured', 'logo_banner', 'discount_code');
