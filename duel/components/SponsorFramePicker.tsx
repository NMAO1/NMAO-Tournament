import { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, Image } from "react-native";
import { neutrals, duelHues } from "@nmao/design-tokens";
import { availableSponsorFrames, setEquippedSponsorFrame, type AvailableFrame } from "../lib/frames";

// Lets a competitor equip ONE sponsor-provided branded frame (custom_frame
// offering). Renders nothing when no frames are available to this competitor,
// so it stays invisible until a sponsor with the entitlement exists.
export default function SponsorFramePicker({ competitorId }: { competitorId: string }) {
  const [frames, setFrames] = useState<AvailableFrame[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    availableSponsorFrames(competitorId).then((f) => { if (alive) { setFrames(f); setLoaded(true); } });
    return () => { alive = false; };
  }, [competitorId]);

  async function toggle(f: AvailableFrame) {
    setBusy(f.id);
    await setEquippedSponsorFrame(competitorId, f.equipped ? null : f.id);
    setFrames(await availableSponsorFrames(competitorId));
    setBusy(null);
  }

  if (!loaded || frames.length === 0) return null;

  return (
    <>
      <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14 }}>Sponsor frames</Text>
      <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 12, gap: 10 }}>
        <Text style={{ color: neutrals.muted, fontSize: 12, lineHeight: 18 }}>
          Equip a sponsor frame to ring your duels with their brand — everyone who watches sees it. One at a time.
        </Text>
        {frames.map((f) => (
          <View
            key={f.id}
            style={{
              flexDirection: "row", alignItems: "center", gap: 10,
              borderWidth: 1, borderColor: f.equipped ? f.accentColor : neutrals.border,
              borderRadius: 10, padding: 10, backgroundColor: f.equipped ? f.accentColor + "18" : neutrals.bg,
            }}
          >
            {f.logoUrl ? (
              <Image source={{ uri: f.logoUrl }} style={{ width: 28, height: 28, borderRadius: 6 }} />
            ) : (
              <View style={{ width: 28, height: 28, borderRadius: 6, backgroundColor: f.accentColor }} />
            )}
            <View style={{ flex: 1 }}>
              <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 13 }} numberOfLines={1}>{f.label}</Text>
              <Text style={{ color: neutrals.muted2, fontSize: 11 }} numberOfLines={1}>{f.sponsorName}</Text>
            </View>
            <TouchableOpacity
              disabled={busy === f.id}
              onPress={() => toggle(f)}
              activeOpacity={0.85}
              style={{
                borderRadius: 8, paddingVertical: 8, paddingHorizontal: 14,
                backgroundColor: f.equipped ? neutrals.surface2 : duelHues.gold.base,
                borderWidth: 1, borderColor: f.equipped ? f.accentColor : duelHues.gold.shadow,
                opacity: busy === f.id ? 0.6 : 1,
              }}
            >
              <Text style={{ color: f.equipped ? f.accentColor : "#141210", fontWeight: "800", fontSize: 12 }}>
                {f.equipped ? "Equipped" : "Equip"}
              </Text>
            </TouchableOpacity>
          </View>
        ))}
      </View>
    </>
  );
}
