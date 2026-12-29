-- Staff read for the sponsor spotlight / promo / featured editor in Mission
-- Control (prefill). Returns the raw editable fields (not entitlement-gated like
-- the public sponsor_spotlight()). Staff-only.
create or replace function public.admin_sponsor_spotlight(p_sponsor uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not nmao.staff_can('sponsors') then raise exception 'Not authorized — staff only'; end if;
  return (
    select jsonb_build_object(
      'bio', sp.spotlight_bio,
      'gallery', to_jsonb(sp.spotlight_gallery),
      'links', sp.spotlight_links,
      'promo_code', sp.promo_code,
      'promo_blurb', sp.promo_blurb,
      'featured', nmao.sponsor_has(sp.id, 'store_featured'),
      'featured_rank', (select (e.config->>'rank')::int from public.sponsor_entitlements e
                        where e.sponsor_id = sp.id and e.offering_code = 'store_featured' and e.active)
    )
    from public.sponsors sp where sp.id = p_sponsor
  );
end $$;
grant execute on function public.admin_sponsor_spotlight(uuid) to authenticated;
