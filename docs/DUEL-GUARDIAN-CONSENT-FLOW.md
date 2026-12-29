# NMAO Duel — guardian consent-link flow

**Status:** design spec, 2026-12-08. Implements the consent *mechanics* for `DUEL-CONSENT-MODERATION-MODEL.md` — specifically how a guardian who is **not sitting in the app** grants (and later revokes) the gate-ladder consents for a child, out of band, via a link. Backend: Tournament Supabase `oxzuavpyoetchwebdejp`. Reuses the real patterns already shipped in Compete (see §9).

> Companion docs: `DUEL-CONSENT-MODERATION-MODEL.md` (the *what* and *why* — three consents, gate ladder, VPC methods), `DUEL-STANDALONE-SPEC.md` (the product). This doc is the *how* for the link flow. **[COUNSEL]** markers = lawyer questions, not settled answers.

---

## 1. Two consent paths (and why the link path exists)

There are two ways a guardian's consent gets recorded. Build both; they write the **same `consents` rows**.

- **Path A — in-app (guardian present).** The signed-in guardian registers/manages the child themselves. This already exists: `onboard-competitor` derives the guardian from the JWT, upserts `guardian_competitors`, and inserts `consents` rows (`competitor_id, guardian_id, type, agreed_at, ip`), enforcing a server-side `REQUIRED_CONSENTS` set. Duel extends the required set and the gate ladder, but the mechanism is done.
- **Path B — the consent LINK (guardian absent).** The common viral case: a **kid** wants in, or a **school** onboards a family, but the person who can legally consent isn't holding the phone. We send the *guardian* a link, they approve out of band, and only then does the child advance past the data gate. **This document is Path B.**

Path B is what makes a free, kid-driven, viral product COPPA-survivable: the child can sign up and *wait at the gate*, but cannot become public until the guardian completes the link. Nothing about a minor is disclosed publicly before that.

---

## 2. Actors & where they land

- **Initiator:** the child account (self-serve "ask a parent") **or** a school/instructor onboarding a family (courier role — `DUEL-CONSENT-MODERATION-MODEL.md` §6C).
- **Recipient:** the **guardian**, by email and/or SMS (contact captured at initiation; stored on `guardians`).
- **Landing surface:** a **web consent page** — recommend web regardless of the app's eventual client platform, because it must open from any email/SMS on any device with **no app install**. Domain is OPEN (§11): `consent.nmao.us` vs a path on the consumer brand's domain. Web-first also matches the main spec's viral-loop recommendation.

The child never receives or completes the link. The link is addressed to the guardian contact only.

---

## 3. The gate ladder this flow satisfies

From the model doc §5. A single guardian session can grant one or more gates; each becomes its own auditable `consents` row.

```
Gate 1  DATA (COPPA VPC)      → the verified-consent step (§5 method)
Gate 2  DUELING               → dueling_enabled (child may create/receive duels, still private)
Gate 3  PUBLIC                → child's video enters the public vote feed
Gate 4  COMMERCIAL            → child's content may appear in sponsor-adjacent surfaces
```

Gate 1 is the hard legal gate and requires a **verified** method (§5). Gates 2–4 are additional permissions the guardian toggles in the same session; they are consent *scope*, recorded as rows, but ride on the Gate-1 verification. **[COUNSEL]** confirm Gates 3/4 can be granted in the same verified session or must be re-verified.

---

## 4. End-to-end sequence

```
CHILD or SCHOOL                 BACKEND (EFs + DB)                 GUARDIAN
──────────────                  ──────────────────                 ────────
 1. "Ask my parent"      ──►   send-consent-link
    (enter guardian               • validate initiator + child
     email/phone,                  • upsert guardian contact (no auth yet)
     requested gates)              • create consent_requests row
                                   • opaque token → store token_hash
                                   • email/SMS the link ──────────────►  2. receives link
                                                                            consent.nmao.us/c?token=…
 3. child sees "waiting          get-consent-request (read-only)   ◄── 4. opens link
    on your parent"                • token_hash lookup, not burned      page fetches request
    (polls request status)        • returns child display (masked),     (shows child first name +
                                     school, requested gates,            last initial, school,
                                     agreement version/copy              plain-language release)
                                                                     5. chooses VPC method:
                                                                        (A) e-sign release  OR
                                                                        (B) $0 card verify
                                 submit-consent          ◄───────────── 6. completes method
                                   • re-verify token (single-use)        + toggles Gate 3/4
                                   • verify the method (A sig / B
                                     Stripe SetupIntent succeeded)
                                   • ensure/link guardian record
                                   • write consents rows (Gate 1..n)
                                   • flip dueling_enabled per gates
                                   • burn token (status=completed)
                                   • notify initiator
 7. child advances       ◄───   (realtime / poll) ─────────────────►  7. "You're all set" page
    past the granted gates                                              + how to revoke later
```

