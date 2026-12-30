import { View, Text, ScrollView, TouchableOpacity, Linking } from "react-native";
import { neutrals, duelHues } from "@nmao/design-tokens";
import { Metal, Spectrum, MetalButton, MetalSeam, displayFont, glowStyle } from "../lib/ui";

// First-run agreement (Apple Guideline 1.2 — user-generated content). The app
// shows real martial-arts videos and crowd voting, so every user must accept the
// rules before they can use it. Zero tolerance for objectionable content and
// abusive behavior; tools to report + block; a 24h moderation commitment.
// Staged as a cinematic cover (the app's first impression), not a legal wall.
export default function Eula({ onAccept }: { onAccept: () => void }) {
  const Rule = ({ children }: { children: React.ReactNode }) => (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <Text style={{ color: duelHues.gold.base, fontSize: 13 }}>•</Text>
      <Text style={{ color: neutrals.muted, fontSize: 13, lineHeight: 20, flex: 1 }}>{children}</Text>
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: neutrals.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 14 }}>
        {/* Cover — spectrum wash + stamped gold wordmark + promise */}
        <View style={{ paddingTop: 54, paddingBottom: 26, paddingHorizontal: 22, alignItems: "center", overflow: "hidden" }}>
          <Spectrum style={{ position: "absolute", top: 0, left: 0, right: 0, height: 150, opacity: 0.14 }} />
          <Metal hue="gold" style={[{ width: 56, height: 56, borderRadius: 999, alignItems: "center", justifyContent: "center", marginBottom: 14 }, glowStyle(duelHues.gold.base, 20, 0.5)]}>
            <Text style={{ fontSize: 24 }}>⚔️</Text>
          </Metal>
          <Text style={{ color: duelHues.gold.hi, fontFamily: displayFont, fontWeight: "700", fontSize: 30, letterSpacing: 2 }}>DUELIVERSE</Text>
          <MetalSeam hue="gold" height={2} style={{ width: 120, marginTop: 8 }} />
          <Text style={{ color: neutrals.text, fontSize: 15, marginTop: 14, textAlign: "center", fontStyle: "italic" }}>
            The crowd decides. Every duel.
          </Text>
        </View>

        <View style={{ paddingHorizontal: 22, gap: 14 }}>
          <Text style={{ color: neutrals.text, fontFamily: displayFont, fontWeight: "700", fontSize: 22 }}>Community rules</Text>
          <Text style={{ color: neutrals.muted, fontSize: 14, lineHeight: 21 }}>
            Dueliverse shows videos from real people and lets the crowd vote. To keep it safe —
            especially for the young athletes who compete here — everyone agrees to these rules
            before using the app.
          </Text>

          <View style={{ backgroundColor: neutrals.surface, borderRadius: 14, borderWidth: 1, borderColor: duelHues.crimson.shadow, padding: 16, gap: 12, marginTop: 4 }}>
            <Text style={{ color: duelHues.crimson.hi, fontWeight: "900", fontSize: 13, letterSpacing: 1 }}>ZERO TOLERANCE</Text>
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

          <TouchableOpacity onPress={() => Linking.openURL("https://nmao.us/terms").catch(() => {})}>
            <Text style={{ color: duelHues.azure.hi, fontSize: 13, textDecorationLine: "underline" }}>Read the full Terms & Privacy Policy</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      <View style={{ padding: 18, paddingBottom: 30, borderTopWidth: 1, borderTopColor: neutrals.border, backgroundColor: neutrals.surface }}>
        <MetalButton label="I agree — enter Dueliverse" hue="gold" onPress={onAccept} />
        <Text style={{ color: neutrals.muted2, fontSize: 11, textAlign: "center", marginTop: 8 }}>
          By tapping Agree you accept the community rules and zero-tolerance policy.
        </Text>
      </View>
    </View>
  );
}
