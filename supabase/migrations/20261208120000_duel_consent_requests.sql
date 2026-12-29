-- =====================================================================
-- SCAFFOLD (pending COUNSEL sign-off) — Duel guardian consent-LINK flow.
-- Design: docs/DUEL-GUARDIAN-CONSENT-FLOW.md (+ DUEL-CONSENT-MODERATION-MODEL.md).
--
-- Additive ONLY. Compete's existing payment-VPC trail (20260916140000) and the
-- live matchmaking-queue request_duel (20261018140000) are UNTOUCHED. This file
-- adds: (1) new consent types/method vocabulary + revocation, (2) the
-- consent_requests table that backs the tokened link, (3) nmao.duel_gate_state()
-- as the single source of truth for the gate ladder.
--
-- What this file deliberately does NOT do (see §A at the bottom):
--   * It does not re-define request_duel (would revert the queue logic). The
--     gate-tightening is specified as a TODO to fold into the LIVE request_duel.
--   * It grants no consent by itself — the EFs do that, and they are env-gated
--     off (DUEL_CONSENT_ENABLED) until counsel approves the VPC method.
-- =====================================================================

begin;

-- ---------------------------------------------------------------------
-- 1) consents: new types + method vocabulary + revocation.
--    (method/reference columns already exist from 20260916140000.)
-- ---------------------------------------------------------------------
alter table public.consents
  add column if not exists revoked_at timestamptz,
  add column if not exists agreement_version text;

alter table public.consents drop constraint if exists consents_type_check;
alter table public.consents add constraint consents_type_check
  check (type = any (array[
    'coppa_media','participation_waiver','media_release','rules','terms',
    'coppa_vpc_payment',
    -- NEW (Duel gate ladder):
    'duel_public_display',   -- Gate 3: child's video may enter the public vote feed
    'duel_commercial_use'    -- Gate 4: child's content may appear in sponsor surfaces
  ]));

-- One ACTIVE row per (competitor, type) for the new Duel gates, so a re-grant
-- after revoke is allowed (revoked rows stay as audit history). Scoped to the
-- new types only — existing types may hold legitimate historical duplicates.
create unique index if not exists uq_consents_active_public_display
  on public.consents (competitor_id)
  where type = 'duel_public_display' and revoked_at is null;
create unique index if not exists uq_consents_active_commercial_use
  on public.consents (competitor_id)
  where type = 'duel_commercial_use' and revoked_at is null;

-- NOTE: method vocabulary is enforced in the EF, not a DB check, so Compete's
-- existing 'monetary_transaction' rows remain valid. New Duel methods:
--   'esign_release'   — typed-signature release (Method A)
--   'card_auth_zero'  — $0 Stripe SetupIntent, adult-card verification (Method B)

-- ---------------------------------------------------------------------
-- 2) consent_requests — the pending tokened request behind the link.
--    All access is via the three service-definer EFs; no anon/authenticated
--    policies (RLS on + no policy = deny-all to those roles).
-- ---------------------------------------------------------------------
create table if not exists public.consent_requests (
  id                uuid primary key default gen_random_uuid(),
  competitor_id     uuid not null references public.competitors(id) on delete cascade,
  guardian_email    text,
  guardian_phone    text,
  gates             text[] not null default array['data','dueling']::text[],
  token_hash        text not null,                 -- sha-256 hex of the opaque token; raw token lives ONLY in the link
  status            text not null default 'pending'
                      check (status in ('pending','completed','expired','revoked')),
  method            text,                          -- set on completion: esign_release | card_auth_zero
  reference         text,                          -- signature id / SetupIntent id
  initiated_by      text not null default 'child'
                      check (initiated_by in ('child','school','staff')),
  agreement_version text,
  ip                text,
  created_at        timestamptz not null default now(),
  expires_at        timestamptz not null default (now() + interval '14 days'),
  completed_at      timestamptz,
  constraint consent_requests_contact_present
    check (guardian_email is not null or guardian_phone is not null)
);

create index if not exists idx_consent_requests_competitor on public.consent_requests(competitor_id);
create index if not exists idx_consent_requests_status     on public.consent_requests(status);
create unique index if not exists uq_consent_requests_token on public.consent_requests(token_hash);

alter table public.consent_requests enable row level security;
revoke all on public.consent_requests from anon, authenticated;
-- (service_role bypasses RLS; the EFs use the service key.)

-- ---------------------------------------------------------------------
-- 3) nmao.duel_gate_state — single source of truth for the gate ladder.
--    Read by the client, by request_duel (TODO §A), and by the public-feed
--    insert path. Returns booleans only; never leaks raw consent rows.
-- ---------------------------------------------------------------------
create or replace function nmao.duel_gate_state(p_competitor_id uuid)
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'data', exists (
        select 1 from public.consents c
        where c.competitor_id = p_competitor_id
          and c.type in ('coppa_media','coppa_vpc_payment','media_release')
          and c.revoked_at is null),
    'dueling', coalesce(
        (select dueling_enabled from public.competitors where id = p_competitor_id), false),
    'public', exists (
        select 1 from public.consents c
        where c.competitor_id = p_competitor_id
          and c.type = 'duel_public_display'
          and c.revoked_at is null),
    'commercial', exists (
        select 1 from public.consents c
        where c.competitor_id = p_competitor_id
          and c.type = 'duel_commercial_use'
          and c.revoked_at is null)
  );
$$;
revoke all on function nmao.duel_gate_state(uuid) from public, anon;
grant execute on function nmao.duel_gate_state(uuid) to authenticated, service_role;

commit;

-- =====================================================================
-- §A  TODO — fold into the LIVE request_duel (20261018140000 queue version),
--     DO NOT recreate request_duel here or the matchmaking queue reverts.
--     Pending counsel sign-off, tighten the existing minor-consent check from
--     "any consents row exists" to the explicit gate:
--
--       if not coalesce(ch.is_test,false)
--          and extract(year from age(ch.dob)) < 18
--          and not (nmao.duel_gate_state(ch.id)->>'data')::boolean then
--         raise exception 'Guardian consent is required before this competitor can duel.'
--           using errcode = 'P0001';
--       end if;
--
--     Separately, the PUBLIC-feed entry path (duel moves to status='voting')
--     must require (duel_gate_state(id)->>'public')::boolean for each minor
--     participant before their video is shown to voters.
-- =====================================================================
