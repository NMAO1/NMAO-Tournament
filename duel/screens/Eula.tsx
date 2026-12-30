import { View, Text, ScrollView, TouchableOpacity, Linking } from "react-native";
import { neutrals, duelHues } from "@nmao/design-tokens";

// First-run agreement (Apple Guideline 1.2 — user-generated content). The app
// shows real martial-arts videos and crowd voting, so every user must accept the
// rules before they can use it. Zero tolerance for objectionable content and
// abusive behavior; tools to report + block; a 24h moderation commitment.
export default function Eula({ onAccept }: { onAccept: () => void }) {
  const Rule = ({ children }: { children: React.ReactNode }) => (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <Text style={{ color: duelHues.gold.base, fontSize: 13 }}>•</Text>
      <Text style={{ color: neutrals.muted, fontSize: 13, lineHeight: 20, flex: 1 }}>{children}</Text>
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: neutrals.bg }}>
      <ScrollView contentContainerStyle={{ padding: 22, paddingTop: 48, gap: 14 }}>
        <Text style={{ color: duelHues.gold.base, fontWeight: "900", fontSize: 13, letterSpacing: 2 }}>DUELIVERSE</Text>
        <Text style={{ color: neutrals.text, fontWeight: "900", fontSize: 24 }}>Community rules</Text>
        <Text style={{ color: neutrals.muted, fontSize: 14, lineHeight: 21 }}>
          Dueliverse shows videos from real people and lets the crowd vote. To keep it safe —
          especially for the young athletes who compete here — everyone agrees to these rules
          before using the app.
        </Text>

        <View style={{ backgroundColor: neutrals.surface, borderRadius: 14, borderWidth: 1, borderColor: neutrals.border, padding: 16, gap: 12, marginTop: 4 }}>
          <Text style={{ color: duelHues.crimson.hi, fontWeight: "800", fontSize: 13, letterSpacing: 0.5 }}>ZERO TOLERANCE</Text>
          <Rule>No objectionable content: nothing sexual, violent-beyond-the-sport, hateful, or demeaning — and nothing involving a minor inappropriately.</Rule>
          <Rule>No harassment, bullying, threats, or abuse of other members.</Rule>
          <Rule>Only your own, unedited performance. No impersonation, stolen footage, or reused clips.</Rule>
          <Rule>Report anything that breaks these rules — every report is reviewed, and content can be hidden pending review.</Rule>
          <Rule>Block any member you don't want to see or be matched with.</Rule>
        </View>

        <Text style={{ color: neutrals.muted2, fontSize: 12, lineHeight: 19, marginTop: 2 }}>
          We remove content and ban accounts that break these rules. Reports are acted on within
          24 hours. False or abusive reporting can itself lead to penalties or suspension.
        </Text>

        <TouchableOpacity onPress={() => Linking.openURL("https://nmao.us/terms")}>
          <Text style={{ color: duelHues.azure.hi, fontSize: 13, textDecorationLine: "underline" }}>Read the full Terms & Privacy Policy</Text>
        </TouchableOpacity>
      </ScrollView>

      <View style={{ padding: 18, paddingBottom: 30, borderTopWidth: 1, borderTopColor: neutrals.border, backgroundColor: neutrals.surface }}>
        <TouchableOpacity onPress={onAccept} activeOpacity={0.85}
          style={{ borderRadius: 12, paddingVertical: 15, alignItems: "center", backgroundColor: duelHues.gold.base }}>
          <Text style={{ color: "#141210", fontWeight: "800", fontSize: 15 }}>I agree — enter Dueliverse</Text>
        </TouchableOpacity>
        <Text style={{ color: neutrals.muted2, fontSize: 11, textAlign: "center", marginTop: 8 }}>
          By tapping Agree you accept the community rules and zero-tolerance policy.
        </Text>
      </View>
    </View>
  );
}
