import { useCallback, useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity } from "react-native";
import type { Session } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import { neutrals, duelHues, status } from "@nmao/design-tokens";
import type { Choice, QueueDuel } from "../lib/duel";
import { spectatorQueue, castVoteAsVoter, myDuelSettledVotes } from "../lib/duel";
import { VERDICTS_SEEN_KEY } from "./Verdicts";
import { glowStyle } from "../lib/ui";
import { sponsorFramesFor } from "../lib/frames";
import { duelSponsor, type Sponsor } from "../lib/sponsor";
import { titleSponsorSeason, type TitleSponsor } from "../lib/titles";
import { mockDuels } from "../lib/mockDuels";
import { mockVerdict } from "../lib/mockReveal";
import type { DuelVerdict } from "../lib/reveal";
import VoteCard from "../components/VoteCard";
import ShowdownSkeleton from "../components/ShowdownSkeleton";
import SponsorAd from "../components/SponsorAd";

// Frequency cap: show the Arena sponsor interstitial at most once per app
// session. Tune here (e.g. a timestamp gate for once-per-N-minutes, or a
// vote counter for once-per-N-duels) — the ad itself stays unchanged.
let adShownThisSession = false;

// The Arena (hero vote feed). Signed-in → the LIVE spectator queue
// (duel_spectator_queue); votes are REAL (cast_duel_vote_as_voter). Signed-out →
// mock duels as a teaser, and voting nudges a free account. Clips are placeholders
// for now (COPPA: minor-video display is gated on the consent + storage work).
export default function Arena({ session, onAuth, onReveal, onOpenVerdicts, refreshKey = 0 }: { session: Session | null; onAuth: () => void; onReveal: (r: { duelId?: string; verdict?: DuelVerdict }) => void; onOpenVerdicts: () => void; refreshKey?: number }) {
  const [duels, setDuels] = useState<QueueDuel[]>([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");
  const [ad, setAd] = useState<Sponsor | null>(null);
  const [title, setTitle] = useState<TitleSponsor | null>(null);
  // Verdicts banner: how many settled duels the voter hasn't looked at yet.
  const [verdicts, setVerdicts] = useState<{ total: number; unseen: number; unseenCalled: number }>({ total: 0, unseen: 0, unseenCalled: 0 });

  // Who presents this season (title_sponsor). Null viewer → national title.
  useEffect(() => {
    let alive = true;
    titleSponsorSeason(null).then((t) => { if (alive) setTitle(t); });
    return () => { alive = false; };
  }, []);

  // Prefetch one targeted sponsor for the interstitial — once per session.
  useEffect(() => {
    if (adShownThisSession) return;
    let alive = true;
    duelSponsor(session?.user?.id ?? null).then((s) => {
      if (alive && s) { adShownThisSession = true; setAd(s); }
    });
    return () => { alive = false; };
  }, [session?.user?.id]);

  const load = useCallback(async () => {
    if (!session) { setDuels([]); return; }
    setLoading(true);
    const q = await spectatorQueue();
    // Merge each competitor's equipped sponsor frame (one batched call per feed).
    const frames = await sponsorFramesFor(q.flatMap((d) => [d.challenger_id, d.opponent_id]));
    setDuels(q.map((d) => ({
      ...d,
      challengerFrame: frames[d.challenger_id] ?? null,
      opponentFrame: frames[d.opponent_id] ?? null,
    })));
    setLoading(false);
  }, [session]);

  useEffect(() => { load(); }, [load]);

  // Verdicts banner — recomputed on load and whenever the Verdicts modal closes
  // (refreshKey bump), so an opened-and-seen batch clears without a remount.
  useEffect(() => {
    if (!session) { setVerdicts({ total: 0, unseen: 0, unseenCalled: 0 }); return; }
    let alive = true;
    (async () => {
      const [list, seen] = await Promise.all([
        myDuelSettledVotes(),
        SecureStore.getItemAsync(VERDICTS_SEEN_KEY).catch(() => null),
      ]);
      if (!alive) return;
      const fresh = seen ? list.filter((v) => v.settledAt > seen) : list;
      setVerdicts({ total: list.length, unseen: fresh.length, unseenCalled: fresh.filter((v) => v.calledIt === true).length });
    })();
    return () => { alive = false; };
  }, [session, refreshKey]);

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
      {ad ? <SponsorAd sponsor={ad} onDone={() => setAd(null)} /> : null}

      <Text style={{ color: neutrals.text, fontWeight: "900", fontSize: 22 }}>Watch. Vote. Decide.</Text>
      <Text style={{ color: neutrals.muted, fontSize: 14, lineHeight: 20 }}>
        The crowd decides every duel. Watch both sides, then call it.
      </Text>

      {/* Verdicts loop — surfaces results of duels the voter has voted on */}
      {session && verdicts.unseen > 0 ? (
        <TouchableOpacity onPress={onOpenVerdicts} activeOpacity={0.85}
          style={[{ flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 14, borderWidth: 1, borderColor: duelHues.gold.shadow, backgroundColor: neutrals.surface, paddingVertical: 13, paddingHorizontal: 15 }, glowStyle(duelHues.gold.base, 14, 0.28)]}>
          <Text style={{ fontSize: 22 }}>⚖️</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ color: duelHues.gold.hi, fontWeight: "800", fontSize: 15 }}>
              {verdicts.unseen === 1 ? "A verdict is in" : `${verdicts.unseen} verdicts are in`}
            </Text>
            <Text style={{ color: neutrals.muted, fontSize: 12, marginTop: 2 }}>
              You called {verdicts.unseenCalled} of {verdicts.unseen} · tap to see
            </Text>
          </View>
          <Text style={{ color: duelHues.gold.hi, fontSize: 18, fontWeight: "800" }}>›</Text>
        </TouchableOpacity>
      ) : session && verdicts.total > 0 ? (
        <TouchableOpacity onPress={onOpenVerdicts} activeOpacity={0.8} style={{ alignSelf: "flex-start", paddingVertical: 4 }}>
          <Text style={{ color: neutrals.muted, fontSize: 13, fontWeight: "700" }}>⚖️ Your verdicts ›</Text>
        </TouchableOpacity>
      ) : null}

      {title ? (
        <View style={{ alignSelf: "flex-start", borderRadius: 999, borderWidth: 1, borderColor: duelHues.gold.shadow, backgroundColor: duelHues.gold.shadow + "22", paddingHorizontal: 12, paddingVertical: 6 }}>
          <Text style={{ color: duelHues.gold.hi, fontSize: 11, fontWeight: "800", letterSpacing: 0.3 }}>
            ✦ This season presented by {title.companyName}
          </Text>
        </View>
      ) : null}

      {session && loading ? (
        <ShowdownSkeleton />
      ) : (
        <VoteCard duels={feed} onVote={handleVote} watchSeconds={session ? 15 : 4} />
      )}

      {msg ? <Text style={{ color: status.danger, fontSize: 13, textAlign: "center" }}>{msg}</Text> : null}

      {!session ? (
        <>
          <TouchableOpacity onPress={onAuth} activeOpacity={0.85}
            style={{ borderRadius: 12, paddingVertical: 14, alignItems: "center", backgroundColor: duelHues.gold.base }}>
            <Text style={{ color: "#141210", fontWeight: "800", fontSize: 15 }}>Create a free account to vote</Text>
          </TouchableOpacity>
          {/* Preview the payoff — the verdict ceremony, no account needed. */}
          <TouchableOpacity onPress={() => onReveal({ verdict: mockVerdict })} activeOpacity={0.8}
            style={{ alignItems: "center", paddingVertical: 10 }}>
            <Text style={{ color: duelHues.gold.hi, fontSize: 13, fontWeight: "700" }}>
              ✦ See how a verdict is revealed ›
            </Text>
          </TouchableOpacity>
        </>
      ) : null}
    </ScrollView>
  );
}
