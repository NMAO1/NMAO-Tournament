import { supabase } from "./supabase";

// Thin auth wrappers over Supabase (shared Tournament backend). Account + session
// only — the first-class `voters` row is service/EF-managed and created later by
// the §A voter-identity cutover (migration 20261228120200), NOT from the client.
// Voter-first: anyone can make a free account to vote; joining a team / becoming a
// competitor (with consent gating) is a separate step.

export async function signIn(email: string, password: string): Promise<{ ok: boolean; needsConfirm?: boolean; error?: string }> {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  return error ? { ok: false, error: friendly(error.message) } : { ok: true };
}

export async function signUp(email: string, password: string): Promise<{ ok: boolean; needsConfirm?: boolean; error?: string }> {
  const { data, error } = await supabase.auth.signUp({ email: email.trim(), password });
  if (error) return { ok: false, error: friendly(error.message) };
  // When email confirmation is required, no session is returned until they confirm.
  return { ok: true, needsConfirm: !data.session };
}

export async function signOutUser(): Promise<void> {
  await supabase.auth.signOut();
}

export async function sendReset(email: string): Promise<{ ok: boolean; error?: string }> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
  return error ? { ok: false, error: friendly(error.message) } : { ok: true };
}

// Soften a few common Supabase auth messages for a consumer audience.
function friendly(m: string): string {
  if (/invalid login credentials/i.test(m)) return "That email or password doesn't match. Try again.";
  if (/already registered/i.test(m)) return "That email already has an account — sign in instead.";
  if (/rate limit|too many/i.test(m)) return "Too many tries. Wait a minute and try again.";
  return m;
}
