import { useEffect, useMemo, useRef, useState } from "react";
import { View, Text, TouchableOpacity, Animated, Easing, Image, Alert } from "react-native";
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { neutrals, duelHues, status } from "@nmao/design-tokens";
import { reportDuelAsVoter, blockDuelistAsVoter, playbackUrls, type QueueDuel, type Choice, type ReportReason } from "../lib/duel";
import type { SponsorFrame } from "../lib/frames";

// =====================================================================
// VoteCard — the heart of the Duel app's Arena: watch-to-vote card deck.
//
// A spectator watches the current duel (two clips), a watch-to-vote gate
// counts down and unlocks, they pick a side, a confirmation beat plays,
// then the deck advances to the next duel. Empty deck → quiet-arena state.
//
// MOCK-DATA SHELL: the data shape is EXACTLY `QueueDuel` from lib/duel.ts,
// so real data from `voteQueue(competitorId)` feeds it unchanged. The vote
// handler is lifted out as `onVote` so integration can map it to
// `castVote(duelId, voterId, choice, watchedSeconds)` in one place.
//
// Props contract (drop-in):
//   duels:  QueueDuel[]  — the Arena feed (pass voteQueue()'s result here).
//   onVote: (duelId: string, choice: Choice) => void
//           — fired once per duel when the spectator votes, AFTER the gate
//             has unlocked (so watchedSeconds >= watchSeconds is guaranteed).
// =====================================================================

// Seconds a spectator must watch before the vote unlocks. Defaults to the
// server's duel_watch_to_vote_seconds (15); the gate is ALSO enforced server-side
// in cast_duel_vote_as_voter, so this must not undercut it (the real elapsed time
// is passed to onVote). Override via the watchSeconds prop once the client fetches
// the live setting.
const DEFAULT_WATCH_SECONDS = 15;
const TICK_MS = 100;            // countdown resolution
const CONFIRM_MS = 950;         // confirmation beat before advancing

type Phase = "watching" | "ready" | "voted";

