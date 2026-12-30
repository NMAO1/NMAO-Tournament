import { useEffect, useRef, useState } from "react";
import { View, Text, TouchableOpacity, Animated, Easing, Image, Alert } from "react-native";
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { LinearGradient } from "expo-linear-gradient";
import * as Haptics from "expo-haptics";
import { neutrals, duelHues, status, type DuelHue } from "@nmao/design-tokens";
import { reportDuelAsVoter, blockDuelistAsVoter, playbackUrls, type QueueDuel, type Choice, type ReportReason } from "../lib/duel";
import { Metal, MetalSeam, displayFont, glowStyle, AnimatedCount, Countdown } from "../lib/ui";
import { playSfx } from "../lib/sound";
import type { SponsorFrame } from "../lib/frames";

// =====================================================================
// VoteCard — the Arena's hero: a broadcast-style head-to-head SHOWDOWN.
// Two corners (crimson challenger / azure opponent) flank a gold "VS"
// medallion; a watch-to-vote charge bar fills, unlocks with a haptic, the
// spectator picks a side (the winner lights up in metal, the loser dims),
// a confirmation beat plays, then the deck advances. Empty deck → quiet arena.
//
// Data shape is EXACTLY `QueueDuel`; `onVote` is lifted out so integration maps
// it to cast_duel_vote_as_voter in one place (real elapsed seconds passed).
// =====================================================================

const DEFAULT_WATCH_SECONDS = 15;
const TICK_MS = 100;            // countdown resolution
const CONFIRM_MS = 950;         // confirmation beat before advancing

type Phase = "watching" | "ready" | "voted";

