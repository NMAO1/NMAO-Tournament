import { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, Image, Linking, Modal } from "react-native";
import { neutrals, duelHues } from "@nmao/design-tokens";
import { sponsorImpression, sponsorAdWatch, sponsorClick, type Sponsor } from "../lib/sponsor";

// =====================================================================
// SponsorAd — the Arena sponsor interstitial (ad_space). Mirrors Compete's
// pattern (duel_sponsor → impression → ad_view/ad_complete/ad_skip, click
// tracking), but tasteful for a crowd with minors: skippable after min_seconds,
// no autoplay surprises, brand-safe (creative is staff-reviewed before it goes
// active), and frequency-capped by the caller (see Arena).
//
// NOTE: Dueliverse is core-RN (no expo-video), so this renders the sponsor as a
// branded card rather than playing sponsor.videoUrl. When Dueliverse adds its
// video layer (expo-video — a native dep + rebuild, same work as real duel
// clips, Brad-gated), swap this card for a <VideoView player={…} /> and use the
// player's playToEnd → ad_complete. The data/tracking/skip/cap contract here
// does not change.
// =====================================================================

export default function SponsorAd({ sponsor, onDone }: { sponsor: Sponsor; onDone: () => void }) {
  const [remaining, setRemaining] = useState(Math.max(1, sponsor.minSeconds));

  useEffect(() => {
    sponsorImpression(sponsor.id);                 // weighted impression count
    sponsorAdWatch(sponsor.id, "ad_view");         // analytics: a view began
  }, [sponsor.id]);

  useEffect(() => {
    if (remaining <= 0) return;
    const t = setTimeout(() => setRemaining((r) => r - 1), 1000);
    return () => clearTimeout(t);
  }, [remaining]);

  const canSkip = remaining <= 0;
  const watched = Math.max(1, sponsor.minSeconds) - remaining;

  function finish(kind: "ad_skip" | "ad_complete") {
    sponsorAdWatch(sponsor.id, kind, watched);
    onDone();
  }

  function learnMore() {
    if (!sponsor.clickUrl) return;
    sponsorClick("ad_click", { adId: sponsor.id });
    Linking.openURL(sponsor.clickUrl).catch(() => {});
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => { if (canSkip) finish("ad_skip"); }}>
      <View style={{ flex: 1, backgroundColor: "rgba(10,9,12,0.94)", alignItems: "center", justifyContent: "center", padding: 28 }}>
        <Text style={{ color: neutrals.muted2, fontSize: 10, letterSpacing: 3, textTransform: "uppercase", marginBottom: 18 }}>Presented by</Text>

        <View style={{ width: "100%", maxWidth: 340, backgroundColor: neutrals.surface, borderRadius: 20, borderWidth: 1, borderColor: neutrals.border, overflow: "hidden" }}>
          <View style={{ height: 150, backgroundColor: neutrals.surface2, alignItems: "center", justifyContent: "center" }}>
            {sponsor.logoUrl ? (
              <Image source={{ uri: sponsor.logoUrl }} style={{ width: 120, height: 120, borderRadius: 16 }} resizeMode="contain" />
            ) : (
              <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: duelHues.gold.base, opacity: 0.95 }} />
            )}
          </View>
          <View style={{ padding: 20, gap: 8 }}>
            <Text style={{ color: neutrals.text, fontWeight: "900", fontSize: 20 }}>{sponsor.name}</Text>
            {sponsor.tagline ? <Text style={{ color: neutrals.muted, fontSize: 14, lineHeight: 20 }}>{sponsor.tagline}</Text> : null}
            {sponsor.clickUrl ? (
              <TouchableOpacity onPress={learnMore} activeOpacity={0.85}
                style={{ marginTop: 6, borderRadius: 12, paddingVertical: 13, alignItems: "center", backgroundColor: duelHues.gold.base }}>
                <Text style={{ color: "#141210", fontWeight: "800", fontSize: 14 }}>Learn more ›</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        <TouchableOpacity disabled={!canSkip} onPress={() => finish("ad_skip")} activeOpacity={0.8}
          style={{ marginTop: 22, borderRadius: 10, paddingHorizontal: 20, paddingVertical: 11, backgroundColor: canSkip ? "rgba(233,193,90,0.95)" : "rgba(255,255,255,0.12)" }}>
          <Text style={{ color: canSkip ? "#141210" : neutrals.muted, fontWeight: "800", fontSize: 13 }}>
            {canSkip ? "Skip ›" : `Skip in ${remaining}s`}
          </Text>
        </TouchableOpacity>

        <Text style={{ color: neutrals.muted2, fontSize: 10, marginTop: 14, textAlign: "center", maxWidth: 260, lineHeight: 15 }}>
          Sponsors keep Dueliverse free. Ads are reviewed to stay family-friendly.
        </Text>
      </View>
    </Modal>
  );
}
