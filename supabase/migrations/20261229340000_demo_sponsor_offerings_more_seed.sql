-- =====================================================================
-- DEMO: make giveaway_sampling, newsletter_placement, and sponsored_challenge
-- demoable on the "Summit Pro Gear" demo sponsor (00000000-…-de0).
--   • grants the three comp entitlements
--   • one active giveaway Ava can enter (Profile)
--   • newsletter placement content (ops read)
--   • three sponsor challenges: one pre-completed for Ava (shows "✓ Done" +
--     reward), two in-progress (progress bars)
-- Reversible — see the delete block at the bottom.
-- =====================================================================
do $$
declare
  v_sponsor uuid := '00000000-0000-4000-8000-000000000de0';
  v_logo    text := 'https://dummyimage.com/240x240/2dd4bf/0b0b0b.png&text=Summit+Pro';
  v_ava     uuid;
  v_give    uuid := '00000000-0000-4000-8000-0000000d0e41';
  v_c1      uuid := '00000000-0000-4000-8000-0000000d0e31';
  v_c2      uuid := '00000000-0000-4000-8000-0000000d0e32';
  v_c3      uuid := '00000000-0000-4000-8000-0000000d0e33';
  v_prize   uuid := '00000000-0000-4000-8000-0000000d0e23';
begin
  if not exists (select 1 from public.sponsors where id = v_sponsor) then return; end if;

  -- entitlements so the surfaces render / gate open
  insert into public.sponsor_entitlements (sponsor_id, offering_code, source, active)
  values (v_sponsor,'giveaway_sampling','comp',true),
         (v_sponsor,'sponsored_challenge','comp',true)
  on conflict (sponsor_id, offering_code) do update set active = true;

  insert into public.sponsor_entitlements (sponsor_id, offering_code, source, active, config)
  values (v_sponsor,'newsletter_placement','comp',true, jsonb_build_object(
            'headline','Summit Pro Gear — outfit your whole dojo',
            'blurb','Mat-tested uniforms and sparring gear, built for a season of hard rounds. 15% off for NMAO competitors.',
            'cta_url','https://summitprogear.example.com',
            'image_url', v_logo))
  on conflict (sponsor_id, offering_code) do update set active = true, config = excluded.config;

  -- an active giveaway (Profile → "Giveaways")
  insert into public.sponsor_giveaways (id, sponsor_id, title, description, image_url, quantity, status)
  values (v_give, v_sponsor, 'Free Summit mouthguard (demo)',
          'First come, while supplies last — ships to your dojo.', v_logo, 25, 'active')
  on conflict (id) do update set status = 'active', quantity = 25;

  select id into v_ava from public.competitors where first_name ilike 'Ava' and last_name ilike 'Kim' order by created_at limit 1;

  -- a reward prize the completed challenge points at (label only; not pre-awarded)
  insert into public.prizes (id, sponsor_id, title, description, scope, status, fulfillment_channel)
  values (v_prize, v_sponsor, 'Summit Challenge Patch (demo)', 'Exclusive patch for challenge finishers.', 'custom', 'active', 'dojo')
  on conflict (id) do nothing;

  -- three challenges
  insert into public.sponsor_challenges (id, sponsor_id, title, description, image_url, metric, target, time_window, reward_prize_id, status)
  values
    (v_c1, v_sponsor, 'Cast your first vote', 'Watch a duel and vote to earn the Summit patch.', v_logo, 'votes_cast', 1, 'all_time', v_prize, 'active'),
    (v_c2, v_sponsor, 'Win 5 duels this season', 'Climb the Arena — 5 wins for the season.', v_logo, 'duel_wins', 5, 'season', null, 'active'),
    (v_c3, v_sponsor, 'Vote in 10 duels', 'Be a judge of the Arena — 10 votes this season.', v_logo, 'votes_cast', 10, 'season', null, 'active')
  on conflict (id) do update set status = 'active';

  -- pre-complete C1 for Ava so the demo shows the "✓ Done / Earned" state deterministically
  if v_ava is not null then
    insert into public.sponsor_challenge_completions (challenge_id, competitor_id)
    values (v_c1, v_ava) on conflict (challenge_id, competitor_id) do nothing;
  end if;
end $$;

-- Reverse:
--   delete from public.sponsor_challenge_completions where challenge_id in
--     ('00000000-0000-4000-8000-0000000d0e31');
--   delete from public.sponsor_challenges where id in
--     ('00000000-0000-4000-8000-0000000d0e31','00000000-0000-4000-8000-0000000d0e32','00000000-0000-4000-8000-0000000d0e33');
--   delete from public.sponsor_giveaways where id = '00000000-0000-4000-8000-0000000d0e41';
--   delete from public.prizes where id = '00000000-0000-4000-8000-0000000d0e23';
--   delete from public.sponsor_entitlements where sponsor_id='00000000-0000-4000-8000-000000000de0'
--     and offering_code in ('giveaway_sampling','newsletter_placement','sponsored_challenge');
