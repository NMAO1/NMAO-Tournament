-- =====================================================================
-- Dueliverse sponsor frames — additive read RPC.
-- The equip/available/admin machinery already exists (20260819040000 +
-- 050000): a competitor equips ONE sponsor-provided branded frame
-- (competitors.equipped_sponsor_frame_id), gated on the sponsor's custom_frame
-- entitlement. Compete surfaces it via nmao.competitor_card; the Dueliverse vote
-- queue (duel_vote_queue / duel_spectator_queue) does NOT carry it. Rather than
-- change those shared, load-bearing queue RPCs, this adds a small batch read:
-- given the competitor ids in a feed, return each one's equipped sponsor frame.
-- Anon+authenticated (sponsor branding, not PII — same grant as
-- available_sponsor_frames / store_sponsors).
-- =====================================================================
create or replace function public.duel_sponsor_frames(p_competitor_ids uuid[])
returns table (competitor_id uuid, sponsor_frame jsonb)
language sql stable security definer set search_path = public as $$
  select c.id,
    jsonb_build_object(
      'id', sf.id, 'name', sf.name, 'logo_url', sf.logo_url,
      'accent_color', sf.accent_color, 'label', coalesce(sf.label, sp.company_name),
      'image_url', sf.image_url, 'animation', sf.animation)
  from public.competitors c
  join public.sponsor_frames sf on sf.id = c.equipped_sponsor_frame_id and sf.active and not sf.is_template
  join public.sponsors sp on sp.id = sf.sponsor_id and sp.status = 'active'
  where c.id = any (p_competitor_ids)
    and nmao.sponsor_has(sp.id, 'custom_frame');
$$;
revoke all on function public.duel_sponsor_frames(uuid[]) from public;
grant execute on function public.duel_sponsor_frames(uuid[]) to anon, authenticated;
