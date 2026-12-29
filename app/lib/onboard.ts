import { supabase } from "./supabase";

export type Season = { id: string; name: string; status: string; starts_at: string | null };
export type School = { id: string; name: string };

export async function listSeasons(): Promise<Season[]> {
  const { data } = await supabase.from("seasons").select("id, name, status, starts_at").neq("status", "archived").order("starts_at", { ascending: true, nullsFirst: false });
  return (data ?? []) as Season[];
}

export async function listSchools(): Promise<School[]> {
  const { data } = await supabase.from("schools").select("id, name").order("name");
  return (data ?? []) as School[];
}

export type OnboardPayload = {
  guardian: { first_name: string; last_name: string; phone?: string };
  competitor: { first_name: string; last_name: string; dob: string; school_id?: string | null; declared_rank?: string; declared_style?: string };
  season_id: string;
  consent_types: string[];
  invite_token?: string; // Membership-bridge redeem: links competitor↔pending athlete, uses school-set rank
  join_code?: string;    // Self-signup: the school's join code → pending affiliation request
};

// School attachment state for a competitor (drives the Compete-tab gate).
export type SchoolMembership = { status: "confirmed" | "pending" | "none" | "forbidden"; school_name?: string | null };

export async function myCompetitorSchool(competitorId: string): Promise<SchoolMembership> {
  const { data, error } = await supabase.rpc("my_competitor_school", { p_competitor: competitorId });
  if (error || !data) return { status: "none" };
  return data as SchoolMembership;
}

// Attach an already-registered competitor to a school by its join code → creates
// a PENDING affiliation request (the instructor approves it in the school portal).
export async function joinSchoolByCode(joinCode: string, competitorId?: string): Promise<{ ok: boolean; school?: { id: string; name: string }; status?: string; error?: string }> {
  const { data, error } = await supabase.functions.invoke("join-school-by-code", { body: { join_code: joinCode, competitor_id: competitorId } });
  if (error) return { ok: false, error: error.message };
  return data as { ok: boolean; school?: { id: string; name: string }; status?: string; error?: string };
}

// "Don't have your code?" school search → candidate schools (no codes revealed).
export type SchoolMatch = { id: string; name: string; city: string; state: string };
export async function searchSchool(name: string, city?: string, state?: string): Promise<{ ok: boolean; registered?: boolean; matches?: SchoolMatch[]; error?: string }> {
  const { data, error } = await supabase.functions.invoke("school-search", { body: { name, city, state } });
  if (error) return { ok: false, error: error.message };
  return data as { ok: boolean; registered?: boolean; matches?: SchoolMatch[]; error?: string };
}

// Competitor confirmed which school is theirs → reveal its join code AND notify
// the school that someone wants to join their team (best-effort email).
export async function revealSchoolCode(schoolId: string, competitorId?: string): Promise<{ ok: boolean; registered?: boolean; school?: SchoolMatch; join_code?: string | null; notified?: boolean; error?: string }> {
  const { data, error } = await supabase.functions.invoke("school-search", { body: { school_id: schoolId, competitor_id: competitorId } });
  if (error) return { ok: false, error: error.message };
  return data as { ok: boolean; registered?: boolean; school?: SchoolMatch; join_code?: string | null; notified?: boolean; error?: string };
}

export type InvitePrefill = {
  status: string;
  expires_at: string | null;
  school: { tournament_school_id: string; name: string | null; join_code?: string | null };
  competitor: { external_member_student_id: string; first_name: string; last_name: string; dob: string | null; belt_name: string | null; rank: string | null };
};

// Resolve an opaque invite token (from the deep-link ?t=) to prefill data.
export async function getInvite(t: string): Promise<{ ok: boolean; invite?: InvitePrefill; error?: string; status?: string }> {
  const { data, error } = await supabase.functions.invoke("get-invite", { body: { t } });
  if (error) return { ok: false, error: error.message };
  return data as { ok: boolean; invite?: InvitePrefill; error?: string; status?: string };
}

// The signed-in guardian's own record, to prefill the "add another child" form so
// a parent doesn't re-type their name/phone. Null if none yet, or RLS hides it
// (then the add form just starts with empty guardian fields — still works).
export async function myGuardian(): Promise<{ first_name: string; last_name: string; phone: string | null } | null> {
  const { data: { session } } = await supabase.auth.getSession();
  const uid = session?.user?.id;
  if (!uid) return null;
  const { data } = await supabase.from("guardians").select("first_name, last_name, phone").eq("auth_user_id", uid).maybeSingle();
  return (data as { first_name: string; last_name: string; phone: string | null } | null) ?? null;
}

export async function onboardCompetitor(payload: OnboardPayload): Promise<{ ok: boolean; competitor_id?: string; error?: string }> {
  const { data, error } = await supabase.functions.invoke("onboard-competitor", { body: payload });
  if (error) return { ok: false, error: error.message };
  return data as { ok: boolean; competitor_id?: string; error?: string };
}
