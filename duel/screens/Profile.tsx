import { View, Text, ScrollView, TouchableOpacity } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { neutrals, hues } from "@nmao/design-tokens";
import { signOutUser } from "../lib/auth";

// SKELETON — Profile: rating, win/streak, living frame, voter stats (votes cast,
// streak, "called it" accuracy — surfaced from voter_stats), sticker book, and
// Safety & Contact (support@nmao.us) + sign out. A pure voter sees voter stats
// without any competitor record.
export default function Profile({ session, onAuth }: { session: Session | null; onAuth: () => void }) {
  const stat = (label: string, value: string, hue: string) => (
    <View style={{ flex: 1, backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 14, alignItems: "center", gap: 2 }}>
      <Text style={{ color: hue, fontWeight: "900", fontSize: 20 }}>{value}</Text>
      <Text style={{ color: neutrals.muted2, fontSize: 10 }}>{label}</Text>
    </View>
  );
  return (
    <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {stat("RATING", "—", hues.sapphire.hi)}
        {stat("WIN STREAK", "—", hues.ruby.hi)}
        {stat("CALLED IT", "—", hues.gold.hi)}
      </View>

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
            <Text style={{ color: hues.ruby.hi, fontWeight: "700", fontSize: 13 }}>Sign out</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity onPress={onAuth} activeOpacity={0.85}
          style={{ marginTop: 4, borderRadius: 12, paddingVertical: 14, alignItems: "center", backgroundColor: hues.gold.base }}>
          <Text style={{ color: "#141210", fontWeight: "800", fontSize: 15 }}>Create a free account · Sign in</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}
