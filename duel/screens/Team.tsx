import { useCallback, useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { neutrals, duelHues } from "@nmao/design-tokens";
import { myCompetitors, myCompetitorSchool, type MyCompetitor, type TeamMembership } from "../lib/teams";
import JoinTeam from "../components/JoinTeam";

// My Team: a competitor belongs to a team via the join funnel (code → pending →
// approved). Shows attachment state and the join flow. A pure voter (no
// competitor) sees the path to competing. Masked rosters + standings are the next
// layer. Backend: live Compete funnel (see [[competitor-school-join-funnel]]).
export default function Team({ session, onAuth }: { session: Session | null; onAuth: () => void }) {
  const [loading, setLoading] = useState(false);
  const [comp, setComp] = useState<MyCompetitor | null>(null);
  const [membership, setMembership] = useState<TeamMembership | null>(null);

  const load = useCallback(async () => {
    if (!session) { setComp(null); setMembership(null); return; }
    setLoading(true);
    const comps = await myCompetitors();
    const c = comps[0] ?? null;
    setComp(c);
    setMembership(c ? await myCompetitorSchool(c.id) : null);
    setLoading(false);
  }, [session]);

  useEffect(() => { load(); }, [load]);

  return (
    <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }}>
      {!session ? (
        <View style={{ backgroundColor: neutrals.surface, borderRadius: 14, borderWidth: 1, borderColor: neutrals.border, padding: 16, gap: 10 }}>
          <Text style={{ color: duelHues.azure.hi, fontWeight: "900", fontSize: 16 }}>Your team</Text>
          <Text style={{ color: neutrals.muted, fontSize: 13, lineHeight: 19 }}>Sign in to join a dojo / studio / club and represent them in the Arena.</Text>
          <TouchableOpacity onPress={onAuth} activeOpacity={0.85} style={{ borderRadius: 12, paddingVertical: 13, alignItems: "center", backgroundColor: duelHues.gold.base }}>
            <Text style={{ color: "#141210", fontWeight: "800", fontSize: 14 }}>Sign in</Text>
          </TouchableOpacity>
        </View>
      ) : loading ? (
        <View style={{ padding: 28, alignItems: "center" }}><ActivityIndicator color={duelHues.gold.base} /></View>
      ) : !comp ? (
        <View style={{ backgroundColor: neutrals.surface, borderRadius: 14, borderWidth: 1, borderColor: neutrals.border, padding: 16, gap: 8 }}>
          <Text style={{ color: duelHues.azure.hi, fontWeight: "900", fontSize: 16 }}>You're here as a voter</Text>
          <Text style={{ color: neutrals.muted, fontSize: 13, lineHeight: 19 }}>
            Welcome to the crowd — your votes shape every duel. To compete yourself, you'll create a competitor profile and join a team. That's coming to Duel soon.
          </Text>
        </View>
      ) : membership?.status === "confirmed" ? (
        <View style={{ backgroundColor: neutrals.surface, borderRadius: 14, borderWidth: 1, borderColor: neutrals.border, padding: 16, gap: 6 }}>
          <Text style={{ color: duelHues.azure.hi, fontWeight: "800", fontSize: 12, letterSpacing: 1 }}>YOUR TEAM</Text>
          <Text style={{ color: neutrals.text, fontWeight: "900", fontSize: 18 }}>{membership.school_name ?? "Your team"}</Text>
          <Text style={{ color: neutrals.muted, fontSize: 13 }}>Competing as {comp.first_name} {comp.last_name}. You represent them in the Arena.</Text>
        </View>
      ) : membership?.status === "pending" ? (
        <View style={{ backgroundColor: neutrals.surface, borderRadius: 14, borderWidth: 1, borderColor: duelHues.gold.shadow, padding: 16, gap: 6 }}>
          <Text style={{ color: duelHues.gold.hi, fontWeight: "800", fontSize: 12, letterSpacing: 1 }}>AWAITING APPROVAL</Text>
          <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 15 }}>Your request is in{membership.school_name ? ` with ${membership.school_name}` : ""}.</Text>
          <Text style={{ color: neutrals.muted, fontSize: 13 }}>Your instructor just needs to approve you. You'll be on the team as soon as they do.</Text>
        </View>
      ) : (
        <JoinTeam competitorId={comp.id} onJoined={load} />
      )}

      {/* Roster + standings — next layer (masked roster, dojo-vs-dojo). */}
      {session && comp && membership?.status === "confirmed" ? (
        <>
          <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14 }}>Roster</Text>
          <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 16 }}>
            <Text style={{ color: neutrals.muted2, fontSize: 12 }}>Teammates (masked names + profile shots) will list here.</Text>
          </View>
          <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14 }}>Team standings</Text>
          <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 16 }}>
            <Text style={{ color: neutrals.muted2, fontSize: 12 }}>Dojo-vs-dojo standings (next layer — BLUEPRINT §2 / spec §9).</Text>
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}