---

## 5. The verification step (how Gate 1 is actually met)

The guardian picks one method on the consent page. Both produce a strong, auditable VPC for a **free** product (the model doc §6 explains why the old payment method is gone).

**Method A — e-signed release (primary, $0, global).**
- The page shows the plain-language media/publicity release (versioned copy, `agreement_version`), the guardian types their legal name, checks "I am the parent/legal guardian of this child and I agree," and submits.
- Recorded like `social_promotion_accept` already records school consent: `accepted_by_name`, `ip`, `agreed_at`, `agreement_version`, plus the token reference.
- `consents` row: `method='esign_release'`, `reference` = the `consent_requests.id` (or an e-sign envelope id if a heavier e-sign vendor is adopted later).
- **[COUNSEL]** confirm a typed e-signature + recorded identity satisfies VPC for **public disclosure** in target states; if not, escalate to Method B or a heavier method.

**Method B — $0 card verification (fallback, reuses Stripe).**
- Uses a **Stripe SetupIntent** (validate/authorize an adult card, **no charge, no product sold**) — not a PaymentIntent. This is the cleanest "verify an adult payment instrument" that produces a durable reference without taking money.
- On `setup_intent.succeeded` (via the existing `stripe-webhook` plumbing or a direct confirm in `submit-consent`), write `consents` row: `method='card_auth_zero'`, `reference` = the SetupIntent id.
- Reuses almost everything from the Compete payment-VPC path (`20260916140000_coppa_vpc_audit.sql`), minus the charge.
- **Guardrail:** the UI must never read as paying for a free product (`[[tournament-pricing-model]]`). Copy: *"We verify a parent's card to confirm you're an adult. You will not be charged."* **[COUNSEL]** confirm $0 SetupIntent qualifies as the monetary-transaction VPC method.

**School-assisted (courier only).** A school can *initiate* Path B for a family, but the link still goes to the guardian, and Gate 1 is still met by A or B by the guardian. The school does not substitute for guardian consent (model doc §6C).

---

## 6. Data model (additive)

Builds on the model doc §7. All changes additive — Compete's existing payment-VPC trail is untouched.

**New table — the pending request:**
```sql
create table if not exists public.consent_requests (
  id              uuid primary key default gen_random_uuid(),
  competitor_id   uuid not null references public.competitors(id) on delete cascade,
  guardian_email  text,
  guardian_phone  text,
  gates           text[] not null default '{data,dueling}',   -- which gates this link grants
  token_hash      text not null,                               -- sha-256 of the opaque token; raw token only in the link
  status          text not null default 'pending'
                    check (status in ('pending','completed','expired','revoked')),
  method          text,                                        -- esign_release | card_auth_zero (set on completion)
  reference       text,                                        -- sig id / SetupIntent id
  initiated_by    text not null default 'child'                -- child | school | staff
                    check (initiated_by in ('child','school','staff')),
  agreement_version text,
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default (now() + interval '14 days'),
  completed_at    timestamptz
);
create index if not exists idx_consent_requests_competitor on public.consent_requests(competitor_id);
create unique index if not exists uq_consent_requests_token on public.consent_requests(token_hash);
alter table public.consent_requests enable row level security;
-- No anon/authenticated policies: all access is via the three service-definer EFs.
revoke all on public.consent_requests from anon, authenticated;
```

**Extend `consents`** (per model doc §7): add `method='esign_release'` / `'card_auth_zero'` to the method vocabulary, the new types (`duel_public_display`, `duel_commercial_use`), a nullable `revoked_at` (null = active), and a unique index per `(competitor_id, type)`.

