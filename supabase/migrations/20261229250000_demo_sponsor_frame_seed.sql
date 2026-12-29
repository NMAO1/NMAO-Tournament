-- =====================================================================
-- DEMO sponsor frame — extends the "Summit Pro Gear" demo sponsor (seed
-- 20261229230000) with a custom_frame entitlement + its one branded frame,
-- and equips it on the demo school's competitors so the Arena clip pane shows
-- the "PRESENTED BY" band end-to-end.
-- Fully reversible: deleting the demo sponsor cascades the frame away and the
-- equips reset to null automatically (competitors.equipped_sponsor_frame_id is
-- ON DELETE SET NULL). See 20261229230000 for the delete.
-- =====================================================================
do $$
declare
  v_sponsor uuid := '00000000-0000-4000-8000-000000000de0';
  v_frame uuid;
  v_school uuid;
begin
  -- Only proceed if the demo sponsor exists (seed 20261229230000 ran).
  if not exists (select 1 from public.sponsors where id = v_sponsor) then return; end if;

  -- custom_frame entitlement (comp) so the frame is equippable / renders.
  insert into public.sponsor_entitlements (sponsor_id, offering_code, source, active)
  values (v_sponsor, 'custom_frame', 'comp', true)
  on conflict (sponsor_id, offering_code) do nothing;

  -- The sponsor's one branded frame (teal accent to read as distinct branding).
  insert into public.sponsor_frames (sponsor_id, name, logo_url, accent_color, label, animation, active)
  values (v_sponsor, 'Summit Pro Gear frame', null, '#2DD4BF', 'Summit Pro Gear', 'none', true)
  on conflict (sponsor_id) do nothing;
  select id into v_frame from public.sponsor_frames where sponsor_id = v_sponsor;

  -- Equip it on the demo school's competitors so a signed-in viewer sees the
  -- band on their duels in the Arena.
  select id into v_school from public.schools where name ilike 'Summit%' order by created_at limit 1;
  if v_frame is not null and v_school is not null then
    update public.competitors set equipped_sponsor_frame_id = v_frame where school_id = v_school;
  end if;
end $$;
