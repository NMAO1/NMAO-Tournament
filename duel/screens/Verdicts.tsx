import { useEffect, useRef, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, RefreshControl, ActivityIndicator } from "react-native";
import type { Session } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import * as Haptics from "expo-haptics";
import { neutrals, duelHues, status } from "@nmao/design-tokens";
import { myDuelSettledVotes, myDuelVoterStats, type SettledVote } from "../lib/duel";
import { Metal, MetalSeam, Spectrum, displayFont, glowStyle, AnimatedCount } from "../lib/ui";

// =====================================================================
// Verdicts — the payoff half of the vote loop. A voter watches, unlocks, and
// votes in the Arena; this is where they find out whether the crowd agreed.
// Lists every settled duel they voted on (newest first) with "Called it ✓ /
// Missed", and opens the full Reveal ceremony on tap. New-since-last-seen
// verdicts drive a one-time celebratory header: how many they just called and
// their call-rate ticking up (the "bump"). Seen-state is a local high-water mark
// (the newest settledAt the voter has looked at) kept in SecureStore.
// =====================================================================

export const VERDICTS_SEEN_KEY = "duel_verdicts_seen_at";

function rel(iso: string): string {
  const t = new Date(iso).getTime();
  if (!t) return "";
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

export default function Verdicts({ session, onOpen, onClose }: {
  session: Session | null;
  onOpen: (v: { duelId: string; calledIt: boolean | null }) => void;
  onClose: () => void;
}) {
  const [votes, setVotes] = useState<SettledVote[] | null>(null);
  const [streak, setStreak] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  // Captured ONCE per open so the header "new" math is stable while the seen
  // high-water mark is advanced underneath it.
  const seenAt = useRef<string | null | undefined>(undefined);
  const [newInfo, setNewInfo] = useState<{ count: number; correct: number; qualified: number; accBefore: number | null; accAfter: number | null } | null>(null);

  async function fetchAll(isRefresh = false) {
    if (!session) { setVotes([]); return; }
    if (isRefresh) setRefreshing(true);
    if (seenAt.current === undefined) {
      seenAt.current = await SecureStore.getItemAsync(VERDICTS_SEEN_KEY).catch(() => null);
    }
    const [list, stats] = await Promise.all([myDuelSettledVotes(), myDuelVoterStats()]);
    setVotes(list);
    setStreak(stats?.dayStreak ?? 0);

    // Overall call-rate from the list (mirrors my_duel_voter_stats).
    const qualified = list.filter((v) => v.calledIt !== null).length;
    const correct = list.filter((v) => v.calledIt === true).length;
    const accAfter = qualified > 0 ? Math.round((correct / qualified) * 100) : null;

    // The "new since last seen" slice → the celebratory header + accuracy bump.
    const seen = seenAt.current;
    const fresh = seen ? list.filter((v) => v.settledAt > seen) : list;
    const nQual = fresh.filter((v) => v.calledIt !== null).length;
    const nCorrect = fresh.filter((v) => v.calledIt === true).length;
    if (fresh.length > 0) {
      const beforeQual = qualified - nQual;
      const beforeCorrect = correct - nCorrect;
      const accBefore = beforeQual > 0 ? Math.round((beforeCorrect / beforeQual) * 100) : accAfter;
      setNewInfo({ count: fresh.length, correct: nCorrect, qualified: nQual, accBefore, accAfter });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } else {
      setNewInfo(null);
    }

    // Advance the high-water mark to the newest verdict now that it's been shown.
    if (list.length > 0) {
      const newest = list.reduce((m, v) => (v.settledAt > m ? v.settledAt : m), list[0].settledAt);
      SecureStore.setItemAsync(VERDICTS_SEEN_KEY, newest).catch(() => {});
    }
    if (isRefresh) setRefreshing(false);
  }

  useEffect(() => { fetchAll(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  return (
    <View style={{ flex: 1, backgroundColor: neutrals.bg }}>
      {/* chrome */}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 50, paddingHorizontal: 18, paddingBottom: 10 }}>
        <Text style={{ color: neutrals.text, fontFamily: displayFont, fontWeight: "700", fontSize: 22 }}>Your Verdicts</Text>
        <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: neutrals.border, backgroundColor: neutrals.surface }}>
          <Text style={{ color: neutrals.muted, fontSize: 18, fontWeight: "700", lineHeight: 20 }}>✕</Text>
        </TouchableOpacity>
      </View>

      {votes === null ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator color={duelHues.gold.base} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 36, gap: 12 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchAll(true)} tintColor={duelHues.gold.base} />}
        >
          {newInfo ? <BumpHeader info={newInfo} streak={streak} /> : null}

          {votes.length === 0 ? (
            <View style={{ alignItems: "center", paddingTop: 60, gap: 12 }}>
              <Metal hue="gold" style={[{ width: 60, height: 60, borderRadius: 999, alignItems: "center", justifyContent: "center" }, glowStyle(duelHues.gold.base, 20, 0.45)]}>
                <Text style={{ fontSize: 24 }}>⚖️</Text>
              </Metal>
              <Text style={{ color: neutrals.text, fontFamily: displayFont, fontSize: 20, fontWeight: "700", textAlign: "center" }}>No verdicts yet</Text>
              <Text style={{ color: neutrals.muted, fontSize: 14, lineHeight: 20, textAlign: "center", maxWidth: 280 }}>
                Vote on a few duels in the Arena. When the crowd rules, you'll see here whether you called it.
              </Text>
            </View>
          ) : (
            votes.map((v) => (
              <VerdictRow key={v.duelId} v={v} isNew={!!(seenAt.current && v.settledAt > seenAt.current) || !seenAt.current} onPress={() => onOpen({ duelId: v.duelId, calledIt: v.calledIt })} />
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

// The one-time celebratory header: new-verdict count, how many you called, and
// your call-rate ticking from its old value to the new one.
function BumpHeader({ info, streak }: { info: { count: number; correct: number; qualified: number; accBefore: number | null; accAfter: number | null }; streak: number }) {
  return (
    <View style={[{ borderRadius: 18, borderWidth: 1, borderColor: duelHues.gold.shadow, backgroundColor: neutrals.surface, padding: 16, gap: 12 }, glowStyle(duelHues.gold.base, 16, 0.25)]}>
      <Text style={{ color: duelHues.gold.hi, fontSize: 11, letterSpacing: 2, textTransform: "uppercase", fontWeight: "800" }}>
        {info.count === 1 ? "A verdict is in" : `${info.count} verdicts are in`}
      </Text>
      {info.qualified > 0 ? (
        <Text style={{ color: neutrals.text, fontFamily: displayFont, fontSize: 24, fontWeight: "700" }}>
          You called {info.correct} of {info.qualified}
        </Text>
      ) : (
        <Text style={{ color: neutrals.text, fontFamily: displayFont, fontSize: 22, fontWeight: "700" }}>The crowd has ruled</Text>
      )}
      <Spectrum style={{ height: 3, borderRadius: 3, alignSelf: "stretch" }} />
      <View style={{ flexDirection: "row", gap: 12 }}>
        {info.accAfter !== null ? (
          <View style={{ flex: 1, backgroundColor: neutrals.bg, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, paddingVertical: 12, alignItems: "center" }}>
            <View style={{ flexDirection: "row", alignItems: "baseline" }}>
              <AnimatedCount value={info.accAfter} from={info.accBefore ?? info.accAfter} duration={1100} style={{ color: duelHues.gold.hi, fontSize: 26, fontWeight: "900", fontFamily: displayFont }} />
              <Text style={{ color: duelHues.gold.hi, fontSize: 16, fontWeight: "900" }}>%</Text>
            </View>
            <Text style={{ color: neutrals.muted2, fontSize: 9, letterSpacing: 1.5, textTransform: "uppercase", marginTop: 2 }}>Call rate</Text>
          </View>
        ) : null}
        {streak > 0 ? (
          <View style={{ flex: 1, backgroundColor: neutrals.bg, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, paddingVertical: 12, alignItems: "center" }}>
            <Text style={{ color: duelHues.crimson.hi, fontSize: 24, fontWeight: "900", fontFamily: displayFont }}>🔥 {streak}</Text>
            <Text style={{ color: neutrals.muted2, fontSize: 9, letterSpacing: 1.5, textTransform: "uppercase", marginTop: 2 }}>Day streak</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function VerdictRow({ v, isNew, onPress }: { v: SettledVote; isNew: boolean; onPress: () => void }) {
  const draw = v.winnerSide === null;
  const winnerName = v.winnerSide === "challenger" ? v.challengerName : v.winnerSide === "opponent" ? v.opponentName : null;
  const myPickName = v.myChoice === "challenger" ? v.challengerName : v.opponentName;
  const called = v.calledIt;

  const badge = draw
    ? { text: "Draw", color: neutrals.muted }
    : called
      ? { text: "Called it ✓", color: status.success }
      : { text: "Missed", color: neutrals.muted2 };

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.85}
      style={[{ borderRadius: 16, borderWidth: 1, borderColor: called && !draw ? duelHues.gold.shadow : neutrals.border, backgroundColor: neutrals.surface, overflow: "hidden" }, called && !draw ? glowStyle(duelHues.gold.base, 10, 0.18) : undefined]}>
      <View style={{ padding: 14, gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ flex: 1, fontSize: 15, fontWeight: "800" }} numberOfLines={1}>
            <Text style={{ color: winnerName === v.challengerName ? duelHues.gold.hi : neutrals.text }}>{v.challengerName}</Text>
            <Text style={{ color: neutrals.muted2, fontWeight: "700" }}>  vs  </Text>
            <Text style={{ color: winnerName === v.opponentName ? duelHues.gold.hi : neutrals.text }}>{v.opponentName}</Text>
          </Text>
          {isNew ? (
            <View style={{ marginLeft: 8, borderRadius: 999, paddingHorizontal: 7, paddingVertical: 2, backgroundColor: duelHues.crimson.base }}>
              <Text style={{ color: "#fff", fontSize: 8.5, fontWeight: "900", letterSpacing: 0.5 }}>NEW</Text>
            </View>
          ) : null}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ color: neutrals.muted, fontSize: 12 }} numberOfLines={1}>
            You picked {myPickName} · {v.voteCount} {v.voteCount === 1 ? "vote" : "votes"} · {rel(v.settledAt)}
          </Text>
          <View style={{ borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1, borderColor: badge.color + "66", backgroundColor: badge.color + "1A" }}>
            <Text style={{ color: badge.color, fontSize: 11, fontWeight: "800" }}>{badge.text}</Text>
          </View>
        </View>
      </View>
      <MetalSeam hue={called && !draw ? "gold" : "azure"} height={2} />
    </TouchableOpacity>
  );
}
