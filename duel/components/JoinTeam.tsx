import { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator } from "react-native";
import { neutrals, duelHues, status as statusColors } from "@nmao/design-tokens";
import { joinByCode, searchTeam, revealTeamCode, type TeamMatch } from "../lib/teams";

// Join-a-team flow for an existing competitor: enter the team's join code →
// PENDING affiliation (instructor approves in the school portal). Fallback for
// "I don't know my code" → search by name/city → pick → reveal code + notify the
// team + create the pending request. Backend is the live Compete funnel
// (join-school-by-code / school-search). See [[competitor-school-join-funnel]].
export default function JoinTeam({ competitorId, onJoined }: { competitorId: string; onJoined: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [good, setGood] = useState(false);

  // search fallback
  const [searching, setSearching] = useState(false);
  const [sName, setSName] = useState("");
  const [sCity, setSCity] = useState("");
  const [sState, setSState] = useState("");
  const [matches, setMatches] = useState<TeamMatch[] | null>(null);

  async function doJoin() {
    const c = code.trim();
    if (!c) return setMsg("Enter your team's join code.");
    setBusy(true); setMsg(""); setGood(false);
    const r = await joinByCode(c, competitorId);
    setBusy(false);
    if (!r.ok) return setMsg(r.error || "That code didn't match a team.");
    setGood(true);
    setMsg(r.status === "approved" || r.status === "confirmed"
      ? `You're on ${r.school?.name ?? "the team"}!`
      : `Request sent to ${r.school?.name ?? "the team"} — they'll approve you soon.`);
    onJoined();
  }

  async function doSearch() {
    if (!sName.trim()) return setMsg("Enter your team's name to search.");
    setBusy(true); setMsg(""); setMatches(null);
    const r = await searchTeam(sName.trim(), sCity.trim() || undefined, sState.trim() || undefined);
    setBusy(false);
    if (!r.ok) return setMsg(r.error || "Search failed.");
    if (!r.registered || !r.matches?.length) return setMsg("No registered team matched — check with your instructor, or they may not be on NMAO yet.");
    setMatches(r.matches);
  }

  async function pick(m: TeamMatch) {
    setBusy(true); setMsg(""); setMatches(null); setSearching(false);
    const rev = await revealTeamCode(m.id, competitorId); // reveals code + notifies the team
    if (rev.ok && rev.join_code) {
      const r = await joinByCode(rev.join_code, competitorId);
      setBusy(false);
      if (!r.ok) return setMsg(r.error || "Couldn't send your request.");
      setGood(true);
      setMsg(`Request sent to ${m.name} — they'll approve you soon.`);
      onJoined();
    } else {
      setBusy(false);
      setMsg(rev.error || "Couldn't reach that team.");
    }
  }

  return (
    <View style={{ backgroundColor: neutrals.surface, borderRadius: 14, borderWidth: 1, borderColor: neutrals.border, padding: 16, gap: 12 }}>
      <Text style={{ color: duelHues.azure.hi, fontWeight: "900", fontSize: 15 }}>Join your team</Text>
      <Text style={{ color: neutrals.muted, fontSize: 13, lineHeight: 19 }}>
        Enter the join code from your instructor. We'll send them a request to add you to the team.
      </Text>

      {!searching ? (
        <>
          <TextInput value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false}
            placeholderTextColor={neutrals.muted2} placeholder="e.g. TAOSD-B4H" style={input} />
          <TouchableOpacity onPress={doJoin} disabled={busy} activeOpacity={0.85}
            style={{ borderRadius: 12, paddingVertical: 14, alignItems: "center", backgroundColor: duelHues.azure.base, opacity: busy ? 0.6 : 1 }}>
            {busy ? <ActivityIndicator color="#0c120e" /> : <Text style={{ color: "#0c120e", fontWeight: "800", fontSize: 15 }}>Join team</Text>}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { setSearching(true); setMsg(""); }} style={{ alignItems: "center", paddingTop: 2 }}>
            <Text style={{ color: neutrals.muted, fontSize: 13 }}>Don't have your code? <Text style={{ color: neutrals.text, fontWeight: "700" }}>Find your team</Text></Text>
          </TouchableOpacity>
        </>
      ) : (
        <>
          <TextInput value={sName} onChangeText={setSName} placeholderTextColor={neutrals.muted2} placeholder="Team / school name" style={input} />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <TextInput value={sCity} onChangeText={setSCity} placeholderTextColor={neutrals.muted2} placeholder="City (optional)" style={[input, { flex: 1 }]} />
            <TextInput value={sState} onChangeText={setSState} autoCapitalize="characters" placeholderTextColor={neutrals.muted2} placeholder="State" style={[input, { width: 96 }]} />
          </View>
          <TouchableOpacity onPress={doSearch} disabled={busy} activeOpacity={0.85}
            style={{ borderRadius: 12, paddingVertical: 14, alignItems: "center", backgroundColor: duelHues.azure.base, opacity: busy ? 0.6 : 1 }}>
            {busy ? <ActivityIndicator color="#0c120e" /> : <Text style={{ color: "#0c120e", fontWeight: "800", fontSize: 15 }}>Search</Text>}
          </TouchableOpacity>
          {matches?.length ? (
            <View style={{ gap: 8 }}>
              {matches.map((m) => (
                <TouchableOpacity key={m.id} onPress={() => pick(m)} activeOpacity={0.8}
                  style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: neutrals.bg, borderRadius: 10, borderWidth: 1, borderColor: neutrals.border, padding: 12 }}>
                  <View>
                    <Text style={{ color: neutrals.text, fontWeight: "700", fontSize: 14 }}>{m.name}</Text>
                    {(m.city || m.state) ? <Text style={{ color: neutrals.muted2, fontSize: 11 }}>{[m.city, m.state].filter(Boolean).join(", ")}</Text> : null}
                  </View>
                  <Text style={{ color: duelHues.azure.hi, fontSize: 12, fontWeight: "700" }}>Request ›</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
          <TouchableOpacity onPress={() => { setSearching(false); setMatches(null); setMsg(""); }} style={{ alignItems: "center", paddingTop: 2 }}>
            <Text style={{ color: neutrals.muted, fontSize: 13 }}>Have a code? <Text style={{ color: neutrals.text, fontWeight: "700" }}>Enter it instead</Text></Text>
          </TouchableOpacity>
        </>
      )}

      {msg ? <Text style={{ color: good ? statusColors.success : statusColors.danger, fontSize: 13, textAlign: "center" }}>{msg}</Text> : null}
    </View>
  );
}

const input = {
  backgroundColor: "#0e0e11", borderColor: neutrals.border, borderWidth: 1, borderRadius: 11,
  paddingHorizontal: 14, paddingVertical: 13, color: neutrals.text, fontSize: 16,
} as const;
