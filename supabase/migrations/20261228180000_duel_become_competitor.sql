-- =====================================================================
-- Voter → competitor onboarding: public.become_competitor()
--
-- The standalone Duel app is "voter-first": anyone makes a free account to
-- vote (a `voters` row, competitor_id null). This RPC is the self-serve
-- upgrade to an actual competitor so they can duel. It:
--   • creates ONE competitors row linked to the caller (auth_user_id = auth.uid(),
--     which is how nmao.competitor_ids() / request_duel authorize a duelist),
--   • links the caller's voters row to it (voters.competitor_id),
--   • sets dueling_enabled = true ONLY for adults (>=18). Minors stay false and
--     remain gated on guardian consent (the counsel-gated consent flow; see
--     docs/DUEL-CONSENT-MODERATION-MODEL.md §6a age tiers) — request_duel also
--     independently enforces the minor-consent gate, so this is defense-in-depth.
--
-- Deliberately does NOT take a school_id: claiming a school must go through the
-- approved join-code funnel (JoinTeam), never self-assertion. NOTE for the flow:
-- nmao.duel_geo_allowed() returns false when either school is null, so a
-- school-less competitor cannot be MATCHED yet — the app chains onboarding into
-- join-team before an adult can duel. (A "national pool" rule for school-less
-- duelists would be a separate, reviewed matchmaking change.)
--
-- Idempotent: a second call returns the existing competitor (no duplicate). An
-- xact advisory lock on the uid serializes concurrent double-taps. Additive,
-- Tournament-only ([[nmao-product-separation]]); SECURITY DEFINER, authenticated
-- only (anon -> raise). No begin/commit (Supabase wraps migrations).
-- =====================================================================

create or replace function public.become_competitor(
  p_first_name     text,
  p_last_name      text,
  p_dob            date,
  p_declared_rank  text default null,
  p_declared_style text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare
  uid      uuid := auth.uid();
  existing competitors;
  v_id     uuid;
  v_age    int;
  v_minor  boolean;
  v_enable boolean;
begin
  if uid is null then
    raise exception 'Sign in before becoming a competitor.' using errcode = '42501';
  end if;

  -- Serialize concurrent calls for this user so a double-tap can't create two rows.
  perform pg_advisory_xact_lock(hashtext('become_competitor:' || uid::text));

  if coalesce(btrim(p_first_name), '') = '' or coalesce(btrim(p_last_name), '') = '' then
    raise exception 'First and last name are required.' using errcode = '22023';
  end if;
  if p_dob is null then
    raise exception 'Date of birth is required.' using errcode = '22023';
  end if;
  if p_dob > current_date then
    raise exception 'Date of birth cannot be in the future.' using errcode = '22023';
  end if;
  v_age := extract(year from age(p_dob))::int;
  if v_age < 4 or v_age > 100 then
    raise exception 'Please enter a valid date of birth.' using errcode = '22023';
  end if;

  -- Idempotent: already a competitor for this account? Link the voter + return it.
  select * into existing from competitors where auth_user_id = uid limit 1;
  if existing.id is not null then
    insert into voters (auth_user_id, competitor_id)
    values (uid, existing.id)
    on conflict (auth_user_id) do update
      set competitor_id = coalesce(voters.competitor_id, excluded.competitor_id);
    return jsonb_build_object(
      'competitor_id',   existing.id,
      'already',         true,
      'is_minor',        extract(year from age(existing.dob))::int < 18,
      'dueling_enabled', coalesce(existing.dueling_enabled, false),
      'has_school',      existing.school_id is not null
    );
  end if;

  v_minor  := v_age < 18;
  v_enable := not v_minor;   -- adults duel freely; minors wait on guardian consent

  insert into competitors (
    first_name, last_name, dob, declared_rank, declared_style,
    auth_user_id, status, dueling_enabled, is_test
  ) values (
    btrim(p_first_name), btrim(p_last_name), p_dob,
    nullif(btrim(coalesce(p_declared_rank, '')),  ''),
    nullif(btrim(coalesce(p_declared_style, '')), ''),
    uid, 'active', v_enable, false
  )
  returning id into v_id;

  insert into voters (auth_user_id, competitor_id)
  values (uid, v_id)
  on conflict (auth_user_id) do update set competitor_id = excluded.competitor_id;

  return jsonb_build_object(
    'competitor_id',   v_id,
    'already',         false,
    'is_minor',        v_minor,
    'dueling_enabled', v_enable,
    'has_school',      false
  );
end
$fn$;

revoke all on function public.become_competitor(text, text, date, text, text) from public, anon;
grant execute on function public.become_competitor(text, text, date, text, text) to authenticated;