const buzz = (fn: () => Promise<unknown>) => { try { fn().catch(() => {}); } catch { /* unsupported */ } };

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

  const progress = useRef(new Animated.Value(0)).current;   // 0→1 gate fill
  const confirmFade = useRef(new Animated.Value(0)).current; // confirmation beat opacity
  const pulse = useRef(new Animated.Value(0)).current;       // LIVE dot heartbeat

  // Real clip playback (expo-video). Muted, looping; sources swapped per duel.
  const chPlayer = useVideoPlayer(null, (p) => { p.loop = true; p.muted = true; });
  const opPlayer = useVideoPlayer(null, (p) => { p.loop = true; p.muted = true; });
  const [hasVideo, setHasVideo] = useState({ challenger: false, opponent: false });

  const duel = duels[index];

  // LIVE dot heartbeat (runs for the life of the card).
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 850, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 850, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  // Fetch signed clip URLs for the current real duel and load the players.
  useEffect(() => {
    let alive = true;
    setHasVideo({ challenger: false, opponent: false });
    try { chPlayer.replace(null); opPlayer.replace(null); } catch { /* clear stale clip */ }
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
        buzz(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)); // VOTE UNLOCKED
        playSfx("unlock");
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
    buzz(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy));
    playSfx("vote");
    onVote(duel.duel_id, choice, Math.max(watchSeconds, Math.round(elapsed)));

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
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 12 }}>
        <Metal hue="gold" style={[{ width: 64, height: 64, borderRadius: 999, alignItems: "center", justifyContent: "center" }, glowStyle(duelHues.gold.base, 22, 0.5)]}>
          <Text style={{ fontSize: 26 }}>⚔️</Text>
        </Metal>
        <Text style={{ color: neutrals.text, fontFamily: displayFont, fontWeight: "700", fontSize: 24, textAlign: "center" }}>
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
      style={[{
        backgroundColor: neutrals.surface,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: phase === "voted" ? duelHues.gold.base : neutrals.border,
        padding: 14,
        gap: 14,
      }, phase === "voted" && glowStyle(duelHues.gold.base, 18, 0.35)]}
    >
      {/* Broadcast banner: LIVE pulse + type · live crowd count */}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
          <Animated.View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: duelHues.crimson.base, opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) }} />
          <Text style={{ color: duelHues.crimson.hi, fontWeight: "900", fontSize: 11, letterSpacing: 1.5 }}>LIVE</Text>
          <Text style={{ color: neutrals.muted, fontSize: 11, letterSpacing: 1 }}>{duel.duel_type?.toUpperCase() || "DUEL"}</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          {duel.closes_vote_at ? <Countdown to={duel.closes_vote_at} /> : null}
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 4 }}>
            <AnimatedCount key={duel.duel_id} value={duel.vote_count} style={{ color: duelHues.gold.hi, fontWeight: "900", fontSize: 16, fontFamily: displayFont }} />
            <Text style={{ color: neutrals.muted2, fontSize: 10, letterSpacing: 0.5 }}>{duel.vote_count === 1 ? "VOTE" : "VOTES"}</Text>
          </View>
        </View>
      </View>

      {/* The two corners + the VS medallion over the seam */}
      <View style={{ flexDirection: "row", gap: 12 }}>
        <ClipPane
          name={duel.challenger_name}
          school={duel.challenger_school}
          sideLabel="CHALLENGER"
          cornerKey="crimson"
          highlighted={picked === "challenger"}
          dimmed={phase === "voted" && picked !== "challenger"}
          sponsorFrame={duel.challengerFrame}
          player={chPlayer}
          hasVideo={hasVideo.challenger}
        />
        <ClipPane
          name={duel.opponent_name}
          school={duel.opponent_school}
          sideLabel="OPPONENT"
          cornerKey="azure"
          highlighted={picked === "opponent"}
          dimmed={phase === "voted" && picked !== "opponent"}
          sponsorFrame={duel.opponentFrame}
          player={opPlayer}
          hasVideo={hasVideo.opponent}
        />
        <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, top: 62, alignItems: "center" }}>
          <Metal hue="gold" style={[{ width: 46, height: 46, borderRadius: 999, alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: neutrals.bg }, glowStyle(duelHues.gold.base, 14, 0.7)]}>
            <Text style={{ color: "#2A1E00", fontFamily: displayFont, fontWeight: "700", fontSize: 18 }}>VS</Text>
          </Metal>
        </View>
      </View>

      {/* Watch-to-vote charge bar → gold metal when it fills */}
      {!ready ? (
        <View style={{ gap: 6 }}>
          <View style={{ height: 9, borderRadius: 999, backgroundColor: neutrals.bg, borderWidth: 1, borderColor: neutrals.border, overflow: "hidden" }}>
            <Animated.View style={{ height: "100%", width: barWidth, overflow: "hidden", borderRadius: 999 }}>
              <Metal hue="gold" horizontal style={{ flex: 1 }} />
            </Animated.View>
          </View>
          <Text style={{ color: neutrals.muted, fontSize: 12, textAlign: "center" }}>
            Keep watching to vote · {remaining}s
          </Text>
        </View>
      ) : (
        <View style={{ gap: 8, alignItems: "center" }}>
          <Text style={{ color: duelHues.gold.hi, fontSize: 15, fontWeight: "700", fontFamily: displayFont, letterSpacing: 1, textAlign: "center" }}>
            {phase === "voted" ? "Vote locked in" : "✦ Vote unlocked ✦"}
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

      {/* Vote buttons — lit gold metal when unlocked */}
      <View style={{ flexDirection: "row", gap: 10 }}>
        <VoteButton label={`Vote ${firstToken(duel.challenger_name)}`} enabled={phase === "ready"} chosen={picked === "challenger"} onPress={() => handleVote("challenger")} />
        <VoteButton label={`Vote ${firstToken(duel.opponent_name)}`} enabled={phase === "ready"} chosen={picked === "opponent"} onPress={() => handleVote("opponent")} />
      </View>

      {/* Confirmation beat */}
      {phase === "voted" ? (
        <Animated.Text style={{ opacity: confirmFade, color: status.success, fontSize: 13, fontWeight: "700", textAlign: "center" }}>
          Thanks — tallying the next duel…
        </Animated.Text>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------------
// A single corner — real clip (or placeholder) with a broadcast lower-third
// name plate, a metal corner seam, and pick/dim states. VS gold ring wins.
// ---------------------------------------------------------------------
function ClipPane({
  name, school, sideLabel, cornerKey, highlighted, dimmed, sponsorFrame, player, hasVideo,
}: {
  name: string;
  school: string;
  sideLabel: string;
  cornerKey: DuelHue;
  highlighted: boolean;
  dimmed: boolean;
  sponsorFrame?: SponsorFrame | null;
  player?: VideoPlayer;
  hasVideo?: boolean;
}) {
  const hue = duelHues[cornerKey];
  const framed = !!sponsorFrame;
  const accent = sponsorFrame?.accentColor ?? hue.base;
  const ringColor = highlighted ? duelHues.gold.base : framed ? accent : hue.base;
  return (
    <View
      style={[{
        flex: 1,
        borderRadius: 14,
        backgroundColor: neutrals.bg,
        borderWidth: highlighted ? 2.5 : 1.5,
        borderColor: ringColor,
        opacity: dimmed ? 0.4 : 1,
        overflow: "hidden",
        transform: [{ scale: highlighted ? 1.03 : 1 }],
      }, highlighted ? glowStyle(duelHues.gold.base, 16, 0.6) : glowStyle(hue.base, 9, 0.28)]}
    >
      <View style={{ height: 170, backgroundColor: neutrals.surface2 }}>
        {hasVideo && player ? (
          <VideoView player={player} style={{ width: "100%", height: "100%" }} contentFit="cover" nativeControls={false} />
        ) : (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ color: hue.hi, fontSize: 22 }}>🥋</Text>
          </View>
        )}
        {/* corner tag */}
        <View style={{ position: "absolute", top: 8, left: 8, backgroundColor: hue.base + "E6", borderRadius: 5, paddingHorizontal: 7, paddingVertical: 3 }}>
          <Text style={{ color: "#fff", fontSize: 8.5, fontWeight: "900", letterSpacing: 1 }}>{sideLabel}</Text>
        </View>
        {/* vignette for legibility */}
        <LinearGradient
          colors={["transparent", "rgba(0,0,0,0.9)"]}
          style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 72 }}
          pointerEvents="none"
        />
        {/* broadcast lower-third */}
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 10, paddingBottom: 9 }}>
          <Text style={{ color: "#fff", fontWeight: "900", fontSize: 14, letterSpacing: 0.3 }} numberOfLines={1}>{name}</Text>
          <Text style={{ color: neutrals.muted, fontSize: 10.5 }} numberOfLines={1}>{school}</Text>
        </View>
      </View>
      <MetalSeam hue={cornerKey} height={3} />
      {sponsorFrame ? <SponsorBand frame={sponsorFrame} /> : null}
    </View>
  );
}

