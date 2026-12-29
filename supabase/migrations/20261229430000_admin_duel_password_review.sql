-- =====================================================================
-- Dueliverse MC — weekly password operator view.
-- Surfaces the current week's say-on-camera password and the duels carrying
-- wrong_password reports (which hide a duel only once 5 DISTINCT reporters agree,
-- per report_duel v2). Lets an operator see the phrase and triage password
-- disputes. Read-only; staff-gated.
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
        from (select duel_id, count(*) cnt, count(distinct reporter_competitor_id) distinct_cnt
              from duel_reports where reason = 'wrong_password' group by duel_id) r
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
