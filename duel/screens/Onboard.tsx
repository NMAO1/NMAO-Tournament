import { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, ActivityIndicator, ScrollView, SafeAreaView } from "react-native";
import { neutrals, duelHues, status as statusColors } from "@nmao/design-tokens";
import { becomeCompetitor, requestGuardianConsent, type BecomeResult } from "../lib/onboard";

// Voter → competitor onboarding. A signed-in voter fills in their name, DOB,
// rank and discipline to become a competitor (public.become_competitor). On
// success we branch by what the server returned:
//   • minor  → dueling is gated on guardian consent (not live) → "needs a
//              grown-up's OK" state; they can still watch + vote.
//   • adult  → they're a competitor; matchmaking needs a team, so route to
//              join-team (onJoinTeam) unless they already have a school.
// Core RN only (no date-picker dep) — DOB is a validated YYYY-MM-DD field.
export default function Onboard({
  onClose, onJoinTeam,
}: {
  onClose: () => void;
  onJoinTeam: () => void;
}) {
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [dob, setDob] = useState("");
  const [rank, setRank] = useState("");
  const [style, setStyle] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<BecomeResult | null>(null);

  async function submit() {
    setErr(""); setBusy(true);
    const r = await becomeCompetitor({ firstName: first, lastName: last, dob, declaredRank: rank, declaredStyle: style });
    setBusy(false);
    if (!r.ok || !r.result) return setErr(r.error || "Something went wrong — try again.");
    setDone(r.result);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: neutrals.bg }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 18, borderBottomWidth: 1, borderBottomColor: neutrals.border }}>
        <Text style={{ color: duelHues.gold.hi, fontWeight: "900", fontSize: 16, letterSpacing: 0.5 }}>Become a competitor</Text>
        <TouchableOpacity onPress={onClose} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text style={{ color: neutrals.muted, fontSize: 22, fontWeight: "700" }}>×</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }} keyboardShouldPersistTaps="handled">
        {done ? (
          <ResultCard result={done} onJoinTeam={onJoinTeam} onClose={onClose} />
        ) : (
          <>
            <Text style={{ color: neutrals.muted, fontSize: 13, lineHeight: 19 }}>
              Step into the Arena yourself. Enter your details to create your competitor profile — then join your team to get matched.
            </Text>

            <View style={{ flexDirection: "row", gap: 10 }}>
              <TextInput value={first} onChangeText={setFirst} placeholderTextColor={neutrals.muted2} placeholder="First name" style={[input, { flex: 1 }]} />
              <TextInput value={last} onChangeText={setLast} placeholderTextColor={neutrals.muted2} placeholder="Last name" style={[input, { flex: 1 }]} />
            </View>

            <View style={{ gap: 5 }}>
              <TextInput value={dob} onChangeText={setDob} autoCapitalize="none" autoCorrect={false} keyboardType="numbers-and-punctuation"
                placeholderTextColor={neutrals.muted2} placeholder="Date of birth — YYYY-MM-DD" style={input} />
              <Text style={{ color: neutrals.muted2, fontSize: 11, paddingHorizontal: 2 }}>
                Used to match you fairly by age. Under 18 needs a parent or guardian's OK before dueling.
              </Text>
            </View>

            <TextInput value={rank} onChangeText={setRank} placeholderTextColor={neutrals.muted2} placeholder="Rank / belt (e.g. Blue belt) — optional" style={input} />
            <TextInput value={style} onChangeText={setStyle} placeholderTextColor={neutrals.muted2} placeholder="Discipline / style (e.g. Karate) — optional" style={input} />

            <TouchableOpacity onPress={submit} disabled={busy} activeOpacity={0.85}
              style={{ borderRadius: 12, paddingVertical: 15, alignItems: "center", backgroundColor: duelHues.gold.base, opacity: busy ? 0.6 : 1, marginTop: 2 }}>
              {busy ? <ActivityIndicator color="#141210" /> : <Text style={{ color: "#141210", fontWeight: "800", fontSize: 15 }}>Create my competitor profile</Text>}
            </TouchableOpacity>

            {err ? <Text style={{ color: statusColors.danger, fontSize: 13, textAlign: "center" }}>{err}</Text> : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ResultCard({ result, onJoinTeam, onClose }: { result: BecomeResult; onJoinTeam: () => void; onClose: () => void }) {
  if (result.isMinor) {
    return <GuardianConsentCard competitorId={result.competitorId} onClose={onClose} />;
  }
  if (!result.hasSchool) {
    return (
      <View style={{ gap: 14 }}>
        <Banner hue={duelHues.crimson.hi} title="You're a competitor ⚔️"
          body="To get matched for a duel, join your team. Your instructor approves the request, then you're ready to challenge." />
        <Primary label="Join my team" onPress={onJoinTeam} />
        <TouchableOpacity onPress={onClose} style={{ alignItems: "center", paddingVertical: 8 }}>
          <Text style={{ color: neutrals.muted, fontSize: 13 }}>Maybe later</Text>
        </TouchableOpacity>
      </View>
    );
  }
  return (
    <View style={{ gap: 14 }}>
      <Banner hue={duelHues.gold.hi} title="You're ready to duel 🥋"
        body="Your competitor profile is set up and your team is attached. Head to the Arena to request your first duel." />
      <Primary label="Done" onPress={onClose} />
    </View>
  );
}

// Minor path: collect a parent/guardian email and send the consent link, then
// show a "waiting on your parent" state. The child can watch + vote meanwhile;
// dueling unlocks once the guardian approves (consent flow releases it).
function GuardianConsentCard({ competitorId, onClose }: { competitorId: string; onClose: () => void }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [err, setErr] = useState("");

  async function send() {
    setErr(""); setBusy(true);
    const r = await requestGuardianConsent(competitorId, email);
    setBusy(false);
    if (!r.ok) return setErr(r.error || "Couldn't send — try again.");
    setSentTo(email.trim());
  }

  if (sentTo) {
    return (
      <View style={{ gap: 14 }}>
        <Banner hue={duelHues.azure.hi} title="Request sent ✉️"
          body={`We emailed a secure approval link to ${sentTo}. Ask your parent or guardian to open it and approve — the moment they do, your duels unlock. You can watch and vote in the Arena right now.`} />
        <TouchableOpacity onPress={send} disabled={busy} activeOpacity={0.8} style={{ alignItems: "center", paddingVertical: 8 }}>
          <Text style={{ color: neutrals.muted, fontSize: 13 }}>{busy ? "Resending…" : "Resend the link"}</Text>
        </TouchableOpacity>
        <Primary label="Back to the Arena" onPress={onClose} />
      </View>
    );
  }

  return (
    <View style={{ gap: 14 }}>
      <Banner hue={duelHues.azure.hi} title="Profile created 🛡️"
        body="One step before you can duel: a parent or guardian needs to approve. Enter their email and we'll send them a quick, secure link. Until then, you can watch and vote in the Arena." />
      <View style={{ gap: 5 }}>
        <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address"
          placeholderTextColor={neutrals.muted2} placeholder="Parent/guardian email" style={input} />
        <Text style={{ color: neutrals.muted2, fontSize: 11, paddingHorizontal: 2 }}>
          We only email the link to your guardian. Nothing about you is shown publicly until they approve.
        </Text>
      </View>
      <TouchableOpacity onPress={send} disabled={busy} activeOpacity={0.85}
        style={{ borderRadius: 12, paddingVertical: 15, alignItems: "center", backgroundColor: duelHues.gold.base, opacity: busy ? 0.6 : 1 }}>
        {busy ? <ActivityIndicator color="#141210" /> : <Text style={{ color: "#141210", fontWeight: "800", fontSize: 15 }}>Send approval request</Text>}
      </TouchableOpacity>
      {err ? <Text style={{ color: statusColors.danger, fontSize: 13, textAlign: "center" }}>{err}</Text> : null}
      <TouchableOpacity onPress={onClose} style={{ alignItems: "center", paddingVertical: 4 }}>
        <Text style={{ color: neutrals.muted, fontSize: 13 }}>I'll do this later</Text>
      </TouchableOpacity>
    </View>
  );
}

function Banner({ hue, title, body }: { hue: string; title: string; body: string }) {
  return (
    <View style={{ backgroundColor: neutrals.surface, borderRadius: 14, borderWidth: 1, borderColor: neutrals.border, padding: 18, gap: 8 }}>
      <Text style={{ color: hue, fontWeight: "900", fontSize: 16 }}>{title}</Text>
      <Text style={{ color: neutrals.muted, fontSize: 13, lineHeight: 20 }}>{body}</Text>
    </View>
  );
}

function Primary({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.85}
      style={{ borderRadius: 12, paddingVertical: 15, alignItems: "center", backgroundColor: duelHues.gold.base }}>
      <Text style={{ color: "#141210", fontWeight: "800", fontSize: 15 }}>{label}</Text>
    </TouchableOpacity>
  );
}

const input = {
  backgroundColor: "#0e0e11", borderColor: neutrals.border, borderWidth: 1, borderRadius: 11,
  paddingHorizontal: 14, paddingVertical: 13, color: neutrals.text, fontSize: 16,
} as const;
