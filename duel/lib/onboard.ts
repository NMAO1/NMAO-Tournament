import { supabase } from "./supabase";

// Voter → competitor onboarding (the self-serve upgrade). Pairs with the RPC
// public.become_competitor (migration 20261228180000): creates ONE competitor
// linked to the signed-in account and links the voter row. Adults get
// dueling_enabled=true; minors stay gated on guardian consent (the consent flow
// is counsel-gated OFF — the UI shows a "needs a guardian's OK" state for them).
// Matchmaking still needs a team (duel_geo_allowed requires a school), so a new
// adult competitor is routed to the join-team funnel (duel/lib/teams.ts).

export type BecomeResult = {
  competitorId: string;
  already: boolean;        // true = they were already a competitor (idempotent)
  isMinor: boolean;        // under 18 → dueling gated on guardian consent
  duelingEnabled: boolean; // server set true only for adults
  hasSchool: boolean;      // false until they join a team (needed to be matched)
};

export type CompetitorInput = {
  firstName: string;
  lastName: string;
  dob: string;             // YYYY-MM-DD
  declaredRank?: string;
  declaredStyle?: string;
};

export async function becomeCompetitor(
  input: CompetitorInput,
): Promise<{ ok: boolean; result?: BecomeResult; error?: string }> {
  const first = input.firstName.trim();
  const last = input.lastName.trim();
  if (!first || !last) return { ok: false, error: "Enter your first and last name." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.dob)) {
    return { ok: false, error: "Enter your date of birth as YYYY-MM-DD." };
  }
  const d = new Date(input.dob + "T00:00:00");
  if (Number.isNaN(d.getTime())) return { ok: false, error: "That date of birth isn't valid." };

  const { data, error } = await supabase.rpc("become_competitor", {
    p_first_name: first,
    p_last_name: last,
    p_dob: input.dob,
    p_declared_rank: input.declaredRank?.trim() || null,
    p_declared_style: input.declaredStyle?.trim() || null,
  });
  if (error) return { ok: false, error: friendly(error.message) };

  const r = (data ?? {}) as {
    competitor_id: string; already: boolean; is_minor: boolean; dueling_enabled: boolean; has_school: boolean;
  };
  return {
    ok: true,
    result: {
      competitorId: r.competitor_id,
      already: !!r.already,
      isMinor: !!r.is_minor,
      duelingEnabled: !!r.dueling_enabled,
      hasSchool: !!r.has_school,
    },
  };
}

// Child-initiated "ask my parent": send the guardian a consent link. Requests
// data+dueling+public (the page shows public as an off-by-default toggle). The EF
// requires the caller's session (functions.invoke attaches it) and returns a
// generic ok (never reveals whether a child/guardian exists).
export async function requestGuardianConsent(
  competitorId: string, guardianEmail: string,
): Promise<{ ok: boolean; error?: string }> {
  const email = guardianEmail.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: "Enter a valid parent/guardian email." };
  const { error } = await supabase.functions.invoke("send-consent-link", {
    body: { competitor_id: competitorId, guardian_email: email, gates: ["data", "dueling", "public"] },
  });
  if (error) return { ok: false, error: "Couldn't send the request right now — please try again." };
  return { ok: true };
}

function friendly(m: string): string {
  if (/future/i.test(m)) return "That date of birth is in the future — check it.";
  if (/valid date of birth/i.test(m)) return "Please enter a valid date of birth.";
  if (/sign in/i.test(m)) return "Please sign in first.";
  if (/name are required/i.test(m)) return "Enter your first and last name.";
  return m;
}
