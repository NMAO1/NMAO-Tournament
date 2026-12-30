import { useEffect, useRef, useState, type ReactNode } from "react";
import { View, Text, TouchableOpacity, ActivityIndicator, ScrollView, Animated } from "react-native";
import { Image, Linking, Share } from "react-native";
import * as Haptics from "expo-haptics";
import { neutrals, duelHues, status } from "@nmao/design-tokens";
import { Metal, Spectrum, displayFont, glowStyle, AnimatedCount } from "../lib/ui";
import { playSfx } from "../lib/sound";
import { duelReveal, type DuelVerdict, type RevealSide } from "../lib/reveal";
import { revealSponsorOrHouse, type RevealSponsor } from "../lib/sponsor";
import { titleSponsorEvent, type TitleSponsor } from "../lib/titles";

// ============================================================
// The duel Reveal — a modal reached from a settled duel (NOT a tab). It unveils
// the verdict the crowd handed down: who they picked, the vote split that was
// hidden all through voting, and each competitor's rating movement.
//
// Mirrors the Compete app's DuelReveal (app/screens/DuelReveal.tsx): same RPC
// (duel_reveal), same stepped pacing and copy tone. The standalone Duel app has
// no viewer identity yet (see Arena), so unlike Compete this presents the
// verdict from the CROWD's vantage ("the people picked X") rather than
// "you won / you lost". Core RN only — no gradient/haptic/video deps.
// ============================================================

// The two sides wear the brand's two rally colors; the victor is crowned in gold.
const CHALLENGER_HUE = duelHues.crimson;
const OPPONENT_HUE = duelHues.azure;

// `verdict` may be supplied directly (the signed-out demo preview, mockReveal) —
// then the ceremony renders offline with no RPC. Otherwise `duelId` drives the
// live duel_reveal fetch.
// Where a shared verdict points. Kept generic (the apex landing) until a public
// per-duel web page exists — a 404'd deep link in a share does more harm than good.
const SHARE_URL = "https://nmao.us";

