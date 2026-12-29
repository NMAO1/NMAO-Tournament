# Duel — age-tier consent gate: BUILD-SPEC (migration plan)

**Status:** spec for Brad to review and turn into a migration. 2026-12-28.
**Project:** Tournament Supabase `oxzuavpyoetchwebdejp` (shared `competitors` / `consents` with Compete — **additive only**).
**Companion docs:** `DUEL-CONSENT-MODERATION-MODEL.md` §5 (gate ladder), §6a (age-tier split, DECIDED), §7 (data model); `DUEL-GUARDIAN-CONSENT-FLOW.md`.
**Scope:** (1) fix the `duel_gate_state` 404 (schema-mismatch bug); (2) make the gate tier-aware (`under_13` / `teen` / `adult`).

> This does **not** enable the consent flow. The consent-collecting EFs stay env-gated OFF (`DUEL_CONSENT_ENABLED`) until counsel signs off. This spec only tightens the DB gate logic and exposes the RPC the client already calls. Everything here is `create or replace` / `if not exists` / idempotent re-runnable (see §6).

---

## 0. What I inspected live (authoritative — pg_get_functiondef on `oxzuavpyoetchwebdejp`)

Confirmed signatures (`pg_proc`):

| schema | function | args | returns |
|---|---|---|---|
| `nmao` | `duel_gate_state` | `p_competitor_id uuid` | `jsonb` |
| `nmao` | `age_bracket_of` | `p_dob date` | `text` |
| `public` | `request_duel` | `p_competitor_id uuid, p_event text` | `uuid` |

- **`public.duel_gate_state` does NOT exist** (`select count(*) … pronamespace='public'` → `0`). This is the whole bug (§1).
- **`nmao.minor_tier` does NOT exist** yet (to be created, §2a).

### 0.1 Live `nmao.duel_gate_state(uuid)` body — confirmed

```sql
CREATE OR REPLACE FUNCTION nmao.duel_gate_state(p_competitor_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'data', exists ( select 1 from public.consents c
        where c.competitor_id = p_competitor_id
          and c.type in ('coppa_media','coppa_vpc_payment','media_release')
          and c.revoked_at is null),
    'dueling', coalesce(
        (select dueling_enabled from public.competitors where id = p_competitor_id), false),
    'public', exists ( select 1 from public.consents c
        where c.competitor_id = p_competitor_id
          and c.type = 'duel_public_display' and c.revoked_at is null),
    'commercial', exists ( select 1 from public.consents c
        where c.competitor_id = p_competitor_id
          and c.type = 'duel_commercial_use' and c.revoked_at is null)
  );
$function$
```

Grants (live): `revoke all … from public, anon;  grant execute … to authenticated, service_role;`
Matches migration `20261208120000_duel_consent_requests.sql` exactly. **It lives in `nmao`, not `public`.**

### 0.2 Live `public.request_duel(uuid,text)` — the minor gate (confirmed, verbatim)

The relevant block (last redefined by `20261018140000_dueling_matchmaking_queue.sql`):

```sql
  -- COPPA: a real minor must have guardian consent on file before dueling.
  if not coalesce(ch.is_test, false)
     and extract(year from age(ch.dob)) < 18
     and not exists (select 1 from consents cn where cn.competitor_id = ch.id) then
    raise exception 'Guardian consent is required before this competitor can duel.' using errcode = 'P0001';
  end if;
```

And the **same flat check is repeated inside the opponent-matching filter** (easy to miss — both must change together):

```sql
    and (coalesce(op.is_test, false)
         or extract(year from age(op.dob)) >= 18
         or exists (select 1 from consents cn where cn.competitor_id = op.id))
```

**Is the current gate what the doc assumes?** Yes — the doc (§6a, and §A of `20261208120000`) describes it as a flat `age < 18` + "any consents row exists". That is literally what runs. Two things worth flagging that are *looser* than even `duel_gate_state(...)->>'data'`:
  1. It matches **any** `consents` row, including rows of type `terms` / `rules` / `participation_waiver` — not just the data-consent types.
  2. It ignores `revoked_at` — a **revoked** consent still satisfies the current check.
Both are extra reasons to replace the flat check with the tier-aware one below.

### 0.3 Live `nmao.age_bracket_of(date)` — confirmed (reference only; NOT reused for tiers)

