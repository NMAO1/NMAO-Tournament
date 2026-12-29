-- =====================================================================
-- newsletter_placement offering — a sponsor's headline/blurb/CTA/image placed
-- in an outbound NMAO newsletter. Ops only: NO in-app surface. Content lives in
-- the sponsor's newsletter_placement entitlement config; an email job (and staff
-- preview) reads newsletter_placements(); staff set it via the MC admin setter.
-- All functions are new. Tournament project only.
-- =====================================================================

-- ---- staff setter: write the placement content onto the entitlement ----
create or replace function public.admin_set_newsletter_placement(
  p_sponsor uuid, p_headline text, p_blurb text, p_cta_url text, p_image_url text,
  p_active boolean default true)
returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if not nmao.staff_can('sponsors') then raise exception 'Not authorized — staff only'; end if;
  if p_active then
    insert into public.sponsor_entitlements (sponsor_id, offering_code, source, active, config)
    values (p_sponsor, 'newsletter_placement', 'comp', true,
      jsonb_build_object(
        'headline',  nullif(btrim(coalesce(p_headline,'')),''),
        'blurb',     nullif(btrim(coalesce(p_blurb,'')),''),
        'cta_url',   nullif(btrim(coalesce(p_cta_url,'')),''),
        'image_url', nullif(btrim(coalesce(p_image_url,'')),'')))
    on conflict (sponsor_id, offering_code) do update
      set active = true, config = excluded.config;
  else
    update public.sponsor_entitlements set active = false
    where sponsor_id = p_sponsor and offering_code = 'newsletter_placement';
  end if;
end $$;
grant execute on function public.admin_set_newsletter_placement(uuid, text, text, text, text, boolean) to authenticated;

-- ---- read for the email generator + staff preview ----------------------
-- Active, entitled sponsors only. NOT granted to anon (this feeds a server-side
-- email job + staff preview, never the public app).
create or replace function public.newsletter_placements()
returns table (sponsor_id uuid, company_name text, logo_url text,
               headline text, blurb text, cta_url text, image_url text)
language sql stable security definer set search_path = public as $$
  select sp.id, sp.company_name, sp.logo_url,
         e.config->>'headline', e.config->>'blurb', e.config->>'cta_url', e.config->>'image_url'
  from public.sponsors sp
  join public.sponsor_entitlements e
    on e.sponsor_id = sp.id and e.offering_code = 'newsletter_placement' and e.active
  where sp.status = 'active' and nmao.sponsor_has(sp.id, 'newsletter_placement')
  order by sp.company_name;
$$;
revoke all on function public.newsletter_placements() from public;
grant execute on function public.newsletter_placements() to service_role, authenticated;

-- ---- staff: per-sponsor prefill for the MC editor ----------------------
create or replace function public.admin_newsletter_placement(p_sponsor uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not nmao.staff_can('sponsors') then raise exception 'Not authorized — staff only'; end if;
  return (
    select jsonb_build_object(
      'active',    e.active,
      'headline',  e.config->>'headline',
      'blurb',     e.config->>'blurb',
      'cta_url',   e.config->>'cta_url',
      'image_url', e.config->>'image_url')
    from public.sponsor_entitlements e
    where e.sponsor_id = p_sponsor and e.offering_code = 'newsletter_placement'
  );
end $$;
grant execute on function public.admin_newsletter_placement(uuid) to authenticated;

-- ---- staff: list all newsletter placements -----------------------------
create or replace function public.admin_list_newsletter_placements()
returns table (sponsor_id uuid, company_name text, headline text, active boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not nmao.staff_can('sponsors') then raise exception 'Not authorized — staff only'; end if;
  return query
    select sp.id, sp.company_name, e.config->>'headline', e.active
    from public.sponsor_entitlements e
    join public.sponsors sp on sp.id = e.sponsor_id
    where e.offering_code = 'newsletter_placement'
    order by sp.company_name;
end $$;
grant execute on function public.admin_list_newsletter_placements() to authenticated;

-- ---- offering now has a real content pipeline → live -------------------
update public.sponsor_offerings set live = true where code = 'newsletter_placement';
