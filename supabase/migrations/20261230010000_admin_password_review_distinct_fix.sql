-- =====================================================================
-- Fix: admin_duel_password_review undercounted distinct reporters.
-- The hide quorum (nmao.maybe_hide_reported_duel) counts competitors AND voters
-- as distinct identities ('c:'||competitor / 'v:'||voter). This triage view only
-- counted reporter_competitor_id, so a duel reported by N spectators (voter-only,
-- no competitor) showed distinct_reporters=0 and hidden=false even though it was
-- actually set to under_review. Since Dueliverse spectator reporting is the whole
-- point, the operator's password-dispute view systematically understated counts.
-- Recompute distinct_reporters with the SAME composite identity the hide rule uses.
-- (Read-only, staff-gated; no security change.)
-- =====================================================================

create or replace function public.admin_duel_password_review(p_limit int default 60)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_ws date := date_trunc('week', now())::date; v_pw text; v_out jsonb;
begin
  perform _require_staff();
  select password into v_pw from weekly_passwords where week_start = v_ws;

  select jsonb_build_object(
    'week_start', v_ws,
    'password', v_pw,         -- null if the week's row hasn't been minted yet (first read mints it in the app)
    'quorum', 5,
    'flagged', coalesce((
      select jsonb_agg(to_jsonb(q)) from (
        select d.id as duel_id,
               (cc.first_name || ' ' || cc.last_name) as challenger,
               (oc.first_name || ' ' || oc.last_name) as opponent,
               r.cnt as reports, r.distinct_cnt as distinct_reporters,
               (r.distinct_cnt >= 5) as hidden,
               d.moderation_status, d.status
        from (
          select duel_id,
                 count(*) cnt,
                 -- match nmao.maybe_hide_reported_duel: competitors AND voters
                 -- are each a distinct identity.
                 count(distinct case
                         when reporter_competitor_id is not null then 'c:' || reporter_competitor_id::text
                         else 'v:' || reporter_voter_id::text end) distinct_cnt
          from duel_reports where reason = 'wrong_password' group by duel_id
        ) r
        join duels d        on d.id = r.duel_id
        join competitors cc on cc.id = d.challenger_id
        join competitors oc on oc.id = d.opponent_id
        order by r.distinct_cnt desc, r.cnt desc
        limit greatest(1, least(200, coalesce(p_limit, 60)))
      ) q
    ), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;
revoke all on function public.admin_duel_password_review(int) from public, anon;
grant execute on function public.admin_duel_password_review(int) to authenticated;