export default function VoteCard({
  duels,
  onVote,
  watchSeconds = DEFAULT_WATCH_SECONDS,
}: {
  duels: QueueDuel[];
  onVote: (duelId: string, choice: Choice, watchedSeconds: number) => void;
  watchSeconds?: number;
}) {
  const [index, setIndex] = useState(0);
  const [phase, setPhase] = useState<Phase>("watching");
  const [elapsed, setElapsed] = useState(0);          // seconds watched on current duel
  const [picked, setPicked] = useState<Choice | null>(null);

  const progress = useRef(new Animated.Value(0)).current;   // 0→1 gate fill (ruby → gold)
  const confirmFade = useRef(new Animated.Value(0)).current; // confirmation beat opacity

  // Real clip playback (expo-video). Muted, looping; sources swapped per duel from
  // signed URLs. Null source → ClipPane shows the placeholder (mock/teaser feed).
  const chPlayer = useVideoPlayer(null, (p) => { p.loop = true; p.muted = true; });
  const opPlayer = useVideoPlayer(null, (p) => { p.loop = true; p.muted = true; });
  const [hasVideo, setHasVideo] = useState({ challenger: false, opponent: false });

  const duel = duels[index];

  // Fetch signed clip URLs for the current real duel and load the players.
  useEffect(() => {
    let alive = true;
    setHasVideo({ challenger: false, opponent: false });
    const id = duel?.duel_id;
    if (!id || id.startsWith("mock-")) return;
    (async () => {
      const u = await playbackUrls(id);
      if (!alive) return;
      try {
        if (u.challenger) { chPlayer.replace(u.challenger); chPlayer.play(); }
        if (u.opponent) { opPlayer.replace(u.opponent); opPlayer.play(); }
      } catch { /* leave as placeholder */ }
      setHasVideo({ challenger: !!u.challenger, opponent: !!u.opponent });
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duel?.duel_id]);

  // Reset + run the watch-to-vote gate whenever the current duel changes.
  useEffect(() => {
    if (!duel) return;
    setPhase("watching");
    setElapsed(0);
    setPicked(null);
    progress.setValue(0);
    confirmFade.setValue(0);

    Animated.timing(progress, {
      toValue: 1,
      duration: watchSeconds * 1000,
      easing: Easing.linear,
      useNativeDriver: false, // animating width %, not transform/opacity
    }).start();

    const started = Date.now();
    const id = setInterval(() => {
      const secs = (Date.now() - started) / 1000;
      if (secs >= watchSeconds) {
        setElapsed(watchSeconds);
        setPhase("ready");
        clearInterval(id);
      } else {
        setElapsed(secs);
      }
    }, TICK_MS);

    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [duel?.duel_id]);

  function handleVote(choice: Choice) {
    if (!duel || phase !== "ready") return;
    setPicked(choice);
    setPhase("voted");
    onVote(duel.duel_id, choice, watchSeconds);

    Animated.timing(confirmFade, {
      toValue: 1,
      duration: 220,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();

    setTimeout(() => setIndex((i) => i + 1), CONFIRM_MS);
  }

  function openReport() {
    if (!duel) return;
    const reasons: { label: string; code: ReportReason }[] = [
      { label: "Wrong or missing password", code: "wrong_password" },
      { label: "Inappropriate or unsafe", code: "inappropriate" },
      { label: "Not a martial arts entry", code: "not_martial_arts" },
      { label: "Bullying or harassment", code: "harassment" },
    ];
    Alert.alert("Report this duel", "Why are you reporting it?", [
      ...reasons.map((r) => ({ text: r.label, onPress: () => confirmReport(r.code) })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  }

  function confirmReport(reason: ReportReason) {
    const duelId = duel?.duel_id;
    if (!duelId) return;
    Alert.alert(
      "Please confirm this report",
      "Only report if you genuinely believe this. Reports are recorded to your account — false or abusive reports can lead to penalties or suspension.",
      [
        { text: "Cancel", style: "cancel" as const },
        {
          text: "Submit report",
          style: "destructive" as const,
          onPress: async () => {
            const res = await reportDuelAsVoter(duelId, "other", reason);
            Alert.alert(
              res.ok ? "Reported" : "Couldn't report",
              res.ok
                ? "Thanks — our team will review this duel."
                : res.error || "Please try again in a moment.",
            );
          },
        },
      ],
    );
  }

  function openBlock() {
    if (!duel) return;
    const targets: { label: string; id: string }[] = [
      { label: duel.challenger_name, id: duel.challenger_id },
      { label: duel.opponent_name, id: duel.opponent_id },
    ];
    Alert.alert("Block a duelist", "Their duels won't appear in your Arena again. This is just for you — they aren't notified.", [
      ...targets.map((t) => ({
        text: t.label,
        onPress: async () => {
          const res = await blockDuelistAsVoter(t.id);
          if (res.ok) {
            Alert.alert("Blocked", `You won't see ${t.label}'s duels anymore.`);
            setIndex((i) => i + 1); // skip past this duel now
          } else {
            Alert.alert("Couldn't block", res.error || "Please try again in a moment.");
          }
        },
      })),
      { text: "Cancel", style: "cancel" as const },
    ]);
  }

  const remaining = Math.max(0, Math.ceil(watchSeconds - elapsed));
  const barWidth = progress.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] });

  // ---- Empty / finished deck -----------------------------------------
  if (!duel) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 10 }}>
        <Text style={{ color: duelHues.crimson.hi, fontWeight: "800", fontSize: 12, letterSpacing: 1 }}>
          THE ARENA
        </Text>
        <Text style={{ color: neutrals.text, fontWeight: "900", fontSize: 20, textAlign: "center" }}>
          The arena is quiet
        </Text>
        <Text style={{ color: neutrals.muted, fontSize: 14, lineHeight: 20, textAlign: "center" }}>
          No duels are open for voting right now — check back soon.
        </Text>
      </View>
    );
  }

  const ready = phase === "ready" || phase === "voted";

  return (
    <View
      style={{
        backgroundColor: neutrals.surface,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: phase === "voted" ? duelHues.gold.shadow : neutrals.border,
        padding: 16,
        gap: 12,
      }}
    >
      {/* Header: duel type + live vote count */}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ color: duelHues.crimson.hi, fontWeight: "800", fontSize: 12, letterSpacing: 1 }}>
          {duel.duel_type?.toUpperCase() || "DUEL"} · VOTING OPEN
        </Text>
        <Text style={{ color: neutrals.muted2, fontSize: 11 }}>
          {duel.vote_count} {duel.vote_count === 1 ? "vote" : "votes"}
        </Text>
      </View>

      {/* The two clips side-by-side */}
      <View style={{ flexDirection: "row", gap: 10 }}>
        <ClipPane
          name={duel.challenger_name}
          school={duel.challenger_school}
          side="CHALLENGER"
          hue={duelHues.crimson}
          highlighted={picked === "challenger"}
          dimmed={phase === "voted" && picked !== "challenger"}
          sponsorFrame={duel.challengerFrame}
          player={chPlayer}
          hasVideo={hasVideo.challenger}
        />
        <ClipPane
          name={duel.opponent_name}
          school={duel.opponent_school}
          side="OPPONENT"
          hue={duelHues.azure}
          highlighted={picked === "opponent"}
          dimmed={phase === "voted" && picked !== "opponent"}
          sponsorFrame={duel.opponentFrame}
          player={opPlayer}
          hasVideo={hasVideo.opponent}
        />
      </View>

      {/* Watch-to-vote gate */}
      {!ready ? (
        <View style={{ gap: 6 }}>
          <View
            style={{
              height: 8,
              borderRadius: 999,
              backgroundColor: neutrals.bg,
              borderWidth: 1,
              borderColor: neutrals.border,
              overflow: "hidden",
            }}
          >
            <Animated.View
              style={{ height: "100%", width: barWidth, backgroundColor: duelHues.crimson.base }}
            />
          </View>
          <Text style={{ color: neutrals.muted, fontSize: 12, textAlign: "center" }}>
            Keep watching to vote · {remaining}s
          </Text>
        </View>
      ) : (
        <View style={{ gap: 6, alignItems: "center" }}>
          <Text
            style={{
              color: duelHues.gold.hi,
              fontSize: 12,
              fontWeight: "800",
              letterSpacing: 1,
              textAlign: "center",
            }}
          >
            {phase === "voted" ? "VOTE LOCKED IN" : "✦ VOTE UNLOCKED ✦"}
          </Text>
          <View style={{ flexDirection: "row", gap: 18 }}>
            <TouchableOpacity onPress={openReport} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={{ color: neutrals.muted2, fontSize: 11 }}>⚑ Report a problem</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={openBlock} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={{ color: neutrals.muted2, fontSize: 11 }}>🚫 Block a duelist</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Vote buttons */}
      <View style={{ flexDirection: "row", gap: 10 }}>
        <VoteButton
          label={`Vote ${firstToken(duel.challenger_name)}`}
          enabled={phase === "ready"}
          chosen={picked === "challenger"}
          onPress={() => handleVote("challenger")}
        />
        <VoteButton
          label={`Vote ${firstToken(duel.opponent_name)}`}
          enabled={phase === "ready"}
          chosen={picked === "opponent"}
          onPress={() => handleVote("opponent")}
        />
      </View>

      {/* Confirmation beat */}
      {phase === "voted" ? (
        <Animated.Text
          style={{
            opacity: confirmFade,
            color: status.success,
            fontSize: 13,
            fontWeight: "700",
            textAlign: "center",
          }}
        >
          Thanks — tallying the next duel…
        </Animated.Text>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------
// A single clip placeholder (no real video URL in mock — that's expected).
// ---------------------------------------------------------------------
function ClipPane({
  name,
  school,
  side,
  hue,
  highlighted,
  dimmed,
  sponsorFrame,
  player,
  hasVideo,
}: {
  name: string;
  school: string;
  side: string;
  hue: { hi: string; base: string; shadow: string };
  highlighted: boolean;
  dimmed: boolean;
  sponsorFrame?: SponsorFrame | null;
  player?: VideoPlayer;
  hasVideo?: boolean;
}) {
  // An equipped sponsor frame rings the clip in the sponsor's accent color and
  // adds a "presented by" band. The vote-pick gold highlight always wins.
  const framed = !!sponsorFrame;
  const accent = sponsorFrame?.accentColor ?? hue.base;
  return (
    <View
      style={{
        flex: 1,
        borderRadius: 12,
        backgroundColor: neutrals.bg,
        borderWidth: highlighted || framed ? 2 : 1,
        borderColor: highlighted ? duelHues.gold.base : framed ? accent : neutrals.border,
        opacity: dimmed ? 0.4 : 1,
        overflow: "hidden",
      }}
    >
      <View style={{ height: 128, alignItems: "center", justifyContent: "center", backgroundColor: neutrals.surface2 }}>
        {hasVideo && player ? (
          <VideoView player={player} style={{ width: "100%", height: "100%" }} contentFit="cover" nativeControls={false} />
        ) : (
          <>
            <Text style={{ color: hue.hi, fontSize: 10, fontWeight: "800", letterSpacing: 1 }}>{side}</Text>
            <Text style={{ color: neutrals.muted2, fontSize: 10, marginTop: 4 }}>clip preview</Text>
          </>
        )}
      </View>
      <View style={{ padding: 10, gap: 2 }}>
        <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14 }} numberOfLines={1}>
          {name}
        </Text>
        <Text style={{ color: neutrals.muted, fontSize: 11 }} numberOfLines={1}>
          {school}
        </Text>
      </View>
      {sponsorFrame ? <SponsorBand frame={sponsorFrame} /> : null}
    </View>
  );
}

// "Presented by" band at the foot of a framed clip — sponsor accent + logo/label.
function SponsorBand({ frame }: { frame: SponsorFrame }) {
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 6,
        backgroundColor: frame.accentColor + "22",
        borderTopWidth: 1,
        borderTopColor: frame.accentColor,
      }}
    >
      {frame.logoUrl ? (
        <Image source={{ uri: frame.logoUrl }} style={{ width: 16, height: 16, borderRadius: 4 }} />
      ) : (
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: frame.accentColor }} />
      )}
      <Text
        style={{ color: frame.accentColor, fontSize: 9, fontWeight: "800", letterSpacing: 0.5, flex: 1 }}
        numberOfLines={1}
      >
        PRESENTED BY {frame.label.toUpperCase()}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------------
// Vote button — gold (unlock energy) when enabled, inert while gated.
// ---------------------------------------------------------------------
function VoteButton({
  label,
  enabled,
  chosen,
  onPress,
}: {
  label: string;
  enabled: boolean;
  chosen: boolean;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={!enabled}
      activeOpacity={0.85}
      style={{
        flex: 1,
        borderRadius: 12,
        paddingVertical: 13,
        alignItems: "center",
        backgroundColor: chosen ? duelHues.gold.hi : enabled ? duelHues.gold.base : neutrals.surface2,
        borderWidth: 1,
        borderColor: enabled || chosen ? duelHues.gold.shadow : neutrals.border,
      }}
    >
      <Text
        style={{
          color: enabled || chosen ? "#141210" : neutrals.muted2,
          fontWeight: "800",
          fontSize: 14,
        }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

// First name token for compact button labels ("Ava K." → "Ava").
function firstToken(name: string): string {
  return (name ?? "").trim().split(/\s+/)[0] || name;
}