**Gate-state helper** (single source of truth for client + `request_duel`):
```sql
create or replace function nmao.duel_gate_state(p_competitor_id uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'data',       exists(select 1 from consents c where c.competitor_id=p_competitor_id
                          and c.type in ('coppa_media','coppa_vpc_payment') and c.revoked_at is null),
    'dueling',    coalesce((select dueling_enabled from competitors where id=p_competitor_id), false),
    'public',     exists(select 1 from consents c where c.competitor_id=p_competitor_id
                          and c.type='duel_public_display' and c.revoked_at is null),
    'commercial', exists(select 1 from consents c where c.competitor_id=p_competitor_id
                          and c.type='duel_commercial_use' and c.revoked_at is null)
  );
$$;
```
`request_duel` already checks consent + `dueling_enabled`; extend it to require the `data` + `dueling` gates from this helper, and the vote-feed insert path to require `public`.

---

## 7. Edge functions (three, mirroring existing EF conventions)

All three follow the house pattern: `createClient` with service role, CORS preamble, `json()` helper, scanner-safe token.

**`send-consent-link`** — *Verify JWT: ON for child-initiated; service-role for school/staff.*
- Input: `{ competitor_id, guardian_email?, guardian_phone?, gates[] }`.
- Auth: child-initiated must prove the caller owns/links to that competitor (guardian-less child accounts link via the initiating session); school/staff mode gated by service-role key (like `send-school-setup-link`).
- Does: upsert the guardian contact (no auth account required yet), create a `consent_requests` row, generate an **opaque random token** (store only its `token_hash`), send the link by Resend email and/or SMS. Returns generic `{ ok }` (never leak whether a child/guardian exists).
- Link: `${CONSENT_URL}/c?token=<raw>` — raw token only in the delivered link, never stored.

**`get-consent-request`** — *Verify JWT: OFF (public page fetch). Read-only, does NOT burn the token.*
- Input: `{ token }`. Looks up by `token_hash`; rejects if `expired`/`completed`/`revoked`.
- Returns the **masked** child display (`nmao.display_name` → first name + last initial), school name, the requested gates, and the versioned release copy. No surname, no DOB, no contact info echoed back. Safe for an email scanner to hit (it only reads).

**`submit-consent`** — *Verify JWT: OFF. Single-use burn happens here.*
- Input: `{ token, method, legal_name?, setup_intent_id?, grant: {public?, commercial?} }`.
- Re-validates the token (must still be `pending` + unexpired), verifies the chosen method (A: name + agreement present; B: confirm the SetupIntent succeeded via Stripe), then atomically: ensure/link the guardian record + `guardian_competitors`, insert `consents` rows for each granted gate (`method`, `reference`, `ip`, `agreed_at`, `agreement_version`), flip `competitors.dueling_enabled` if the dueling gate is granted, set `consent_requests.status='completed'` + `completed_at` (burns the token), and best-effort notify the initiator.
- Idempotent on the token: a second submit on a completed token returns the same success, never double-writes (unique-per-type index backstops it).

---

## 8. Screens (web consent page)

Minimal, mobile-first, no account required to view.

1. **Open** → `/c?token=…` → page calls `get-consent-request`. If invalid/expired: a friendly "this link has expired — ask your child to send a new one" with no data leak.
2. **Review** → "Your child **Mia T.** at **Summit Martial Arts** wants to duel on NMAO." Plain-language explanation of what dueling is, what's public, and the safety architecture (no messaging, no full names, masked, moderated). Shows exactly which gates are being requested.
3. **Choose method** → two clear buttons: **"Sign to approve"** (Method A) or **"Verify with a card — free, no charge"** (Method B).
   - A: show the versioned release, type legal name, check the guardian box, submit.
   - B: Stripe Element collects the card for a $0 SetupIntent; copy states plainly no charge.
4. **Scope toggles** (in the same step): "Let others watch and vote on Mia's duels" (Gate 3) and, if present, "Allow Mia's clips in sponsor-supported highlights" (Gate 4) — each an explicit, separately-labeled toggle, **off by default**.
5. **Done** → "You're all set. You can change or withdraw this anytime." + a permanent **manage/revoke** link (and how to reach support@nmao.us). The child's app advances (realtime or poll).