export default function Reveal({ duelId, verdict: preloaded, youCalledIt, onClose }: { duelId?: string; verdict?: DuelVerdict; youCalledIt?: boolean | null; onClose: () => void }) {
  const [verdict, setVerdict] = useState<DuelVerdict | null>(preloaded ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (preloaded || !duelId) return; // demo verdict is already in state
    let alive = true;
    duelReveal(duelId)
      .then((v) => { if (alive) (v ? setVerdict(v) : setFailed(true)); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [duelId, preloaded]);

  if (failed) {
    return (
      <Shell onClose={onClose}>
        <Center>
          <Text style={{ fontSize: 34, marginBottom: 12 }}>⚔️</Text>
          <Text style={{ color: neutrals.text, fontSize: 18, fontWeight: "800", textAlign: "center" }}>
            This duel isn’t ready to reveal yet.
          </Text>
          <Text style={{ color: neutrals.muted, fontSize: 13, textAlign: "center", marginTop: 8, maxWidth: 280, lineHeight: 19 }}>
            The crowd may still be deciding, or the verdict is on its way. Check back in a moment.
          </Text>
          <View style={{ marginTop: 22 }}><Solid label="Close" onPress={onClose} /></View>
        </Center>
      </Shell>
    );
  }

  if (!verdict) {
    return (
      <Shell onClose={onClose}>
        <Center>
          <ActivityIndicator color={duelHues.gold.base} />
          <Text style={{ color: neutrals.muted, fontSize: 12, letterSpacing: 2, textTransform: "uppercase", marginTop: 14 }}>
            Tallying the verdict…
          </Text>
        </Center>
      </Shell>
    );
  }

  return <Verdict verdict={verdict} onClose={onClose} demo={!!preloaded} youCalledIt={youCalledIt} />;
}

function Verdict({ verdict: v, onClose, demo, youCalledIt }: { verdict: DuelVerdict; onClose: () => void; demo?: boolean; youCalledIt?: boolean | null }) {
  const draw = v.result === "draw" || v.result === "no_contest";
  const winnerSide: RevealSide | null =
    draw ? null
      : v.result === "challenger" ? v.challenger
        : v.result === "opponent" ? v.opponent
          : v.winnerId && v.winnerId === v.challenger.competitorId ? v.challenger
            : v.winnerId && v.winnerId === v.opponent.competitorId ? v.opponent
              : null;

  // Suspense beat: hold "the crowd has decided…" before the payoff lands.
  const [revealed, setRevealed] = useState(false);
  // End-card sponsor (reveal_sponsor) — the reveal's bookend placement.
  // Skipped in the demo preview so the ceremony stays fully offline.
  const [sponsor, setSponsor] = useState<RevealSponsor | null>(null);
  useEffect(() => { if (demo) return; let a = true; revealSponsorOrHouse().then((s) => { if (a) setSponsor(s); }).catch(() => {}); return () => { a = false; }; }, [demo]);
  // Title sponsor for this event ("<Event>, presented by ___").
  const [title, setTitle] = useState<TitleSponsor | null>(null);
  useEffect(() => { if (demo) return; let a = true; if (v.type) titleSponsorEvent(v.type).then((t) => { if (a) setTitle(t); }).catch(() => {}); return () => { a = false; }; }, [v.type, demo]);
  const pop = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const t = setTimeout(() => {
      setRevealed(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); // the crown drops
      if (winnerSide) playSfx("win");
      Animated.spring(pop, { toValue: 1, friction: 5, tension: 120, useNativeDriver: true }).start();
    }, 850);
    return () => clearTimeout(t);
  }, [pop]);

  const scale = pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] });

  const total = Math.max(1, v.challengerVotes + v.opponentVotes);
  const challengerPct = Math.round((v.challengerVotes / total) * 100);

  async function shareVerdict() {
    const hi = Math.max(v.challengerVotes, v.opponentVotes);
    const lo = Math.min(v.challengerVotes, v.opponentVotes);
    const line = winnerSide
      ? `⚔️ The crowd has ruled: ${winnerSide.firstName || winnerSide.name} takes the duel ${hi}–${lo} on Dueliverse.`
      : `⚔️ Deadlock — the crowd split ${v.challengerVotes}–${v.opponentVotes} on Dueliverse.`;
    try { await Share.share({ message: `${line}\n\nWatch & vote, free: ${SHARE_URL}` }); } catch { /* dismissed */ }
  }

  return (
    <Shell onClose={onClose}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 30, alignItems: "center" }}>
        <Text style={{ color: duelHues.gold.hi, fontSize: 10, letterSpacing: 3, textTransform: "uppercase", marginTop: 4 }}>
          The Verdict{v.type ? ` · ${v.type}` : ""}
        </Text>
        {title ? (
          <Text style={{ color: neutrals.muted, fontSize: 10, letterSpacing: 1, textTransform: "uppercase", marginTop: 4 }}>
            presented by <Text style={{ color: duelHues.gold.hi, fontWeight: "800" }}>{title.companyName}</Text>
          </Text>
        ) : null}

        {/* Face-off — the two competitors, crowd colors, VS between them */}
        <View style={{ flexDirection: "row", alignItems: "flex-start", marginTop: 20, alignSelf: "stretch" }}>
          <Competitor side={v.challenger} hue={CHALLENGER_HUE} crowned={winnerSide === v.challenger && revealed} />
          <Text style={{ color: duelHues.gold.hi, fontFamily: displayFont, fontWeight: "700", fontSize: 26, marginTop: 22, marginHorizontal: 6 }}>VS</Text>
          <Competitor side={v.opponent} hue={OPPONENT_HUE} crowned={winnerSide === v.opponent && revealed} />
        </View>

        {/* The payoff — held a beat, then crowned */}
        <View style={{ alignItems: "center", justifyContent: "center", marginTop: 26, minHeight: 112 }}>
          {!revealed ? (
            <Text style={{ color: neutrals.muted, fontSize: 13, letterSpacing: 2, textTransform: "uppercase" }}>
              The crowd has decided…
            </Text>
          ) : (
            <View style={{ alignItems: "center", justifyContent: "center" }}>
              <Animated.Text style={{ fontSize: 40, opacity: pop, transform: [{ scale }] }}>
                {winnerSide ? "👑" : "⚔️"}
              </Animated.Text>
              <Animated.View style={{ alignItems: "center", opacity: pop }}>
                <Text style={{ color: winnerSide ? duelHues.gold.hi : neutrals.text, fontFamily: displayFont, fontSize: 30, fontWeight: "700", marginTop: 8, textAlign: "center" }}>
                  {winnerSide ? `${winnerSide.firstName || winnerSide.name} wins` : "Deadlock"}
                </Text>
                <Animated.View style={{ marginTop: 10, opacity: pop, transform: [{ scaleX: pop }] }}>
                  <Spectrum style={{ width: 190, height: 3, borderRadius: 3 }} />
                </Animated.View>
                <Text style={{ color: duelHues.gold.hi, fontSize: 13, fontStyle: "italic", textAlign: "center", marginTop: 10, maxWidth: 280, lineHeight: 19 }}>
                  {winnerSide ? "The people have spoken." : "Too close to call — a rivalry worth settling."}
                </Text>
              </Animated.View>
            </View>
          )}
        </View>

        {/* The voter's own call — only when this reveal was reached from their verdict */}
        {revealed && youCalledIt != null ? (
          <Animated.View style={{ opacity: pop, marginTop: 2, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7, borderWidth: 1, borderColor: youCalledIt ? status.success : neutrals.border, backgroundColor: (youCalledIt ? status.success : neutrals.muted2) + "1A" }}>
            <Text style={{ color: youCalledIt ? status.success : neutrals.muted, fontSize: 13, fontWeight: "800" }}>
              {youCalledIt ? "✓ You called it" : "You picked the other side"}
            </Text>
          </Animated.View>
        ) : null}

        {/* The tally, revealed — a split bar + counts (only after the beat) */}
        {revealed ? (
          <View style={{ alignSelf: "stretch", marginTop: 8 }}>
            <Text style={{ color: neutrals.muted2, fontSize: 9, letterSpacing: 2, textTransform: "uppercase", textAlign: "center", marginBottom: 10 }}>
              The tally, revealed
            </Text>
            <SplitBar challengerPct={challengerPct} />
            <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 10 }}>
              <TallySide name={v.challenger.firstName || v.challenger.name} votes={v.challengerVotes} pct={challengerPct} hue={CHALLENGER_HUE} align="left" />
              <TallySide name={v.opponent.firstName || v.opponent.name} votes={v.opponentVotes} pct={100 - challengerPct} hue={OPPONENT_HUE} align="right" />
            </View>
            <View style={{ flexDirection: "row", justifyContent: "center", alignItems: "baseline", marginTop: 14 }}>
              <AnimatedCount value={v.totalVotes} style={{ color: neutrals.text, fontWeight: "800", fontSize: 12 }} />
              <Text style={{ color: neutrals.muted, fontSize: 12 }}> {v.totalVotes === 1 ? "vote" : "votes"} cast by the crowd</Text>
            </View>

            {/* Rating movement — per side, winner's climb highlighted */}
            <RatingBlock challenger={v.challenger} opponent={v.opponent} />
          </View>
        ) : null}

        {revealed && sponsor ? <SponsorEndCard sponsor={sponsor} /> : null}

        <View style={{ alignSelf: "stretch", marginTop: 26, gap: 10 }}>
          {!demo ? <Outline label="⇪ Share this verdict" onPress={shareVerdict} /> : null}
          <Solid label="Done" onPress={onClose} full />
        </View>
      </ScrollView>
    </Shell>
  );
}

