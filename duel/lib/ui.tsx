import { ReactNode, useEffect, useRef, useState } from "react";
import { View, Text, Platform, TouchableOpacity, Animated, Easing, type ViewStyle, type TextStyle, type StyleProp } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { duelMetalStops, spectrumStops, duelHues, neutrals, type DuelHue } from "@nmao/design-tokens";

// expo-linear-gradient wants a 2+ color tuple, not string[].
type GradientColors = readonly [string, string, ...string[]];

// =====================================================================
// Dueliverse rendering layer — spends the "metallic + vibrant" tokens that
// the app previously left on the table (flat base fills + system sans). Every
// hero surface should read as lit metal, not painted. Georgia is the token's
// ceremonial serif (font.display); RN needs a single family, so we map it.
// =====================================================================

/** Ceremonial display face (font.display). Swap for a bundled face later. */
export const displayFont = Platform.select({ ios: "Georgia", android: "serif", default: "serif" }) as string;

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Same-hue glow BENEATH metal so it reads as lit. RN port of tokens.glow(). */
export function glowStyle(baseHex: string, radius = 18, opacity = 0.55): ViewStyle {
  const [r, g, b] = hexToRgb(baseHex);
  return {
    shadowColor: `rgb(${r}, ${g}, ${b})`,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: opacity,
    shadowRadius: radius,
    elevation: Math.round(radius / 2), // Android fallback (monochrome glow)
  };
}

const DIAG = { start: { x: 0, y: 0 }, end: { x: 1, y: 1 } };
const HORIZ = { start: { x: 0, y: 0.5 }, end: { x: 1, y: 0.5 } };

/** A metal gradient surface for a duel hue (crimson/azure/gold). */
export function Metal({
  hue, colors, style, children, horizontal = false,
}: {
  hue?: DuelHue;
  colors?: readonly string[];
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
  horizontal?: boolean;
}) {
  const stops = (colors ?? duelMetalStops(hue ?? "gold")) as GradientColors;
  return (
    <LinearGradient colors={stops} {...(horizontal ? HORIZ : DIAG)} style={style}>
      {children}
    </LinearGradient>
  );
}

/** The signature 5-color spectrum (reveal energy, key seams). */
export function Spectrum({ style, children, horizontal = true }: { style?: StyleProp<ViewStyle>; children?: ReactNode; horizontal?: boolean }) {
  return (
    <LinearGradient colors={spectrumStops as unknown as GradientColors} {...(horizontal ? HORIZ : DIAG)} style={style}>
      {children}
    </LinearGradient>
  );
}

/** A lit metal button — gradient fill + hue glow + ceremonial label. */
export function MetalButton({
  label, onPress, hue = "gold", disabled, style, textStyle,
}: {
  label: string;
  onPress?: () => void;
  hue?: DuelHue;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}) {
  const base = duelHues[hue].base;
  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      disabled={disabled}
      style={[{ borderRadius: 14, opacity: disabled ? 0.5 : 1 }, !disabled && glowStyle(base, 16, 0.5), style]}
    >
      <Metal hue={hue} style={{ borderRadius: 14, paddingVertical: 15, paddingHorizontal: 20, alignItems: "center", justifyContent: "center" }}>
        <Text style={[{ color: hue === "gold" ? "#2A1E00" : "#fff", fontWeight: "900", fontSize: 15, letterSpacing: 0.5 }, textStyle]}>{label}</Text>
      </Metal>
    </TouchableOpacity>
  );
}

/** Thin metal hairline (dividers, name-plate underlines, seams). */
export function MetalSeam({ hue = "gold", height = 2, style }: { hue?: DuelHue; height?: number; style?: StyleProp<ViewStyle> }) {
  return <Metal hue={hue} horizontal style={[{ height, borderRadius: height }, style]} />;
}

/**
 * A scoreboard-style count-up: the number rolls from a start value to `value`
 * with an eased decel, the way a live tally spins up on a broadcast. On mount it
 * counts up from `from` (default 0); when `value` later changes it animates from
 * the previous value, so a +1 reads as a tick. Pair with a per-item `key` (e.g.
 * the duel id) to replay the spin-up each time the subject changes.
 */
