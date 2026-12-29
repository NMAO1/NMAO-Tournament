-- =====================================================================
-- Sponsor-flow review fixes (2026-12-29 post-ship review)
-- 1. HIGH: store_products_near() dropped the paid-entitlement gate, so unpaid
--    sponsors' products rendered in the Dueliverse store. Restore the
--    nmao.sponsor_has(sp.id,'product_listing') check that store_products() has.
-- 2. MED: sponsor_self_claim() trusted the raw JWT email claim; require a
--    CONFIRMED email (auth.users.email_confirmed_at) so an unverified address
--    can't seize a sponsor row.
-- 3. MED: sponsor_self_update() could swap an approved ad's click_url with no
--    re-review (bait-and-switch, minor audience). Clear the ad's approval on any
--    click_url change (mirrors the product path) and require https://.
-- =====================================================================

-- 1 ------------------------------------------------------------------- HIGH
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
    and nmao.sponsor_has(sp.id, 'product_listing')   -- FIX: paid-entitlement gate (parity with store_products())
  order by near_team desc, sp.company_name, p.sort_order, p.name;
$$;
revoke all on function public.store_products_near(uuid) from public;
grant execute on function public.store_products_near(uuid) to anon, authenticated;

-- 2 ------------------------------------------------------------------- MED
create or replace function public.sponsor_self_claim()
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v_email text; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;

  select id into v_id from public.sponsors where auth_user_id = auth.uid() limit 1;
  if v_id is not null then return v_id; end if;   -- already claimed

  -- Use the CONFIRMED email from auth.users (not the raw JWT claim), so an
  -- unverified address can never claim a sponsor row.
  select lower(u.email) into v_email from auth.users u
    where u.id = auth.uid() and u.email_confirmed_at is not null;
  if v_email is null or v_email = '' then
    raise exception 'Verify your email before claiming a sponsor account';
  end if;

  with cand as (
    select id from public.sponsors
    where lower(contact_email) = v_email and auth_user_id is null
    order by created_at limit 1
  )
  update public.sponsors s set auth_user_id = auth.uid(), updated_at = now()
  from cand where s.id = cand.id
  returning s.id into v_id;

  if v_id is null then
    raise exception 'No unclaimed sponsor account matches %', v_email;
  end if;
  return v_id;
end $$;
grant execute on function public.sponsor_self_claim() to authenticated;

-- 3 ------------------------------------------------------------------- MED
create or replace function public.sponsor_self_update(p jsonb)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid := nmao.my_sponsor_id();
begin
  if v_id is null then raise exception 'No sponsor account'; end if;
  update public.sponsors set
    tagline       = coalesce(p->>'tagline', tagline),
    website       = coalesce(p->>'website', website),
    logo_url      = coalesce(nullif(p->>'logo_url',''), logo_url),
    contact_name  = coalesce(p->>'contact_name', contact_name),
    contact_phone = coalesce(p->>'contact_phone', contact_phone),
    updated_at    = now()
  where id = v_id;
  if p ? 'ad_click_url' then
    if nullif(p->>'ad_click_url','') is not null and p->>'ad_click_url' !~* '^https://' then
      raise exception 'Ad link must be an https:// URL';
    end if;
    update public.duel_sponsors set
      click_url   = nullif(p->>'ad_click_url',''),
      approved_at = null,            -- FIX: re-enter staff review before it serves again (anti bait-and-switch)
      updated_at  = now()
    where sponsor_id = v_id;
  end if;
end $$;
grant execute on function public.sponsor_self_update(jsonb) to authenticated;
