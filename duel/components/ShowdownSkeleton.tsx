import { View } from "react-native";
import { neutrals, duelHues } from "@nmao/design-tokens";
import { Metal, MetalSeam, Shimmer, SkelBlock, glowStyle } from "../lib/ui";

// Branded loading state for the Arena — a shimmer placeholder that mirrors the
// VoteCard showdown (LIVE banner, two corner panes + VS medallion, charge bar,
// vote buttons) so the live queue "develops into" the real card instead of
// snapping in after a bare spinner. Layout/metrics track VoteCard so the swap
// is seamless. Static (no video/data); the sweep conveys that it's loading.
export default function ShowdownSkeleton() {
  return (
    <Shimmer
      style={{
        backgroundColor: neutrals.surface,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: neutrals.border,
        padding: 14,
      }}
    >
      <View style={{ gap: 14 }}>
        {/* Banner: LIVE dot + label bars · vote-count bar */}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
            <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: duelHues.crimson.base, opacity: 0.6 }} />
            <SkelBlock style={{ width: 42, height: 10 }} />
            <SkelBlock style={{ width: 54, height: 9 }} />
          </View>
          <SkelBlock style={{ width: 58, height: 12 }} />
        </View>

        {/* Two corner panes + the VS medallion over the seam */}
        <View style={{ flexDirection: "row", gap: 12 }}>
          <Pane />
          <Pane />
          <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 62, alignItems: "center" }}>
            <Metal hue="gold" style={[{ width: 46, height: 46, borderRadius: 999, borderWidth: 2, borderColor: neutrals.bg, opacity: 0.85 }, glowStyle(duelHues.gold.base, 10, 0.4)]} />
          </View>
        </View>

        {/* Charge bar */}
        <SkelBlock style={{ height: 9, borderRadius: 999 }} />

        {/* Vote buttons */}
        <View style={{ flexDirection: "row", gap: 10 }}>
          <SkelBlock style={{ flex: 1, height: 46, borderRadius: 13 }} />
          <SkelBlock style={{ flex: 1, height: 46, borderRadius: 13 }} />
        </View>
      </View>
    </Shimmer>
  );
}

// One corner: a 170px media block with a corner tag + lower-third name/school
// bars, capped by a neutral seam — matches VoteCard's ClipPane footprint.
function Pane() {
  return (
    <View style={{ flex: 1, borderRadius: 14, borderWidth: 1.5, borderColor: neutrals.border, overflow: "hidden" }}>
      <View style={{ height: 170, backgroundColor: neutrals.surface2 }}>
        <SkelBlock style={{ position: "absolute", top: 8, left: 8, width: 64, height: 16, borderRadius: 5, backgroundColor: neutrals.border }} />
        <View style={{ position: "absolute", left: 10, right: 10, bottom: 9, gap: 5 }}>
          <SkelBlock style={{ width: "70%", height: 12, backgroundColor: neutrals.border }} />
          <SkelBlock style={{ width: "45%", height: 9, backgroundColor: neutrals.border }} />
        </View>
      </View>
      <MetalSeam hue="azure" height={3} style={{ opacity: 0.35 }} />
    </View>
  );
}
