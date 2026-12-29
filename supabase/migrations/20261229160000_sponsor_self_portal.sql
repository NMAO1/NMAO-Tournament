-- =====================================================================
--  Sponsor self-serve portal (Phase D of the end-to-end sponsor flow).
--
--  Authenticated RPCs that let a signed-in sponsor manage ONLY THEIR OWN
--  row. Every function derives the sponsor_id from auth.uid() INTERNALLY
--  (never a parameter), so cross-sponsor access is impossible. Granted to
--  `authenticated` only. Binds the long-reserved sponsors.auth_user_id.
--
--  Claim model: a sponsor signs in (magic link) to the contact_email they
--  used at sign-up; sponsor_self_claim() binds auth.uid() to the unclaimed
--  row whose contact_email matches their VERIFIED auth email. One-time.
-- =====================================================================

-- The caller's claimed sponsor id (auth.uid() -> sponsors.auth_user_id), or null.
create or replace function nmao.my_sponsor_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.sponsors where auth_user_id = auth.uid() limit 1;
$$;

-- One-time claim: bind the signed-in user to the UNCLAIMED sponsor row whose
-- contact_email matches their verified auth email. Idempotent if already bound.
create or replace function public.sponsor_self_claim()
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v_email text; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;

  select id into v_id from public.sponsors where auth_user_id = auth.uid() limit 1;
  if v_id is not null then return v_id; end if;   -- already claimed

  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));
  if v_email = '' then raise exception 'No verified email on this account'; end if;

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

-- Own sponsor row + tier summary + product count.
create or replace function public.sponsor_self_get()
returns table (
  id uuid, company_name text, tagline text, contact_name text, contact_email text,
  contact_phone text, website text, logo_url text, status text,
  tier_id uuid, tier_name text, product_slots int, product_count int,
  has_billing boolean
)
language plpgsql stable security definer set search_path = public as $$
declare v_id uuid := nmao.my_sponsor_id();
begin
  if v_id is null then return; end if;   -- no rows => caller has no claimed sponsor
  return query
    select s.id, s.company_name, s.tagline, s.contact_name, s.contact_email, s.contact_phone,
           s.website, s.logo_url, s.status, s.tier_id, t.name, coalesce(t.product_slots, 0),
           (select count(*)::int from public.sponsor_products p where p.sponsor_id = s.id),
           (s.stripe_customer_id is not null)
    from public.sponsors s
    left join public.sponsor_tiers t on t.id = s.tier_id
    where s.id = v_id;
end $$;

-- Update own profile fields (whitelist). ad_click_url updates the sponsor's ad(s).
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
    update public.duel_sponsors set click_url = nullif(p->>'ad_click_url',''), updated_at = now()
    where sponsor_id = v_id;
  end if;
end $$;

-- List own products.
create or replace function public.sponsor_self_products()
returns setof public.sponsor_products language sql stable security definer set search_path = public as $$
  select * from public.sponsor_products where sponsor_id = nmao.my_sponsor_id() order by sort_order, name;
$$;

-- Insert/update one of the caller's products. New + edited products reset
-- approval (approved_at = null) so staff re-review before they show. Enforces
-- the sponsor's tier product_slots on insert.
create or replace function public.sponsor_self_upsert_product(p jsonb)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid := nmao.my_sponsor_id(); v_pid uuid; v_slots int; v_count int;
begin
  if v_id is null then raise exception 'No sponsor account'; end if;
  if coalesce(p->>'name','') = '' or coalesce(p->>'product_url','') = '' then
    raise exception 'Name and product URL are required';
  end if;
  v_pid := nullif(p->>'id','')::uuid;

  if v_pid is null then
    select coalesce(t.product_slots, 0) into v_slots
      from public.sponsors s left join public.sponsor_tiers t on t.id = s.tier_id where s.id = v_id;
    select count(*) into v_count from public.sponsor_products where sponsor_id = v_id;
    if v_count >= v_slots then raise exception 'Your plan allows % product(s)', v_slots; end if;
    insert into public.sponsor_products
      (sponsor_id, name, description, image_url, price_display, product_url, sort_order, approved_at)
    values
      (v_id, p->>'name', nullif(p->>'description',''), nullif(p->>'image_url',''),
       nullif(p->>'price_display',''), p->>'product_url', coalesce((p->>'sort_order')::int, 0), null)
    returning id into v_pid;
  else
    update public.sponsor_products set
      name = coalesce(p->>'name', name),
      description = coalesce(nullif(p->>'description',''), description),
      image_url = coalesce(nullif(p->>'image_url',''), image_url),
      price_display = coalesce(nullif(p->>'price_display',''), price_display),
      product_url = coalesce(p->>'product_url', product_url),
      sort_order = coalesce((p->>'sort_order')::int, sort_order),
      approved_at = null
    where id = v_pid and sponsor_id = v_id;   -- own-row guard
    if not found then raise exception 'Product not found'; end if;
  end if;
  return v_pid;
end $$;

-- Delete one of the caller's products.
create or replace function public.sponsor_self_delete_product(p_id uuid)
returns void language plpgsql volatile security definer set search_path = public as $$
declare v_id uuid := nmao.my_sponsor_id();
begin
  if v_id is null then raise exception 'No sponsor account'; end if;
  delete from public.sponsor_products where id = p_id and sponsor_id = v_id;   -- own-row guard
end $$;

-- Impressions + clicks for the caller's sponsor.
create or replace function public.sponsor_self_stats()
returns table (impressions bigint, ad_clicks bigint, product_clicks bigint)
language sql stable security definer set search_path = public as $$
  select
    coalesce((select sum(impressions) from public.duel_sponsors where sponsor_id = nmao.my_sponsor_id()), 0),
    coalesce((select sum(clicks)      from public.duel_sponsors where sponsor_id = nmao.my_sponsor_id()), 0),
    coalesce((select sum(clicks)      from public.sponsor_products where sponsor_id = nmao.my_sponsor_id()), 0);
$$;

-- -------------------------------------------------------------------
-- Lock down: authenticated only; no anon, no public. (A sponsor can only
-- ever touch their own row because sponsor_id is derived from auth.uid().)
-- -------------------------------------------------------------------
revoke all on function nmao.my_sponsor_id()                      from public;
revoke all on function public.sponsor_self_claim()               from public, anon;
revoke all on function public.sponsor_self_get()                 from public, anon;
revoke all on function public.sponsor_self_update(jsonb)         from public, anon;
revoke all on function public.sponsor_self_products()            from public, anon;
revoke all on function public.sponsor_self_upsert_product(jsonb) from public, anon;
revoke all on function public.sponsor_self_delete_product(uuid)  from public, anon;
revoke all on function public.sponsor_self_stats()               from public, anon;

grant execute on function public.sponsor_self_claim()               to authenticated;
grant execute on function public.sponsor_self_get()                 to authenticated;
grant execute on function public.sponsor_self_update(jsonb)         to authenticated;
grant execute on function public.sponsor_self_products()            to authenticated;
grant execute on function public.sponsor_self_upsert_product(jsonb) to authenticated;
grant execute on function public.sponsor_self_delete_product(uuid)  to authenticated;
grant execute on function public.sponsor_self_stats()               to authenticated;
