import { useEffect, useState } from "react";
import { View, Text, Image } from "react-native";
import { neutrals, duelHues, status } from "@nmao/design-tokens";
import { mySponsorChallenges, metricLabel, type SponsorChallenge } from "../lib/challenges";

// Active sponsor-branded challenges with this competitor's live progress
// (offering: sponsored_challenge). Reading evaluates + grants the reward on the
// backend; here we just show the progress bar + completion. Renders nothing when
// there are no active challenges.
export default function ChallengeList({ competitorId }: { competitorId: string }) {
  const [rows, setRows] = useState<SponsorChallenge[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let alive = true;
    mySponsorChallenges(competitorId).then((c) => { if (alive) { setRows(c); setLoaded(true); } });
    return () => { alive = false; };
  }, [competitorId]);

  if (!loaded || rows.length === 0) return null;

  return (
    <>
      <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14 }}>Sponsor challenges</Text>
      <View style={{ gap: 10 }}>
        {rows.map((c) => {
          const pct = c.target > 0 ? Math.min(1, c.progress / c.target) : 0;
          const reward = c.rewardPrize || (c.rewardBadge ? `${c.rewardBadge} badge` : null);
          return (
            <View
              key={c.id}
              style={{
                backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1,
                borderColor: c.completed ? status.success : duelHues.gold.shadow,
                padding: 12, gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
                {c.imageUrl ? (
                  <Image source={{ uri: c.imageUrl }} style={{ width: 40, height: 40, borderRadius: 8 }} />
                ) : (
                  <View style={{ width: 40, height: 40, borderRadius: 8, backgroundColor: duelHues.gold.shadow + "55", alignItems: "center", justifyContent: "center" }}>
                    <Text style={{ fontSize: 20 }}>🎯</Text>
                  </View>
                )}
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14 }} numberOfLines={1}>{c.title}</Text>
                  {c.sponsorName ? <Text style={{ color: neutrals.muted2, fontSize: 11 }} numberOfLines={1}>from {c.sponsorName}</Text> : null}
                </View>
                {c.completed ? (
                  <View style={{ borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10, backgroundColor: status.success + "22" }}>
                    <Text style={{ color: status.success, fontWeight: "800", fontSize: 11 }}>✓ Done</Text>
                  </View>
                ) : null}
              </View>

              {/* progress bar */}
              <View style={{ height: 8, borderRadius: 999, backgroundColor: neutrals.border, overflow: "hidden" }}>
                <View style={{ width: `${Math.round(pct * 100)}%`, height: 8, backgroundColor: c.completed ? status.success : duelHues.gold.base }} />
              </View>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={{ color: neutrals.muted2, fontSize: 11 }}>{c.progress} / {c.target} {metricLabel(c.metric)}</Text>
                {reward ? (
                  <Text style={{ color: c.completed ? status.success : duelHues.gold.base, fontSize: 11, fontWeight: "700" }} numberOfLines={1}>
                    {c.completed ? `Earned: ${reward}` : `Reward: ${reward}`}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>
    </>
  );
}