export function AnimatedCount({
  value, from = 0, duration = 900, style,
}: {
  value: number;
  from?: number;
  duration?: number;
  style?: StyleProp<TextStyle>;
}) {
  const anim = useRef(new Animated.Value(from)).current;
  const prev = useRef<number | null>(null);
  const [display, setDisplay] = useState(from);

  useEffect(() => {
    const id = anim.addListener(({ value: v }) => setDisplay(Math.round(v)));
    return () => anim.removeListener(id);
  }, [anim]);

  useEffect(() => {
    const start = prev.current ?? from;          // first run → `from`; later → prior value
    anim.setValue(start);
    Animated.timing(anim, {
      toValue: value,
      duration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,                     // JS listener reads the value
    }).start();
    prev.current = value;
  }, [value, from, duration, anim]);

  return <Animated.Text style={style}>{display.toLocaleString()}</Animated.Text>;
}

const SHIMMER_COLORS = ["transparent", "rgba(255,255,255,0.05)", "rgba(255,255,255,0.11)", "rgba(255,255,255,0.05)", "transparent"] as const;

/**
 * Wraps skeleton placeholders and sweeps a soft light band across them on a loop
 * — the branded "loading" shimmer. Measures its own width so the band travels the
 * full surface. Children are the grey placeholder blocks (see SkelBlock).
 */
export function Shimmer({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [w, setW] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!w) return;
    const loop = Animated.loop(
      Animated.timing(x, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
    );
    loop.start();
    return () => loop.stop();
  }, [w, x]);
  const band = Math.max(90, w * 0.55);
  const translateX = x.interpolate({ inputRange: [0, 1], outputRange: [-band, w] });
  return (
    <View style={[{ overflow: "hidden" }, style]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {children}
      {w > 0 ? (
        <Animated.View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, width: band, transform: [{ translateX }] }}>
          <LinearGradient colors={SHIMMER_COLORS as unknown as GradientColors} {...HORIZ} style={{ flex: 1 }} />
        </Animated.View>
      ) : null}
    </View>
  );
}

/** A single grey placeholder block for skeletons (inside a <Shimmer>). */
export function SkelBlock({ style }: { style?: StyleProp<ViewStyle> }) {
  return <View style={[{ backgroundColor: neutrals.surface2, borderRadius: 6 }, style]} />;
}

function fmtLeft(ms: number): string {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (d >= 1) return `${d}d ${h}h`;
  if (h >= 1) return `${h}h ${m}m`;
  if (m >= 1) return `${m}m ${sec}s`;
  return `${sec}s`;
}

/**
 * Live "voting closes in …" pill — broadcast urgency on a duel. Ticks every
 * second in the final hour (and shows m:ss), every 30s before that. Goes crimson
 * with a pulsing dot under an hour; reads "Voting closed" past the deadline.
 * No-ops (renders nothing) when `to` is absent.
 */
export function Countdown({ to, style }: { to?: string | null; style?: StyleProp<ViewStyle> }) {
  const target = to ? new Date(to).getTime() : 0;
  const [now, setNow] = useState(() => Date.now());
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!target) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(Date.now());
      const left = target - Date.now();
      if (left <= 0) return;                       // settle: stop ticking
      timer = setTimeout(tick, left < 3_600_000 ? 1000 : 30_000);
    };
    tick();
    return () => clearTimeout(timer);
  }, [target]);

  const left = target ? target - now : 0;
  const urgent = left > 0 && left < 3_600_000;

  useEffect(() => {
    if (!urgent) { pulse.setValue(0); return; }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [urgent, pulse]);

  if (!target) return null;
  const closed = left <= 0;
  const accent = urgent ? duelHues.crimson.hi : neutrals.muted;
  const dotOpacity = urgent ? pulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) : 1;

  return (
    <View
      style={[
        { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 6, paddingVertical: 4, paddingHorizontal: 9, borderRadius: 999, backgroundColor: "rgba(0,0,0,0.35)", borderWidth: 1, borderColor: urgent ? "rgba(224,58,74,0.5)" : neutrals.border },
        style,
      ]}
    >
      {!closed ? (
        <Animated.View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: accent, opacity: dotOpacity }} />
      ) : null}
      <Text style={{ color: closed ? neutrals.muted2 : accent, fontSize: 11, fontWeight: "800", letterSpacing: 0.3 }}>
        {closed ? "Voting closed" : `Closes in ${fmtLeft(left)}`}
      </Text>
    </View>
  );
}
