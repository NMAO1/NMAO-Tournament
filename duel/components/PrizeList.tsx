import { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, Image } from "react-native";
import { neutrals, duelHues, status } from "@nmao/design-tokens";
import { myPrizes, claimPrize, type MyPrize } from "../lib/prizes";

// A competitor's sponsored prizes (offering: sponsored_prize). Claiming routes
// fulfillment to the dojo (never a minor's home). Renders nothing when empty.
export default function PrizeList({ competitorId }: { competitorId: string }) {
  const [prizes, setPrizes] = useState<MyPrize[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    myPrizes(competitorId).then((p) => { if (alive) { setPrizes(p); setLoaded(true); } });
    return () => { alive = false; };
  }, [competitorId]);

  async function claim(p: MyPrize) {
    setBusy(p.awardId);
    await claimPrize(p.awardId);
    setPrizes(await myPrizes(competitorId));
    setBusy(null);
  }

  if (!loaded || prizes.length === 0) return null;

  return (
    <>
      <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14 }}>Your prizes</Text>
      <View style={{ gap: 10 }}>
        {prizes.map((p) => {
          const claimed = p.claimStatus !== "unclaimed";
          return (
            <View
              key={p.awardId}
              style={{
                backgroundColor: neutrals.surface, borderRadius: 12,
                borderWidth: 1, borderColor: claimed ? neutrals.border : duelHues.gold.shadow,
                padding: 12, flexDirection: "row", gap: 12, alignItems: "center",
              }}
            >
              {p.imageUrl ? (
                <Image source={{ uri: p.imageUrl }} style={{ width: 48, height: 48, borderRadius: 8 }} />
              ) : (
                <View style={{ width: 48, height: 48, borderRadius: 8, backgroundColor: duelHues.gold.shadow + "55", alignItems: "center", justifyContent: "center" }}>
                  <Text style={{ fontSize: 22 }}>🏆</Text>
                </View>
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14 }} numberOfLines={1}>{p.title}</Text>
                {p.sponsorName ? <Text style={{ color: neutrals.muted2, fontSize: 11 }} numberOfLines={1}>from {p.sponsorName}</Text> : null}
                {claimed ? (
                  <Text style={{ color: status.success, fontSize: 11, fontWeight: "700" }}>{labelFor(p.claimStatus)} · ships to your dojo</Text>
                ) : null}
              </View>
              {!claimed ? (
                <TouchableOpacity
                  disabled={busy === p.awardId}
                  onPress={() => claim(p)}
                  activeOpacity={0.85}
                  style={{ borderRadius: 10, paddingVertical: 9, paddingHorizontal: 16, backgroundColor: duelHues.gold.base, opacity: busy === p.awardId ? 0.6 : 1 }}
                >
                  <Text style={{ color: "#141210", fontWeight: "800", fontSize: 13 }}>Claim</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        })}
      </View>
      <Text style={{ color: neutrals.muted2, fontSize: 11 }}>Prizes ship to your dojo — never a home address.</Text>
    </>
  );
}

function labelFor(s: string): string {
  switch (s) {
    case "claimed": return "Claimed";
    case "shipped": return "Shipped";
    case "fulfilled": return "Delivered";
    case "forfeited": return "Forfeited";
    default: return s;
  }
}
