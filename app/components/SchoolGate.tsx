import { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, Linking, ScrollView } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { neutrals, metalStops, status as statusColors } from "@nmao/design-tokens";
import { joinSchoolByCode, searchSchool, revealSchoolCode, type SchoolMatch } from "../lib/onboard";

// Shown on the Compete tab when the active competitor isn't confirmed onto a
// school roster yet. 'none' → enter a join code; 'pending' → awaiting the
// instructor's approval. Only a confirmed (school_id set) competitor may enter.
export default function SchoolGate({ competitorId, status, schoolName, onJoined }: {
  competitorId: string; status: "none" | "pending"; schoolName?: string | null; onJoined: () => void;
}) {
  const [mode, setMode] = useState<"code" | "search">("code");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [ok, setOk] = useState("");

  // search state
  const [sName, setSName] = useState("");
  const [sCity, setSCity] = useState("");
  const [sState, setSState] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchMsg, setSearchMsg] = useState("");
  const [matches, setMatches] = useState<SchoolMatch[] | null>(null);
  const [notRegistered, setNotRegistered] = useState(false);

  async function join() {
    if (!code.trim()) { setMsg("Enter your school's join code."); return; }
    setBusy(true); setMsg("");
    const r = await joinSchoolByCode(code.trim(), competitorId);
    setBusy(false);
    if (!r.ok) { setMsg(r.error || "Couldn't join — double-check the code with your instructor."); return; }
    onJoined();
  }

  async function runSearch() {
    if (sName.trim().length < 2) { setSearchMsg("Enter at least 2 letters of your school's name."); return; }
    setSearching(true); setSearchMsg(""); setMatches(null); setNotRegistered(false);
    const r = await searchSchool(sName.trim(), sCity.trim(), sState.trim());
    setSearching(false);
    if (!r.ok) { setSearchMsg(r.error || "Search failed — try again."); return; }
    if (!r.registered || !(r.matches && r.matches.length)) { setNotRegistered(true); return; }
    setMatches(r.matches);
  }

  async function pick(m: SchoolMatch) {
    setSearching(true); setSearchMsg("");
    const r = await revealSchoolCode(m.id, competitorId);
    setSearching(false);
    if (!r.ok || !r.registered) { setNotRegistered(true); setMatches(null); return; }
    if (r.join_code) setCode(r.join_code);
    setOk(`We let ${m.name} know you want to join. Your join code is filled in below — tap Join school and your instructor will approve you.`);
    setMsg(""); setMode("code");
  }

  if (status === "pending") {
    return (
      <View style={{ flex: 1, backgroundColor: neutrals.bg, alignItems: "center", justifyContent: "center", padding: 30 }}>
        <Text style={{ fontSize: 46 }}>⏳</Text>
        <Text style={{ color: neutrals.text, fontSize: 22, fontWeight: "700", marginTop: 16, textAlign: "center" }}>Waiting for approval</Text>
        <Text style={{ color: neutrals.muted, fontSize: 15, marginTop: 10, textAlign: "center", lineHeight: 21, maxWidth: 340 }}>
          You&apos;ve asked to join {schoolName ? <Text style={{ color: neutrals.text, fontWeight: "700" }}>{schoolName}</Text> : "your school"}. Your instructor needs to approve you before you can enter tournaments — pull down to refresh once they do.
        </Text>
      </View>
    );
  }

  // ---- Search view: find your school by name/city/state ----
  if (mode === "search") {
    const field = {
      backgroundColor: "#0e0e11", borderColor: neutrals.border, borderWidth: 1, borderRadius: 11,
      paddingHorizontal: 14, paddingVertical: 12, color: neutrals.text, fontSize: 16, marginTop: 10, width: "100%" as const,
    };
    return (
      <ScrollView style={{ flex: 1, backgroundColor: neutrals.bg }} contentContainerStyle={{ padding: 30, paddingTop: 54, alignItems: "center" }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 40 }}>🔎</Text>
        <Text style={{ color: neutrals.text, fontSize: 21, fontWeight: "700", marginTop: 12, textAlign: "center" }}>Find your school</Text>
        <Text style={{ color: neutrals.muted, fontSize: 14, marginTop: 8, textAlign: "center", lineHeight: 20, maxWidth: 340 }}>
          Search by your dojo&apos;s name and location. If they&apos;re in the league we&apos;ll give you the join code and let them know you want in.
        </Text>
        <View style={{ width: "100%", maxWidth: 340 }}>
          <TextInput value={sName} onChangeText={setSName} placeholder="School / dojo name" placeholderTextColor={neutrals.muted2} style={field} />
          <TextInput value={sCity} onChangeText={setSCity} placeholder="City (optional)" placeholderTextColor={neutrals.muted2} style={field} />
          <TextInput value={sState} onChangeText={setSState} placeholder="State (optional, e.g. CA)" placeholderTextColor={neutrals.muted2} autoCapitalize="characters" style={field} />
        </View>
        {searchMsg ? <Text style={{ color: statusColors.danger, marginTop: 12, textAlign: "center", maxWidth: 340 }}>{searchMsg}</Text> : null}
        <TouchableOpacity onPress={runSearch} disabled={searching} activeOpacity={0.85} style={{ marginTop: 16, width: "100%", maxWidth: 340 }}>
          <LinearGradient colors={metalStops("gold")} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
            style={{ borderRadius: 12, paddingVertical: 14, alignItems: "center", opacity: searching ? 0.6 : 1 }}>
            {searching ? <ActivityIndicator color="#141210" /> : <Text style={{ color: "#141210", fontWeight: "800", fontSize: 16 }}>Search</Text>}
          </LinearGradient>
        </TouchableOpacity>

        {notRegistered ? (
          <View style={{ marginTop: 20, width: "100%", maxWidth: 340, backgroundColor: "#141216", borderColor: neutrals.border, borderWidth: 1, borderRadius: 12, padding: 16 }}>
            <Text style={{ color: neutrals.text, fontSize: 15, fontWeight: "700", textAlign: "center" }}>Sorry — this school hasn&apos;t registered yet</Text>
            <Text style={{ color: neutrals.muted, fontSize: 13.5, marginTop: 8, textAlign: "center", lineHeight: 20 }}>
              We couldn&apos;t find that school in the NMAO Championship League. Ask your instructor to bring your dojo into the league — it&apos;s free to join.
            </Text>
            <TouchableOpacity onPress={() => Linking.openURL("https://nmao.us/league/")} style={{ marginTop: 10 }}>
              <Text style={{ color: metalStops("gold")[1], fontSize: 13.5, fontWeight: "700", textAlign: "center" }}>Tell them about the league →</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {matches && matches.length ? (
          <View style={{ marginTop: 20, width: "100%", maxWidth: 340 }}>
            <Text style={{ color: neutrals.muted, fontSize: 13, marginBottom: 8, textAlign: "center" }}>Tap your school to get its join code:</Text>
            {matches.map((m) => (
              <TouchableOpacity key={m.id} onPress={() => pick(m)} activeOpacity={0.85}
                style={{ backgroundColor: "#141216", borderColor: neutrals.border, borderWidth: 1, borderRadius: 11, padding: 14, marginBottom: 10 }}>
                <Text style={{ color: neutrals.text, fontSize: 15, fontWeight: "700" }}>{m.name}</Text>
                {(m.city || m.state) ? <Text style={{ color: neutrals.muted, fontSize: 13, marginTop: 3 }}>{[m.city, m.state].filter(Boolean).join(", ")}</Text> : null}
              </TouchableOpacity>
            ))}
          </View>
        ) : null}

        <TouchableOpacity onPress={() => { setMode("code"); setSearchMsg(""); }} style={{ marginTop: 22 }}>
          <Text style={{ color: neutrals.muted, fontSize: 13, textAlign: "center" }}>← Back to join code</Text>
        </TouchableOpacity>
      </ScrollView>
    );
  }

  // ---- Code-entry view (default) ----
  return (
    <View style={{ flex: 1, backgroundColor: neutrals.bg, alignItems: "center", justifyContent: "center", padding: 30 }}>
      <Text style={{ fontSize: 46 }}>🥋</Text>
      <Text style={{ color: neutrals.text, fontSize: 22, fontWeight: "700", marginTop: 16, textAlign: "center" }}>Join your school</Text>
      <Text style={{ color: neutrals.muted, fontSize: 14, marginTop: 10, textAlign: "center", lineHeight: 20, maxWidth: 340 }}>
        Enter your dojo&apos;s join code to compete. Ask your instructor for it — they&apos;ll approve you before your first tournament.
      </Text>
      <TextInput value={code} onChangeText={(v) => setCode(v.toUpperCase())} autoCapitalize="characters" autoCorrect={false}
        placeholder="e.g. TAOSD-B4H" placeholderTextColor={neutrals.muted2}
        style={{ backgroundColor: "#0e0e11", borderColor: neutrals.border, borderWidth: 1, borderRadius: 11, paddingHorizontal: 14, paddingVertical: 13, color: neutrals.text, fontSize: 18, fontWeight: "700", letterSpacing: 2, textAlign: "center", marginTop: 22, width: "100%", maxWidth: 320 }} />
      {ok ? <Text style={{ color: "#54c98a", marginTop: 12, textAlign: "center", maxWidth: 320, lineHeight: 19 }}>{ok}</Text> : null}
      {msg ? <Text style={{ color: statusColors.danger, marginTop: 12, textAlign: "center" }}>{msg}</Text> : null}
      <TouchableOpacity onPress={join} disabled={busy} activeOpacity={0.85} style={{ marginTop: 18, width: "100%", maxWidth: 320 }}>
        <LinearGradient colors={metalStops("gold")} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }}
          style={{ borderRadius: 12, paddingVertical: 14, alignItems: "center", opacity: busy ? 0.6 : 1 }}>
          {busy ? <ActivityIndicator color="#141210" /> : <Text style={{ color: "#141210", fontWeight: "800", fontSize: 16 }}>Join school</Text>}
        </LinearGradient>
      </TouchableOpacity>
      <TouchableOpacity onPress={() => { setMode("search"); setMsg(""); setOk(""); }} style={{ marginTop: 18 }}>
        <Text style={{ color: neutrals.muted, fontSize: 13, textAlign: "center" }}>Don&apos;t have your code? <Text style={{ color: neutrals.text, fontWeight: "700" }}>Find your school →</Text></Text>
      </TouchableOpacity>
    </View>
  );
}
