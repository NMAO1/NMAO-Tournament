import { supabase } from "./supabase";

// Team (school) attachment for the Duel app — a thin, EXACT mirror of the proven
// Compete helpers (app/lib/onboard.ts + app/lib/competitors.ts), over the SAME
// shared Tournament backend. A Duel competitor belongs to a team via the existing
// school-affiliation funnel: join CODE → pending → owner-approved (confirmed =
// competitors.school_id set). See memory [[competitor-school-join-funnel]].
//
// Scope here = READ my competitors + their attachment, and the JOIN-by-code /
// search / reveal path for an EXISTING competitor. The voter→competitor creation
// path (onboard-competitor) is consent-coupled and handled in the full team-join
// slice, not here.

export type MyCompetitor = {
  id: string; first_name: string; last_name: string; declared_rank: string | null; dob: string; status: string | null;
};

// The competitors the signed-in user actually IS (own profile + guarded wards).
// Scoped explicitly, not trusting RLS (a user who is also staff/judge can read
// every competitor). Mirrors app/lib/competitors.ts.
export async function myCompetitors(): Promise<MyCompetitor[]> {
  const { data: { session } } = await supabase.auth.getSession();
  const uid = session?.user?.id;
  if (!uid) return [];

  const cols = "id, first_name, last_name, declared_rank, dob, status";
  const { data: own } = await supabase.from("competitors").select(cols).eq("auth_user_id", uid);

  const { data: links } = await supabase
    .from("guardian_competitors")
    .select("competitor_id, guardians!inner(auth_user_id)")
    .eq("guardians.auth_user_id", uid);
  const wardIds = (links ?? []).map((l: { competitor_id: string }) => l.competitor_id);
  let wards: MyCompetitor[] = [];
  if (wardIds.length) {
    const { data } = await supabase.from("competitors").select(cols).in("id", wardIds);
    wards = (data ?? []) as MyCompetitor[];
  }

  const byId = new Map<string, MyCompetitor>();
  for (const c of [...((own ?? []) as MyCompetitor[]), ...wards]) byId.set(c.id, c);
  return [...byId.values()].sort((a, b) =>
    `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`));
}

// The viewer's team school id — the first competitor they ARE that has a
// confirmed school attachment (competitors.school_id set). Null for a pure
// voter or an unattached competitor. Drives the Merch "near your team" local-
// sponsor badge (Phase C geo: store_products_near keys on this school).
export async function mySchoolId(): Promise<string | null> {
  const { data: { session } } = await supabase.auth.getSession();
  const uid = session?.user?.id;
  if (!uid) return null;
  const { data } = await supabase
    .from("competitors")
    .select("school_id")
    .eq("auth_user_id", uid)
    .not("school_id", "is", null)
    .limit(1)
    .maybeSingle();
  return (data?.school_id as string | undefined) ?? null;
}

// School attachment state for a competitor (drives the Team-tab gate).
export type TeamMembership = { status: "confirmed" | "pending" | "none" | "forbidden"; school_name?: string | null };

export async function myCompetitorSchool(competitorId: string): Promise<TeamMembership> {
  const { data, error } = await supabase.rpc("my_competitor_school", { p_competitor: competitorId });
  if (error || !data) return { status: "none" };
  return data as TeamMembership;
}

// Attach an existing competitor to a team by its join code → PENDING affiliation
// request (the instructor approves it in the school portal). EF verify_jwt ON.
export async function joinByCode(joinCode: string, competitorId?: string): Promise<{ ok: boolean; school?: { id: string; name: string }; status?: string; error?: string }> {
  const { data, error } = await supabase.functions.invoke("join-school-by-code", { body: { join_code: joinCode, competitor_id: competitorId } });
  if (error) return { ok: false, error: error.message };
  return data as { ok: boolean; school?: { id: string; name: string }; status?: string; error?: string };
}

// "Don't have your code?" search → candidate teams (no codes revealed).
export type TeamMatch = { id: string; name: string; city: string; state: string };
export async function searchTeam(name: string, city?: string, state?: string): Promise<{ ok: boolean; registered?: boolean; matches?: TeamMatch[]; error?: string }> {
  const { data, error } = await supabase.functions.invoke("school-search", { body: { name, city, state } });
  if (error) return { ok: false, error: error.message };
  return data as { ok: boolean; registered?: boolean; matches?: TeamMatch[]; error?: string };
}

// Competitor confirmed their team → reveal its join code AND notify the team
// (best-effort email). Only fires on explicit selection, so teams aren't spammed.
export async function revealTeamCode(schoolId: string, competitorId?: string): Promise<{ ok: boolean; registered?: boolean; school?: TeamMatch; join_code?: string | null; notified?: boolean; error?: string }> {
  const { data, error } = await supabase.functions.invoke("school-search", { body: { school_id: schoolId, competitor_id: competitorId } });
  if (error) return { ok: false, error: error.message };
  return data as { ok: boolean; registered?: boolean; school?: TeamMatch; join_code?: string | null; notified?: boolean; error?: string };
}
