-- =====================================================================
-- DEMO: one open 'voting' duel between two framed competitors at the Summit
-- demo school (NOT Ava Kim, the demo viewer), so the Arena clip-pane sponsor
-- frame band is demoable in Ava's spectator queue.
-- Scoped strictly to the Summit demo school (Ava's own school; see the sponsor
-- + frame seeds 20261229230000 / 250000). Idempotent (fixed duel id).
-- Reversible: delete from public.duels where id = '00000000-0000-4000-8000-0000000d0e11';
-- (the frame itself clears with the demo sponsor's delete.)
-- =====================================================================
do $$
declare
  v_school uuid;
  v_frame  uuid;
  v_ava    uuid;
  v_ch     uuid;
  v_op     uuid;
  v_duel   uuid := '00000000-0000-4000-8000-0000000d0e11';
begin
  select id into v_school from public.schools where name ilike 'Summit%' order by created_at limit 1;
  select id into v_frame from public.sponsor_frames where sponsor_id = '00000000-0000-4000-8000-000000000de0';
  if v_school is null or v_frame is null then return; end if;

  -- the demo viewer (exclude from the duel — she's watching, not competing)
  select id into v_ava from public.competitors
   where first_name ilike 'Ava' and last_name ilike 'Kim' order by created_at limit 1;

  -- two distinct non-Ava competitors at the demo school
  select id into v_ch from public.competitors
   where school_id = v_school and id is distinct from v_ava order by created_at limit 1;
  select id into v_op from public.competitors
   where school_id = v_school and id is distinct from v_ava and id <> v_ch order by created_at limit 1;
  if v_ch is null or v_op is null then return; end if;

  -- make sure both carry the demo sponsor frame (they should already)
  update public.competitors set equipped_sponsor_frame_id = v_frame where id in (v_ch, v_op);

  insert into public.duels (id, challenger_id, opponent_id, type, status, moderation_status)
  values (v_duel, v_ch, v_op, 'trad_forms', 'voting', 'ok')
  on conflict (id) do update
    set challenger_id = excluded.challenger_id,
        opponent_id   = excluded.opponent_id,
        status        = 'voting',
        moderation_status = 'ok',
        winner_id = null, result = null, resolved_at = null;
end $$;
