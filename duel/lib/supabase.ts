import "react-native-url-polyfill/auto";
import * as SecureStore from "expo-secure-store";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./env";

// Proven client config copied from the Compete app (app/lib/supabase.ts) — same
// backend, same RN 0.86 header workaround. Session in the device secure enclave.
const SecureStorage = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
};

// RN 0.86 (New Architecture) can drop request headers; mirror Compete's fix:
// put apikey in the URL + pass headers as a Headers instance.
const fetchWithKey: typeof fetch = (input, init) => {
  let url = typeof input === "string" ? input : String((input as { url?: string })?.url ?? input);
  if (!url.includes("apikey=")) {
    url += (url.includes("?") ? "&" : "?") + "apikey=" + encodeURIComponent(SUPABASE_ANON_KEY);
  }
  const headers = new Headers((init?.headers as HeadersInit) ?? {});
  headers.set("apikey", SUPABASE_ANON_KEY);
  if (!headers.has("authorization")) headers.set("authorization", `Bearer ${SUPABASE_ANON_KEY}`);
  return fetch(url, { ...init, headers });
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: SecureStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: "implicit",
  },
  global: { fetch: fetchWithKey, headers: { apikey: SUPABASE_ANON_KEY } },
});