Copy rules: no dark patterns, high-privacy defaults, every public/commercial scope opt-in and separately described (age-appropriate-design posture, model doc §4).

---

## 9. What this reuses (don't rebuild)

- **Scanner-safe tokened links + Resend email** — exact pattern from `send-school-setup-link` (opaque token in the URL, verified server-side, single-use, generic responses that never reveal existence).
- **Consent-row shape + server-enforced required set** — from `onboard-competitor` (`competitor_id, guardian_id, type, agreed_at, ip`; `REQUIRED_CONSENTS` gate).
- **Recorded-signature consent pattern** — from `social_promotion_accept` (`accepted_by_name`, `accepted_ip`, `agreement_version`, versioned agreement).
- **Guardian model** — `guardians` + `guardian_competitors` (upsert on conflict), guardian may exist with no auth account until/unless they sign in.
- **Stripe plumbing** — `stripe-webhook`, Stripe clients already wired; SetupIntent is a thin add.
- **Name masking** — `nmao.display_name` so the consent page and everything downstream show first name + last initial only.
- **Deletion/retention + revoke downstream** — `retention_purge`, `withdraw_my_duel`; revoking Gate 3 pulls live duels, revoking Gate 1 triggers deletion (model doc §9).

New code is small: `consent_requests` table + 3 EFs + the gate helper + the web consent page + SMS (new channel; email exists).

---

## 10. Revocation & re-send

- **Revoke** (the permanent manage link, or in-app for a signed-in guardian): set `consents.revoked_at`; cascade per model doc §5 (Gate 3 → `withdraw_my_duel` the child's live duels + drop from feed and any sponsor surface; Gate 1 → deletion path). A revoke is itself an audit row, never a hard delete of the grant history.
- **Expiry / resend:** `consent_requests.expires_at` default 14 days; a lapsed link is `expired`. The child can trigger a fresh `send-consent-link` (new token, old one stays dead). Single active pending request per (competitor, gate-set) — re-sending supersedes the prior token.
- **Wrong recipient safety:** because the link grants real permissions, the page must restate the child's masked identity + school so a mis-sent link is obvious and abandonable; no gate is granted until a method is completed.

---

## 11. Open decisions

**For Brad:**
1. **Consent domain** — `consent.nmao.us` vs a path on the consumer brand's domain (ties to the main spec's brand decision).
2. **SMS at launch** — email-only v1 (email channel already exists) vs add SMS immediately (guardians respond faster to SMS; adds a provider).
3. **Default requested gates** — does "ask my parent" request Gate 3 (public) up front, or only data+dueling, leaving public as a deliberate second toggle?
4. **Request TTL** — 14 days (draft) vs shorter.

**For counsel [COUNSEL]:**
- Does typed e-signature (Method A) satisfy VPC for **public disclosure** in target states, or is Method B / a heavier method required?
- Does a $0 Stripe SetupIntent qualify as the monetary-transaction VPC method?
- Can Gates 3/4 be granted in the same verified session as Gate 1, or must public/commercial scope be separately re-verified?
- Minimum recorded fields for a defensible VPC artifact (name, IP, timestamp, agreement version, method reference — enough? more?).

---

## 12. Related

Docs: `DUEL-CONSENT-MODERATION-MODEL.md` (parent), `DUEL-STANDALONE-SPEC.md`.
Code reused: `supabase/functions/send-school-setup-link/index.ts` (tokened link + Resend), `onboard-competitor/index.ts` (consent rows + required set), `20260928150000_social_promotion_consent.sql` (recorded-signature pattern), `20260916140000_coppa_vpc_audit.sql` (payment-VPC we adapt to $0), `20260818000000_private_display_names.sql` (masking), `stripe-webhook/index.ts` (SetupIntent). New: `consent_requests` + EFs `send-consent-link` / `get-consent-request` / `submit-consent` + `nmao.duel_gate_state`.
Memory: `[[duel-consent-moderation-model]]`, `[[duel-standalone-spec]]`, `[[portal-setup-link-flow]]` / `[[welcome-setup-link-fix]]` (setup-link mechanics), `[[tournament-pricing-model]]` (never read as a charge), `[[nmao-product-separation]]` (additive only).
```