```sql
CREATE OR REPLACE FUNCTION nmao.age_bracket_of(p_dob date) RETURNS text
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  select ab.code from age_brackets ab
  where date_part('year', age(p_dob)) >= ab.min_age
    and (ab.max_age is null or date_part('year', age(p_dob)) <= ab.max_age)
  order by ab.min_age desc limit 1
$function$
```

`age_bracket_of` returns a **matchmaking** bracket code (data-driven from `age_brackets`), which does not map cleanly to the legal `under_13 / teen / adult` split. The tier helper (§2a) therefore uses the **same `extract(year from age(dob))` arithmetic `request_duel` already uses** rather than piggy-backing on `age_bracket_of`, so the legal tiers are explicit and decoupled from the matchmaking table. (`age(dob)` depends on `current_date`, so the helper is `STABLE`, not `IMMUTABLE` — matching `age_bracket_of`.)

---

## 1. BUG FIX — `public.duel_gate_state` wrapper (the 404)

**Root cause:** `duel/lib/gates.ts` and `app/lib/consent.ts` both call `supabase.rpc("duel_gate_state", { p_competitor_id })`. PostgREST only exposes the `public` schema, but the function is `nmao.duel_gate_state(...)` → **404 (function not found) over PostgREST**. It is *not* a permission problem (`authenticated` already holds `execute` on the `nmao` fn); it is a schema-exposure problem. Fix = a thin `public` wrapper with the exact signature `(p_competitor_id uuid)` the client sends.

```sql
-- Thin PostgREST-facing wrapper so the client's rpc("duel_gate_state", {p_competitor_id})
-- resolves. Delegates to the nmao source of truth (schema-qualified, so search_path
-- needs only public). SECURITY INVOKER: the caller runs as `authenticated`, which already
-- holds execute on nmao.duel_gate_state — least privilege, no stacked definer rights.
create or replace function public.duel_gate_state(p_competitor_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select nmao.duel_gate_state(p_competitor_id);
$$;

revoke all on function public.duel_gate_state(uuid) from public, anon;
grant execute on function public.duel_gate_state(uuid) to authenticated, service_role;
```

Notes:
- **Signature must be exactly `(p_competitor_id uuid)`** — supabase-js sends the named arg `p_competitor_id`; a positional/renamed param will 404 again.
- **INVOKER vs DEFINER:** invoker is recommended (least privilege; the inner fn is already definer and granted to `authenticated`). If you'd rather the wrapper survive a future revoke of `authenticated`'s execute on the `nmao` fn, make it `security definer` (owned by the migration/`postgres` role) and keep `set search_path = public` — functionally identical for the client today.
- Shape returned is unchanged (`{data,dueling,public,commercial}`) **plus** the new `tier` key added in §2c — the client's `DuelGates` type ignores extra keys, so the wrapper is safe to ship before the client is updated.

---

## 2. TIER-AWARENESS

### 2a. Helper — `nmao.minor_tier(dob date) → 'under_13' | 'teen' | 'adult'`

```sql
create or replace function nmao.minor_tier(p_dob date)
returns text
language sql
stable                              -- age(dob) reads current_date → STABLE, not IMMUTABLE
set search_path = public
as $$
  select case
    when p_dob is null then 'under_13'                              -- fail-safe: unknown DOB = strictest gate
    when extract(year from age(p_dob)) < 13 then 'under_13'
    when extract(year from age(p_dob)) < 18 then 'teen'
    else 'adult'
  end;
$$;

revoke all on function nmao.minor_tier(date) from public, anon;
grant execute on function nmao.minor_tier(date) to authenticated, service_role;
```

- Uses the identical `extract(year from age(...))` arithmetic already in `request_duel`, so tier boundaries and the existing `<18` check never disagree.
- `competitors.dob` is `NOT NULL`, so the null branch is defensive only; it fails **safe** (treat unknown as under-13 = strictest). Flag if you'd rather it raise.

### 2b. `request_duel` — branch by tier (drop-in replacement)

Replace the single `-- COPPA: a real minor …` block in the live `public.request_duel` (§0.2) with:

