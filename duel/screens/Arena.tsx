import { useCallback, useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, ActivityIndicator } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { neutrals, duelHues, status } from "@nmao/design-tokens";
import type { Choice, QueueDuel } from "../lib/duel";
import { spectatorQueue, castVoteAsVoter } from "../lib/duel";
import { mockDuels } from "../lib/mockDuels";
import VoteCard from "../components/VoteCard";

// The Arena (hero vote feed). Signed-in → the LIVE spectator queue
// (duel_spectator_queue); votes are REAL (cast_duel_vote_as_voter). Signed-out →
// mock duels as a teaser, and voting nudges a free account. Clips are placeholders
// for now (COPPA: minor-video display is gated on the consent + storage work).
export default function Arena({ session, onAuth }: { session: Session | null; onAuth: () => void }) {
  const [duels, setDuels] = useState<QueueDuel[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    if (!session) { setDuels([]); return; }
    setLoading(true);
    setDuels(await spectatorQueue());
    setLoading(false);
  }, [session]);

  useEffect(() => { load(); }, [load]);

  async function handleVote(duelId: string, choice: Choice, watchedSeconds: number) {
    if (!session) { onAuth(); return; }   // nudge a free account so the vote can count
    setMsg("");
    const r = await castVoteAsVoter(duelId, choice, watchedSeconds);
    if (!r.ok) setMsg(r.error || "Couldn't record your vote — try again.");
    // VoteCard advances optimistically; the vote is recorded server-side. The
    // feed refreshes (excluding already-voted) next time the Arena loads.
  }

  // Signed-out teaser uses mock duels; signed-in uses the real queue.
  const feed = session ? duels : mockDuels;

  return (
    <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }}>
      <Text style={{ color: neutrals.text, fontWeight: "900", fontSize: 22 }}>Watch. Vote. Decide.</Text>
      <Text style={{ color: neutrals.muted, fontSize: 14, lineHeight: 20 }}>
        The crowd decides every duel. Watch both sides, then call it.
      </Text>

      {session && loading ? (
        <View style={{ padding: 28, alignItems: "center" }}><ActivityIndicator color={duelHues.gold.base} /></View>
      ) : (
        <VoteCard duels={feed} onVote={handleVote} watchSeconds={session ? 15 : 4} />
      )}

      {msg ? <Text style={{ color: status.danger, fontSize: 13, textAlign: "center" }}>{msg}</Text> : null}

      {!session ? (
        <TouchableOpacity onPress={onAuth} activeOpacity={0.85}
          style={{ borderRadius: 12, paddingVertical: 14, alignItems: "center", backgroundColor: duelHues.gold.base }}>
          <Text style={{ color: "#141210", fontWeight: "800", fontSize: 15 }}>Create a free account to vote</Text>
        </TouchableOpacity>
      ) : null}
    </ScrollView>
  );
}
