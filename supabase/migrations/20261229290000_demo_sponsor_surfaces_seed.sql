-- =====================================================================
-- DEMO: populate the "Summit Pro Gear" demo sponsor so the new placement
-- surfaces are demoable in Dueliverse — spotlight page (bio/gallery/links),
-- promo code, store-featured pin, logo banner, a title sponsorship, and a
-- sponsored prize awarded to Ava Kim. All comp entitlements; reversible with
-- the demo-sponsor delete (20261229230000). Idempotent.
-- =====================================================================
do $$
declare
  v_sponsor uuid := '00000000-0000-4000-8000-000000000de0';
  v_ava uuid;
  v_season text;
  v_prize uuid := '00000000-0000-4000-8000-0000000d0e22';
begin
  if not exists (select 1 from public.sponsors where id = v_sponsor) then return; end if;

  -- brand-story + promo content
  update public.sponsors set
    spotlight_bio = 'Summit Pro Gear outfits dojos from white belt to black. Mat-tested uniforms, sparring gear, and training tools the whole school trusts — built to last a season of hard rounds.',
    spotlight_gallery = array[
      'https://images.unsplash.com/photo-1583473848882-f9a5bc7fd2ee?w=600',
      'https://images.unsplash.com/photo-1544551763-46a013bb70d5?w=600'],
    spotlight_links = '[{"label":"Shop all gear","url":"https://nmao.us"},{"label":"Team orders","url":"https://nmao.us"}]'::jsonb,
    promo_code = 'DUEL15',
    promo_blurb = '15% off your first order for NMAO competitors.'
  where id = v_sponsor;

  -- placement entitlements (comp) so the surfaces light up
  insert into public.sponsor_entitlements (sponsor_id, offering_code, source, active, config) values
    (v_sponsor,'sponsor_spotlight','comp',true,'{}'::jsonb),
    (v_sponsor,'logo_banner','comp',true,'{}'::jsonb),
    (v_sponsor,'discount_code','comp',true,'{}'::jsonb),
    (v_sponsor,'store_featured','comp',true,'{"rank":1}'::jsonb),
    (v_sponsor,'title_sponsor','comp',true,'{}'::jsonb),
    (v_sponsor,'sponsored_prize','comp',true,'{}'::jsonb)
  on conflict (sponsor_id, offering_code) do update
    set active = true, config = coalesce(sponsor_entitlements.config,'{}'::jsonb) || excluded.config;

  -- title sponsor: the demo duel's event + the active season (if any)
  insert into public.sponsor_titles (sponsor_id, scope, scope_key, active)
    values (v_sponsor,'event','trad_forms',true)
    on conflict (scope, scope_key, sponsor_id) do update set active = true;
  select id::text into v_season from public.seasons where status = 'active' order by starts_at desc nulls last limit 1;
  if v_season is not null then
    insert into public.sponsor_titles (sponsor_id, scope, scope_key, active)
      values (v_sponsor,'season',v_season,true)
      on conflict (scope, scope_key, sponsor_id) do update set active = true;
  end if;

  -- sponsored prize awarded to Ava (unclaimed) → Profile "Your prizes"
  select id into v_ava from public.competitors where first_name ilike 'Ava' and last_name ilike 'Kim' order by created_at limit 1;
  if v_ava is not null then
    insert into public.prizes (id, sponsor_id, title, description, scope, status, fulfillment_channel)
      values (v_prize, v_sponsor, 'Summit Pro Gi (demo)', 'Competition-weight gi — a champion''s prize.', 'custom', 'active', 'dojo')
      on conflict (id) do nothing;
    insert into public.prize_awards (prize_id, competitor_id)
      values (v_prize, v_ava)
      on conflict (prize_id, competitor_id) do nothing;
  end if;
end $$;