// "Presented by" band at the foot of a framed clip — sponsor accent + logo/label.
function SponsorBand({ frame }: { frame: SponsorFrame }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 6, backgroundColor: frame.accentColor + "22", borderTopWidth: 1, borderTopColor: frame.accentColor }}>
      {frame.logoUrl ? (
        <Image source={{ uri: frame.logoUrl }} style={{ width: 16, height: 16, borderRadius: 4 }} />
      ) : (
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: frame.accentColor }} />
      )}
      <Text style={{ color: frame.accentColor, fontSize: 9, fontWeight: "800", letterSpacing: 0.5, flex: 1 }} numberOfLines={1}>
        PRESENTED BY {frame.label.toUpperCase()}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------------
// Vote button — lit gold metal when enabled/chosen, inert while gated.
// ---------------------------------------------------------------------
function VoteButton({ label, enabled, chosen, onPress }: { label: string; enabled: boolean; chosen: boolean; onPress: () => void }) {
  const live = enabled || chosen;
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={!enabled}
      activeOpacity={0.85}
      style={[{ flex: 1, borderRadius: 13, overflow: "hidden", borderWidth: 1, borderColor: live ? duelHues.gold.shadow : neutrals.border }, chosen && glowStyle(duelHues.gold.base, 16, 0.6)]}
    >
      {live ? (
        <Metal colors={chosen ? [duelHues.gold.hi, duelHues.gold.hi, duelHues.gold.base] : undefined} hue="gold" style={{ paddingVertical: 14, alignItems: "center" }}>
          <Text style={{ color: "#2A1E00", fontWeight: "900", fontSize: 14 }} numberOfLines={1}>{label}</Text>
        </Metal>
      ) : (
        <View style={{ paddingVertical: 14, alignItems: "center", backgroundColor: neutrals.surface2 }}>
          <Text style={{ color: neutrals.muted2, fontWeight: "800", fontSize: 14 }} numberOfLines={1}>{label}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

// First name token for compact button labels ("Ava K." → "Ava").
function firstToken(name: string): string {
  return (name ?? "").trim().split(/\s+/)[0] || name;
}