// reveal_sponsor end-card — a tasteful "presented by" bookend under the verdict.
// Brand color drives the accent; "Shop" links out (no in-app checkout, v1).
function SponsorEndCard({ sponsor }: { sponsor: RevealSponsor }) {
  const accent = sponsor.color || duelHues.gold.base;
  // House card (no paid sponsor): a non-commercial Dueliverse brand bookend so
  // the slot never reads as empty/unsold — no offer, no Shop, no outbound link.
  if (sponsor.isHouse) {
    return (
      <View style={{ alignSelf: "stretch", marginTop: 26, borderRadius: 16, borderWidth: 1, borderColor: accent + "40", backgroundColor: neutrals.surface, padding: 18, alignItems: "center", gap: 10 }}>
        <Text style={{ color: neutrals.muted2, fontSize: 9, letterSpacing: 2, textTransform: "uppercase" }}>Presented by</Text>
        <View style={{ width: 60, height: 60, borderRadius: 14, backgroundColor: accent + "1A", borderWidth: 1, borderColor: accent + "66", alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: 26 }}>⚔️</Text>
        </View>
        <Text style={{ color: neutrals.text, fontWeight: "900", fontSize: 19, fontFamily: displayFont, letterSpacing: 0.5 }}>Dueliverse</Text>
        {sponsor.message ? (
          <Text style={{ color: neutrals.muted, fontSize: 12.5, textAlign: "center", lineHeight: 18, maxWidth: 270 }}>{sponsor.message}</Text>
        ) : null}
      </View>
    );
  }
  return (
    <View style={{ alignSelf: "stretch", marginTop: 26, borderRadius: 16, borderWidth: 1, borderColor: accent + "55", backgroundColor: neutrals.surface, padding: 16, alignItems: "center", gap: 8 }}>
      <Text style={{ color: neutrals.muted2, fontSize: 9, letterSpacing: 2, textTransform: "uppercase" }}>Presented by</Text>
      {sponsor.logoUrl ? (
        <Image source={{ uri: sponsor.logoUrl }} style={{ width: 72, height: 72, borderRadius: 12 }} resizeMode="contain" />
      ) : null}
      <Text style={{ color: neutrals.text, fontWeight: "900", fontSize: 17 }}>{sponsor.name}</Text>
      {sponsor.message || sponsor.tagline ? (
        <Text style={{ color: neutrals.muted, fontSize: 13, textAlign: "center", lineHeight: 19, maxWidth: 280 }}>{sponsor.message || sponsor.tagline}</Text>
      ) : null}
      {sponsor.offer ? (
        <Text style={{ color: accent, fontSize: 13, fontWeight: "800", textAlign: "center" }}>{sponsor.offer}</Text>
      ) : null}
      {sponsor.storeUrl ? (
        <TouchableOpacity onPress={() => Linking.openURL(sponsor.storeUrl!).catch(() => {})} activeOpacity={0.85}
          style={{ marginTop: 4, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 22, backgroundColor: accent }}>
          <Text style={{ color: "#141210", fontWeight: "800", fontSize: 13 }}>Shop {sponsor.name} ›</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function Competitor({ side, hue, crowned }: { side: RevealSide; hue: { hi: string; base: string; shadow: string }; crowned: boolean }) {
  const frame = side.sponsorFrame;
  // Crown (gold) always wins the ring; a sponsor frame rings the avatar otherwise.
  const ringColor = crowned ? duelHues.gold.base : frame ? frame.accentColor : hue.base;
  return (
    <View style={{ flex: 1, alignItems: "center" }}>
      <View
        style={{
          width: 64, height: 64, borderRadius: 32, alignItems: "center", justifyContent: "center",
          backgroundColor: hue.shadow + "55", borderWidth: 2, borderColor: ringColor,
        }}
      >
        <Text style={{ color: crowned ? duelHues.gold.hi : hue.hi, fontSize: 24, fontWeight: "900" }}>
          {(side.firstName || side.name || "?").charAt(0).toUpperCase()}
        </Text>
      </View>
      <Text style={{ color: neutrals.text, fontSize: 14, fontWeight: "900", marginTop: 8, textAlign: "center" }} numberOfLines={1}>
        {side.firstName || side.name}
      </Text>
      {side.lastName ? (
        <Text style={{ color: neutrals.muted, fontSize: 11, textAlign: "center" }} numberOfLines={1}>{side.lastName}</Text>
      ) : null}
      {side.school ? (
        <Text style={{ color: neutrals.muted2, fontSize: 9, letterSpacing: 0.5, textTransform: "uppercase", textAlign: "center", marginTop: 3 }} numberOfLines={1}>
          {side.school}
        </Text>
      ) : null}
      {side.rank ? (
        <Text style={{ color: hue.hi, fontSize: 9, letterSpacing: 0.5, textTransform: "uppercase", textAlign: "center", marginTop: 2 }} numberOfLines={1}>
          {side.rank}
        </Text>
      ) : null}
      {frame ? (
        <View
          style={{
            flexDirection: "row", alignItems: "center", gap: 4, marginTop: 5,
            paddingHorizontal: 7, paddingVertical: 3, borderRadius: 999,
            backgroundColor: frame.accentColor + "1F", borderWidth: 1, borderColor: frame.accentColor + "66",
            maxWidth: "100%",
          }}
        >
          {frame.logoUrl ? (
            <Image source={{ uri: frame.logoUrl }} style={{ width: 12, height: 12, borderRadius: 3 }} />
          ) : (
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: frame.accentColor }} />
          )}
          <Text style={{ color: frame.accentColor, fontSize: 8, fontWeight: "800", letterSpacing: 0.3 }} numberOfLines={1}>
            {frame.label}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

// A two-color split bar that sweeps open to the crowd's split.
function SplitBar({ challengerPct }: { challengerPct: number }) {
  const fill = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(fill, { toValue: 1, duration: 900, useNativeDriver: false }).start();
  }, [fill]);
  const width = fill.interpolate({ inputRange: [0, 1], outputRange: ["50%", `${challengerPct}%`] });
  return (
    <View style={{ height: 24, borderRadius: 8, overflow: "hidden", flexDirection: "row", borderWidth: 1, borderColor: neutrals.border }}>
      <Metal hue="azure" horizontal style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      <Animated.View style={{ width, overflow: "hidden" }}>
        <Metal hue="crimson" horizontal style={{ flex: 1 }} />
      </Animated.View>
    </View>
  );
}

function TallySide({ name, votes, pct, hue, align }: { name: string; votes: number; pct: number; hue: { hi: string; base: string; shadow: string }; align: "left" | "right" }) {
  return (
    <View style={{ alignItems: align === "left" ? "flex-start" : "flex-end", maxWidth: "48%" }}>
      <Text style={{ color: hue.hi, fontSize: 13, fontWeight: "800" }} numberOfLines={1}>{name}</Text>
      <View style={{ flexDirection: "row", alignItems: "baseline" }}>
        <AnimatedCount value={votes} style={{ color: neutrals.text, fontSize: 15, fontWeight: "900" }} />
        <Text style={{ color: neutrals.muted2, fontSize: 11, fontWeight: "700" }}> · {pct}%</Text>
      </View>
    </View>
  );
}

function RatingBlock({ challenger, opponent }: { challenger: RevealSide; opponent: RevealSide }) {
  const hasAny =
    (challenger.ratingBefore != null && challenger.ratingAfter != null) ||
    (opponent.ratingBefore != null && opponent.ratingAfter != null);
  if (!hasAny) return null;
  return (
    <View style={{ marginTop: 22 }}>
      <Text style={{ color: neutrals.muted2, fontSize: 9, letterSpacing: 2, textTransform: "uppercase", textAlign: "center", marginBottom: 10 }}>
        Dueling rating
      </Text>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <RatingPill side={challenger} hue={CHALLENGER_HUE} />
        <RatingPill side={opponent} hue={OPPONENT_HUE} />
      </View>
    </View>
  );
}

function RatingPill({ side, hue }: { side: RevealSide; hue: { hi: string; base: string; shadow: string } }) {
  const has = side.ratingBefore != null && side.ratingAfter != null;
  const delta = has ? (side.ratingAfter as number) - (side.ratingBefore as number) : 0;
  const up = delta >= 0;
  const deltaHue = delta === 0 ? neutrals.muted : up ? status.success : status.danger;
  return (
    <View style={{ flex: 1, backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, paddingVertical: 12, paddingHorizontal: 10, alignItems: "center" }}>
      <Text style={{ color: hue.hi, fontSize: 11, fontWeight: "800" }} numberOfLines={1}>{side.firstName || side.name}</Text>
      {has ? (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginTop: 6 }}>
            <Text style={{ color: neutrals.muted, fontSize: 13, fontWeight: "700" }}>{side.ratingBefore}</Text>
            <Text style={{ color: neutrals.muted2, fontSize: 12 }}>→</Text>
            <Text style={{ color: neutrals.text, fontSize: 20, fontWeight: "900" }}>{side.ratingAfter}</Text>
          </View>
          <View style={{ marginTop: 6, borderRadius: 7, paddingHorizontal: 7, paddingVertical: 2, borderWidth: 1, borderColor: deltaHue, backgroundColor: deltaHue + "22" }}>
            <Text style={{ color: deltaHue, fontSize: 12, fontWeight: "800" }}>
              {delta === 0 ? "±0" : up ? `▲ +${delta}` : `▼ ${delta}`}
            </Text>
          </View>
        </>
      ) : (
        <Text style={{ color: neutrals.muted2, fontSize: 11, marginTop: 8 }}>{side.rating}</Text>
      )}
    </View>
  );
}

// ---- chrome ----------------------------------------------------------------

// Full-screen modal body with a dismiss affordance in the top-right.
function Shell({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <View style={{ flex: 1, backgroundColor: neutrals.bg }}>
      <View style={{ flexDirection: "row", justifyContent: "flex-end", paddingTop: 50, paddingHorizontal: 16, paddingBottom: 6 }}>
        <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          style={{ width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: neutrals.border, backgroundColor: neutrals.surface }}>
          <Text style={{ color: neutrals.muted, fontSize: 18, fontWeight: "700", lineHeight: 20 }}>✕</Text>
        </TouchableOpacity>
      </View>
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}

function Center({ children }: { children: ReactNode }) {
  return <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 26 }}>{children}</View>;
}

// Ghost/outline button — a quieter sibling to Solid (e.g. Share next to Done).
function Outline({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.85} accessibilityRole="button"
      style={{ alignSelf: "stretch", borderRadius: 12, paddingVertical: 14, alignItems: "center", borderWidth: 1, borderColor: duelHues.gold.shadow, backgroundColor: duelHues.gold.shadow + "1A" }}>
      <Text style={{ color: duelHues.gold.hi, fontWeight: "800", fontSize: 15 }}>{label}</Text>
    </TouchableOpacity>
  );
}

function Solid({ label, onPress, full }: { label: string; onPress: () => void; full?: boolean }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.85} accessibilityRole="button"
      style={[{ alignSelf: full ? "stretch" : "center", minWidth: full ? undefined : 120, borderRadius: 12, overflow: "hidden" }, glowStyle(duelHues.gold.base, 14, 0.45)]}>
      <Metal hue="gold" style={{ paddingVertical: 14, paddingHorizontal: 22, alignItems: "center" }}>
        <Text style={{ color: "#2A1E00", fontWeight: "900", fontSize: 15 }}>{label}</Text>
      </Metal>
    </TouchableOpacity>
  );
}