```sql
  -- Tier-aware guardian-consent gate (DUEL-CONSENT-MODERATION-MODEL §6a).
  -- under_13 = strict COPPA VPC (strong method); teen = lighter guardian consent; adult = none.
  if not coalesce(ch.is_test, false) then
    case nmao.minor_tier(ch.dob)
      when 'under_13' then
        -- Strict: a non-revoked DATA consent row recorded via a STRONG VPC method.
        if not exists (
          select 1 from consents cn
          where cn.competitor_id = ch.id
            and cn.type in ('coppa_media','coppa_vpc_payment','media_release')
            and cn.revoked_at is null
            and cn.method in ('card_auth_zero','monetary_transaction','esign_release')
        ) then
          raise exception 'Verifiable parental consent is required before an under-13 competitor can duel.'
            using errcode = 'P0001';
        end if;
      when 'teen' then
        -- Lighter: any non-revoked DATA consent row (the data gate). The teen method
        -- menu is restricted upstream in send-consent-link (no card step).
        if not (nmao.duel_gate_state(ch.id)->>'data')::boolean then
          raise exception 'Guardian consent is required before this competitor can duel.'
            using errcode = 'P0001';
        end if;
      else
        null;  -- adult: self-consenting
    end case;
  end if;
```

**And** tighten the opponent-match filter (same file, the `and (coalesce(op.is_test,false) or … exists(consents))` clause) so a matched opponent also clears their own tier. Simplest correct form reusing the helper + gate state:

```sql
    and ( coalesce(op.is_test, false)
          or nmao.minor_tier(op.dob) = 'adult'
          or ( nmao.minor_tier(op.dob) = 'teen'
               and (nmao.duel_gate_state(op.id)->>'data')::boolean )
          or ( nmao.minor_tier(op.dob) = 'under_13'
               and exists (select 1 from consents cn
                     where cn.competitor_id = op.id
                       and cn.type in ('coppa_media','coppa_vpc_payment','media_release')
                       and cn.revoked_at is null
                       and cn.method in ('card_auth_zero','monetary_transaction','esign_release')) ) )
```

> **Rebuild caution:** do NOT hand-write a fresh `request_duel`. Pull the live body (§0.2 is the authoritative source; re-dump with `pg_get_functiondef('public.request_duel(uuid,text)'::regprocedure)` at migration time in case it moved), swap only these two blocks, and re-`create or replace` the whole function so the matchmaking-queue logic (`20261018140000`) is preserved verbatim. The `20261208120000 §A` TODO explicitly warns against recreating it from scratch.

#### ⚠️ Uncertainty to resolve before this is truly tier-enforcing (IMPORTANT)

The `under_13` branch above distinguishes tiers by **`consents.method`** (strong set) vs the teen branch (any method). This is only meaningful if the **teen** consent path records a method that is **NOT** in the strong set. Per §6a, both tiers may use e-sign (`esign_release`), so if the teen flow also writes `method='esign_release'`, a teen row would satisfy the `under_13` strong-method check and the tiers collapse. Two ways to make the DB branch genuinely enforce the split (pick one, with counsel):

- **Recommended — add a teen-specific method value.** Have `submit-consent` record the teen path as `method='guardian_assent'` (new, additive, EF-enforced — no DB check needed; the `consents.method` vocabulary is deliberately not a DB constraint, see `20261208120000` lines 48-51). Then `under_13` requires `method ∈ {card_auth_zero, monetary_transaction, esign_release}` and `teen` requires any non-revoked data row — a teen (`guardian_assent`) correctly fails the under-13 bar, while a stronger under-13 row still clears the looser teen bar. This is the cleanest and keeps tier enforcement honest at the DB.
- **Fallback — gate parity + upstream enforcement.** Make **both** minor branches require only `(duel_gate_state(id)->>'data')::boolean`, and rely entirely on the consent EFs to never mint a data-consent row for an under-13 unless a strong method succeeded. Simpler SQL, but the DB no longer defends the tier split on its own.

I recommend the first. Either way the *method vocabulary itself is not a DB constraint today*, so no destructive enum change is needed — this is an EF-side convention plus the `request_duel` read above.

### 2c. `duel_gate_state` — expose the tier

Add a `tier` key to the `nmao` source of truth (additive; recreate with all existing keys unchanged) so the client can render the right consent path (teen flow hides the card step; under-13 shows the strong VPC path):

```sql
create or replace function nmao.duel_gate_state(p_competitor_id uuid)
returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'data', exists ( select 1 from public.consents c
        where c.competitor_id = p_competitor_id
          and c.type in ('coppa_media','coppa_vpc_payment','media_release')
          and c.revoked_at is null),
    'dueling', coalesce(
        (select dueling_enabled from public.competitors where id = p_competitor_id), false),
    'public', exists ( select 1 from public.consents c
        where c.competitor_id = p_competitor_id
          and c.type = 'duel_public_display' and c.revoked_at is null),
    'commercial', exists ( select 1 from public.consents c
        where c.competitor_id = p_competitor_id
          and c.type = 'duel_commercial_use' and c.revoked_at is null),
    -- NEW: legal tier so the client picks the right consent path.
    'tier', nmao.minor_tier((select dob from public.competitors where id = p_competitor_id))
  );
$$;
-- grants unchanged (idempotent re-assert):
revoke all on function nmao.duel_gate_state(uuid) from public, anon;
grant execute on function nmao.duel_gate_state(uuid) to authenticated, service_role;
```

