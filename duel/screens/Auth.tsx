import { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView } from "react-native";
import { neutrals, duelHues, status } from "@nmao/design-tokens";
import { signIn, signUp, sendReset } from "../lib/auth";

// Voter-first auth. Defaults to "create account" and frames it around voting —
// a spectator needs only a free account to vote, build a streak, and climb the
// voter leaderboard. Competing / joining a team comes later. Dismissable ("Not
// now") so the Arena stays browsable without an account.
export default function Auth({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<"up" | "in">("up");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [good, setGood] = useState(false);

  async function submit() {
    setMsg(""); setGood(false);
    if (!email.trim()) return setMsg("Enter your email.");
    if (mode === "up") {
      if (pw.length < 8) return setMsg("Use a password of at least 8 characters.");
      if (pw !== pw2) return setMsg("Passwords don't match.");
    } else if (!pw) {
      return setMsg("Enter your password.");
    }
    setBusy(true);
    const r = mode === "up" ? await signUp(email, pw) : await signIn(email, pw);
    setBusy(false);
    if (!r.ok) return setMsg(r.error || "Something went wrong.");
    if (mode === "up" && r.needsConfirm) {
      setGood(true);
      return setMsg("Check your email to confirm your account, then sign in.");
    }
    onClose(); // success — App's onAuthStateChange also reacts to the new session
  }

  async function reset() {
    setMsg(""); setGood(false);
    if (!email.trim()) return setMsg("Enter your email first.");
    const r = await sendReset(email);
    setGood(r.ok);
    setMsg(r.ok ? "Check your email for a reset link." : (r.error || "Could not send a link."));
  }

  const isUp = mode === "up";
  return (
    <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, backgroundColor: neutrals.bg }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 26 }} keyboardShouldPersistTaps="handled">
        <View style={{ width: "100%", maxWidth: 640, alignSelf: "center" }}>
          <View style={{ height: 4, width: 150, borderRadius: 99, alignSelf: "center", marginBottom: 18, backgroundColor: duelHues.gold.base }} />
          <Text style={{ color: neutrals.text, fontSize: 28, fontWeight: "800", textAlign: "center" }}>
            {isUp ? "Join the crowd" : "Welcome back"}
          </Text>
          <Text style={{ color: neutrals.muted, textAlign: "center", marginTop: 6, marginBottom: 24, lineHeight: 20 }}>
            {isUp ? "Create a free account to vote on duels, build a streak, and climb the voter ranks." : "Sign in to vote and track your duels."}
          </Text>

          <Text style={label}>Email</Text>
          <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email"
            placeholderTextColor={neutrals.muted2} placeholder="you@example.com" style={input} />

          <Text style={[label, { marginTop: 14 }]}>Password</Text>
          <TextInput value={pw} onChangeText={setPw} secureTextEntry autoComplete={isUp ? "new-password" : "password"}
            placeholderTextColor={neutrals.muted2} placeholder={isUp ? "At least 8 characters" : "••••••••"} style={input} />

          {isUp ? (
            <>
              <Text style={[label, { marginTop: 14 }]}>Confirm password</Text>
              <TextInput value={pw2} onChangeText={setPw2} secureTextEntry placeholderTextColor={neutrals.muted2} placeholder="••••••••" style={input} />
            </>
          ) : null}

          <TouchableOpacity onPress={submit} disabled={busy} activeOpacity={0.85}
            style={{ marginTop: 22, borderRadius: 12, paddingVertical: 15, alignItems: "center", backgroundColor: duelHues.gold.base, opacity: busy ? 0.6 : 1 }}>
            {busy ? <ActivityIndicator color="#141210" /> : <Text style={{ color: "#141210", fontWeight: "800", fontSize: 16 }}>{isUp ? "Create account" : "Sign in"}</Text>}
          </TouchableOpacity>

          {!isUp ? (
            <TouchableOpacity onPress={reset} style={{ marginTop: 14, alignItems: "center" }}>
              <Text style={{ color: neutrals.muted, fontSize: 13 }}>Forgot your password? Email me a link</Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity onPress={() => { setMsg(""); setGood(false); setMode(isUp ? "in" : "up"); }} style={{ marginTop: 16, alignItems: "center" }}>
            <Text style={{ color: neutrals.muted, fontSize: 13 }}>
              {isUp ? "Already have an account? " : "New here? "}
              <Text style={{ color: neutrals.text, fontWeight: "700" }}>{isUp ? "Sign in" : "Create one"}</Text>
            </Text>
          </TouchableOpacity>

          {msg ? <Text style={{ color: good ? status.success : status.danger, textAlign: "center", marginTop: 16 }}>{msg}</Text> : null}

          <TouchableOpacity onPress={onClose} style={{ marginTop: 22, alignItems: "center" }}>
            <Text style={{ color: neutrals.muted2, fontSize: 13 }}>Not now — just let me watch</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const label = { color: neutrals.muted, fontSize: 12, marginBottom: 6 } as const;
const input = {
  backgroundColor: "#0e0e11", borderColor: neutrals.border, borderWidth: 1, borderRadius: 11,
  paddingHorizontal: 14, paddingVertical: 13, color: neutrals.text, fontSize: 16,
} as const;
