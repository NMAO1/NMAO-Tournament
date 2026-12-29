import { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, Image } from "react-native";
import { neutrals, duelHues, status } from "@nmao/design-tokens";
import { openGiveaways, enterGiveaway, type Giveaway } from "../lib/giveaways";

// Open sponsor giveaways a competitor can claim (offering: giveaway_sampling).
// Entering reserves a spot while supplies last; fulfillment routes to the dojo
// (never a minor's home). Renders nothing when there are no open giveaways.
export default function GiveawayList({ competitorId }: { competitorId: string }) {
  const [giveaways, setGiveaways] = useState<Giveaway[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    openGiveaways(competitorId).then((g) => { if (alive) { setGiveaways(g); setLoaded(true); } });
    return () => { alive = false; };
  }, [competitorId]);

  async function enter(g: Giveaway) {
    setBusy(g.id);
    setMsg(null);
    const r = await enterGiveaway(g.id, competitorId);
    if (!r.ok) setMsg(r.error || "Couldn't enter — try again.");
    setGiveaways(await openGiveaways(competitorId));
    setBusy(null);
  }

  if (!loaded || giveaways.length === 0) return null;

  return (
    <>
      <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14 }}>Giveaways</Text>
      <View style={{ gap: 10 }}>
        {giveaways.map((g) => {
          const soldOut = g.remaining <= 0 && !g.entered;
          return (
            <View
              key={g.id}
              style={{
                backgroundColor: neutrals.surface, borderRadius: 12,
                borderWidth: 1, borderColor: g.entered ? duelHues.azure.shadow : duelHues.gold.shadow,
                padding: 12, flexDirection: "row", gap: 12, alignItems: "center",
              }}
            >
              {g.imageUrl ? (
                <Image source={{ uri: g.imageUrl }} style={{ width: 48, height: 48, borderRadius: 8 }} />
              ) : (
                <View style={{ width: 48, height: 48, borderRadius: 8, backgroundColor: duelHues.gold.shadow + "55", alignItems: "center", justifyContent: "center" }}>
                  <Text style={{ fontSize: 22 }}>🎁</Text>
                </View>
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14 }} numberOfLines={1}>{g.title}</Text>
                {g.sponsorName ? <Text style={{ color: neutrals.muted2, fontSize: 11 }} numberOfLines={1}>from {g.sponsorName}</Text> : null}
                {g.entered ? (
                  <Text style={{ color: status.success, fontSize: 11, fontWeight: "700" }}>Entered — ships to your dojo</Text>
                ) : (
                  <Text style={{ color: neutrals.muted, fontSize: 11 }}>{g.remaining} left</Text>
                )}
              </View>
              {!g.entered ? (
                <TouchableOpacity
                  disabled={busy === g.id || soldOut}
                  onPress={() => enter(g)}
                  activeOpacity={0.85}
                  style={{
                    borderRadius: 10, paddingVertical: 9, paddingHorizontal: 16,
                    backgroundColor: soldOut ? neutrals.surface2 : duelHues.gold.base,
                    opacity: busy === g.id ? 0.6 : 1,
                  }}
                >
                  <Text style={{ color: soldOut ? neutrals.muted2 : "#141210", fontWeight: "800", fontSize: 13 }}>
                    {soldOut ? "Claimed" : "Enter"}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          );
        })}
      </View>
      {msg ? <Text style={{ color: status.danger, fontSize: 12 }}>{msg}</Text> : null}
      <Text style={{ color: neutrals.muted2, fontSize: 11 }}>Giveaways ship to your dojo — never a home address.</Text>
    </>
  );
}