The `public.duel_gate_state` wrapper (§1) delegates to this, so it returns `tier` automatically — no second edit.

**Client follow-up (separate, non-DB):** extend the `DuelGates` type in `duel/lib/gates.ts` and `app/lib/consent.ts` to `{ data; dueling; public; commercial; tier: 'under_13'|'teen'|'adult' }`, and in the fail-safe default return `tier: 'under_13'` (strictest). Optional tidy: both client comments cite a migration id (`20261228120200` in gates.ts, `20261208120000` in consent.ts) — the real one is `20261208120000`.

---

## 3. Grants (summary)

| object | revoke | grant execute |
|---|---|---|
| `public.duel_gate_state(uuid)` | `public, anon` | `authenticated, service_role` |
| `nmao.minor_tier(date)` | `public, anon` | `authenticated, service_role` |
| `nmao.duel_gate_state(uuid)` | `public, anon` (re-assert) | `authenticated, service_role` (re-assert) |

`request_duel` keeps its existing grants (it is already `public` + callable; no grant change needed on re-create).

---

## 4. Ordering within the migration

1. `create or replace function nmao.minor_tier(date)` (+ grants) — must exist before the others reference it.
2. `create or replace function nmao.duel_gate_state(uuid)` with the `tier` key (+ grants).
3. `create or replace function public.duel_gate_state(uuid)` wrapper (+ grants).
4. `create or replace function public.request_duel(uuid,text)` — full live body with the two blocks swapped.
5. `notify pgrst, 'reload schema';` — force PostgREST to pick up the new `public.duel_gate_state` immediately (a `supabase db push` normally triggers a reload, but this makes it deterministic).

Wrap in a single `begin; … commit;`.

---

## 5. Does NOT enable the flow / safety

- No consent is granted by this migration. The consent-minting EFs remain `DUEL_CONSENT_ENABLED`-gated OFF.
- Tightening `request_duel` while the consent EFs are OFF means **real minors cannot be matched until a data-consent row exists** — which is the fail-safe/intended posture (today's flat check is looser). Confirm this is acceptable for any **live** minor competitors before applying: if minors are currently dueling on the strength of a stray `terms`/`rules` row or a revoked row, this will (correctly) start gating them. Check with:
  `select nmao.minor_tier(dob), count(*) from competitors where coalesce(is_test,false)=false and dueling_enabled group by 1;`
  and whether those minors have a qualifying non-revoked data-consent row, before cutover.
- Additive only: no column drops, no enum narrowing, no `consents`/`competitors` schema change. Compete's payment-VPC trail (`coppa_vpc_payment` / `monetary_transaction`) is explicitly in the `under_13` strong-method set, so Compete minors with a real card-settlement VPC continue to pass.

## 6. Idempotency

- All four functions use `create or replace`; grants are `revoke … / grant …` (re-runnable).
- `minor_tier` is new; `create or replace` is safe on re-run.
- `notify pgrst` is a no-op if nothing changed.
- No `create table` / index here (those already shipped in `20261208120000`). Re-applying this migration produces no drift.

---

## 7. Open flags for Brad (explicit uncertainty)

1. **Method-vs-type enforcement (§2b box):** the DB can only enforce the under-13/teen split if the teen path records a distinct `method` (recommended: `guardian_assent`). Decide this with the consent-EF design or the tiers collapse to "data gate present for all minors". **This is the one real design decision in the spec.**
2. **INVOKER vs DEFINER wrapper (§1):** invoker recommended; definer if you want it to survive a future grant change on the `nmao` fn.
3. **Null-DOB fail-safe (§2a):** defaults to `under_13` (strictest). `dob` is `NOT NULL` so it should never fire; raise instead if you prefer loud failure.
4. **Opponent-filter tightening (§2b):** included because the flat check is duplicated there; if you want to ship the challenger gate first and the match filter later, they're independent — but leaving the filter loose means a gated minor could still be *matched as an opponent*.
5. Re-dump the live `request_duel` body at migration-authoring time (don't trust §0.2 to still be current if other work lands first).
