import { useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, Alert } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { neutrals, duelHues } from "@nmao/design-tokens";
import { supabase } from "../lib/supabase";
import { signOutUser } from "../lib/auth";
import { myCompetitors, type MyCompetitor } from "../lib/teams";
import SponsorFramePicker from "../components/SponsorFramePicker";
import PrizeList from "../components/PrizeList";
import GiveawayList from "../components/GiveawayList";
import ChallengeList from "../components/ChallengeList";

// SKELETON — Profile: rating, win/streak, living frame, voter stats (votes cast,
// streak, "called it" accuracy — surfaced from voter_stats), sticker book, and
// Safety & Contact (support@nmao.us) + sign out. A pure voter sees voter stats
// without any competitor record, plus a CTA to become a competitor (onBecome →
// the Onboard sheet). A signed-in competitor sees their profile summary instead.
export default function Profile({ session, onAuth, onBecome }: { session: Session | null; onAuth: () => void; onBecome: () => void }) {
  const [comp, setComp] = useState<MyCompetitor | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [deleting, setDeleting] = useState(false);

  function confirmDelete() {
    Alert.alert(
      "Delete your account?",
      "This permanently deletes your Dueliverse account and removes your personal data and videos. This can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Continue", style: "destructive", onPress: confirmDeleteFinal },
      ],
    );
  }
  function confirmDeleteFinal() {
    Alert.alert(
      "Are you sure?",
      "Last chance — your account and data will be permanently removed.",
      [
        { text: "Keep my account", style: "cancel" },
        {
          text: "Permanently delete",
          style: "destructive",
          onPress: async () => {
            setDeleting(true);
            const { data, error } = await supabase.functions.invoke("delete-account", { body: {} });
            setDeleting(false);
            const failed = !!error || (data && (data as { ok?: boolean }).ok === false);
            if (failed) {
              Alert.alert("Couldn't delete", error?.message || (data as { error?: string })?.error || "Please contact support@nmao.us.");
              return;
            }
            await signOutUser();
            Alert.alert("Account deleted", "Your account and data have been removed.");
          },
        },
      ],
    );
  }

  useEffect(() => {
    let alive = true;
    if (!session) { setComp(null); setLoaded(false); return; }
    setLoaded(false);
    myCompetitors().then((list) => { if (alive) { setComp(list[0] ?? null); setLoaded(true); } });
    return () => { alive = false; };
  }, [session]);

  const stat = (label: string, value: string, hue: string) => (
    <View style={{ flex: 1, backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 14, alignItems: "center", gap: 2 }}>
      <Text style={{ color: hue, fontWeight: "900", fontSize: 20 }}>{value}</Text>
      <Text style={{ color: neutrals.muted2, fontSize: 10 }}>{label}</Text>
    </View>
  );
  return (
    <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {stat("RATING", "—", duelHues.azure.hi)}
        {stat("WIN STREAK", "—", duelHues.crimson.hi)}
        {stat("CALLED IT", "—", duelHues.gold.hi)}
      </View>

      {/* Competitor status / become-a-competitor CTA (signed-in only) */}
      {session ? (
        comp ? (
          <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 16, gap: 4 }}>
            <Text style={{ color: duelHues.azure.hi, fontWeight: "800", fontSize: 13, letterSpacing: 0.5 }}>COMPETING AS</Text>
            <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 16 }}>{comp.first_name} {comp.last_name}</Text>
            <Text style={{ color: neutrals.muted2, fontSize: 12 }}>{comp.declared_rank || "Rank not set"}</Text>
          </View>
        ) : loaded ? (
          <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 16, gap: 10 }}>
            <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 15 }}>Ready to step into the Arena?</Text>
            <Text style={{ color: neutrals.muted, fontSize: 13, lineHeight: 19 }}>You're here as a voter. Become a competitor to challenge others and have the crowd vote on your duels.</Text>
            <TouchableOpacity onPress={onBecome} activeOpacity={0.85}
              style={{ borderRadius: 12, paddingVertical: 13, alignItems: "center", backgroundColor: duelHues.gold.base }}>
              <Text style={{ color: "#141210", fontWeight: "800", fontSize: 14 }}>Become a competitor</Text>
            </TouchableOpacity>
          </View>
        ) : null
      ) : null}

      {/* Equip a sponsor frame (renders only when one is available to this competitor). */}
      {session && comp ? <SponsorFramePicker competitorId={comp.id} /> : null}

      {/* Sponsored prizes won (renders only when the competitor has any). */}
      {session && comp ? <PrizeList competitorId={comp.id} /> : null}

      {/* Sponsor challenges with live progress (renders only when any are active). */}
      {session && comp ? <ChallengeList competitorId={comp.id} /> : null}

      {/* Open sponsor giveaways (renders only when there are any). */}
      {session && comp ? <GiveawayList competitorId={comp.id} /> : null}

      <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14 }}>Voter stats</Text>
      <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 16 }}>
        <Text style={{ color: neutrals.muted2, fontSize: 12 }}>Votes cast, daily streak, Sharp-Eye accuracy (voter_stats) — skeleton.</Text>
      </View>

      <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14 }}>Safety &amp; contact</Text>
      <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 16 }}>
        <Text style={{ color: neutrals.muted, fontSize: 12 }}>Report a duel · Blocked accounts · support@nmao.us</Text>
      </View>

      {session ? (
        <View style={{ gap: 6, marginTop: 4 }}>
          <Text style={{ color: neutrals.muted2, fontSize: 12, textAlign: "center" }}>Signed in as {session.user.email ?? "you"}</Text>
          <TouchableOpacity onPress={() => signOutUser()} style={{ padding: 12, alignItems: "center" }}>
            <Text style={{ color: duelHues.crimson.hi, fontWeight: "700", fontSize: 13 }}>Sign out</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={confirmDelete} disabled={deleting} style={{ padding: 10, alignItems: "center" }}>
            <Text style={{ color: neutrals.muted2, fontSize: 12, textDecorationLine: "underline" }}>
              {deleting ? "Deleting…" : "Delete my account"}
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity onPress={onAuth} activeOpacity={0.85}
          style={{ marginTop: 4, borderRadius: 12, paddingVertical: 14, alignItems: "center", backgroundColor: duelHues.gold.base }}>
          <Text style={{ color: "#141210", fontWeight: "800", fontSize: 15 }}>Create a free account · Sign in</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}
