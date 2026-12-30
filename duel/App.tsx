import { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, SafeAreaView, Modal } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { StatusBar } from "expo-status-bar";
import * as SecureStore from "expo-secure-store";
import type { Session } from "@supabase/supabase-js";
import { neutrals, duelHues, type DuelHue } from "@nmao/design-tokens";
import { supabase } from "./lib/supabase";
import { MetalSeam, displayFont, glowStyle } from "./lib/ui";
import { initSound } from "./lib/sound";
import Arena from "./screens/Arena";
import MyDuels from "./screens/MyDuels";
import Team from "./screens/Team";
import Merch from "./screens/Merch";
import Profile from "./screens/Profile";
import Auth from "./screens/Auth";
import Onboard from "./screens/Onboard";
import Eula from "./screens/Eula";
import Reveal from "./screens/Reveal";
import Verdicts from "./screens/Verdicts";
import type { DuelVerdict } from "./lib/reveal";

const EULA_KEY = "duel_eula_accepted_v1";

// ---------------------------------------------------------------------------
// NMAO Duel — standalone client SKELETON (BLUEPRINT Track D).
// Thin second client over the shared Tournament backend. Opens on the Arena so a
// pure VOTER needs no competitor identity to start (voter-first, BLUEPRINT §2.3).
// Hand-rolled tab shell mirrors the Compete app's pattern. Reveal is a modal
// (reached from a duel result), not a tab — screen stub lives in screens/Reveal.
// ---------------------------------------------------------------------------
type Tab = "arena" | "myduels" | "team" | "merch" | "profile";

type IonName = keyof typeof Ionicons.glyphMap;
const TABS: { key: Tab; label: string; title: string; icon: IonName; iconOff: IonName; tint: DuelHue }[] = [
  { key: "arena", label: "Arena", title: "The Arena", icon: "flame", iconOff: "flame-outline", tint: "crimson" },
  { key: "myduels", label: "My Duels", title: "My Duels", icon: "videocam", iconOff: "videocam-outline", tint: "azure" },
  { key: "team", label: "Team", title: "My Team", icon: "shield", iconOff: "shield-outline", tint: "azure" },
  { key: "merch", label: "Merch", title: "Merch", icon: "bag-handle", iconOff: "bag-handle-outline", tint: "gold" },
  { key: "profile", label: "Profile", title: "Profile", icon: "person-circle", iconOff: "person-circle-outline", tint: "gold" },
];

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [eulaAccepted, setEulaAccepted] = useState<boolean | null>(null); // null = loading
  const [tab, setTab] = useState<Tab>("arena");
  const [authOpen, setAuthOpen] = useState(false);
  const [onboardOpen, setOnboardOpen] = useState(false);
  // The duel Reveal is a modal (not a tab): opened with a live duelId OR a
  // preloaded verdict (the signed-out demo preview). youCalledIt adds the voter's
  // personal line when the reveal is reached from their own settled verdict.
  const [reveal, setReveal] = useState<{ duelId?: string; verdict?: DuelVerdict; youCalledIt?: boolean | null } | null>(null);
  // "Your Verdicts" modal (the payoff loop) + a tick that nudges the Arena to
  // refresh its verdicts banner once the modal has marked results seen.
  const [verdictsOpen, setVerdictsOpen] = useState(false);
  const [verdictsTick, setVerdictsTick] = useState(0);

  useEffect(() => {
    initSound(); // preload UI cues + honor the saved mute (best-effort)
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true); });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setSession(s);
      if (s) setAuthOpen(false); // a fresh session closes the auth sheet
    });
    SecureStore.getItemAsync(EULA_KEY)
      .then((v) => setEulaAccepted(v === "1"))
      .catch(() => setEulaAccepted(false));
    return () => sub.subscription.unsubscribe();
  }, []);

  async function acceptEula() {
    try { await SecureStore.setItemAsync(EULA_KEY, "1"); } catch { /* non-fatal */ }
    setEulaAccepted(true);
  }

  const active = TABS.find((t) => t.key === tab)!;

  // Hold until boot state + EULA status are known, then gate first run on the rules.
  if (!ready || eulaAccepted === null) {
    return <View style={{ flex: 1, backgroundColor: neutrals.bg }} />;
  }
  if (!eulaAccepted) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: neutrals.bg }}>
        <StatusBar style="light" />
        <Eula onAccept={acceptEula} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: neutrals.bg }}>
      <StatusBar style="light" />
      {/* Header */}
      <View style={{ paddingHorizontal: 18, paddingTop: 10, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: neutrals.border, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ color: neutrals.text, fontFamily: displayFont, fontWeight: "700", fontSize: 21, letterSpacing: 0.3 }}>{active.title}</Text>
        {/* Stamped gold wordmark */}
        <View style={{ alignItems: "center", gap: 3 }}>
          <Text style={{ color: duelHues.gold.hi, fontFamily: displayFont, fontWeight: "700", fontSize: 14, letterSpacing: 3 }}>DUELIVERSE</Text>
          <MetalSeam hue="gold" height={2} style={{ width: 92 }} />
        </View>
      </View>

      {/* Body */}
      <View style={{ flex: 1 }}>
        {!ready ? null
          : tab === "arena" ? <Arena session={session} onAuth={() => setAuthOpen(true)} onReveal={(r) => setReveal(r)} onOpenVerdicts={() => setVerdictsOpen(true)} refreshKey={verdictsTick} />
          : tab === "myduels" ? <MyDuels session={session} onAuth={() => setAuthOpen(true)} />
          : tab === "team" ? <Team session={session} onAuth={() => setAuthOpen(true)} />
          : tab === "merch" ? <Merch session={session} onAuth={() => setAuthOpen(true)} />
          : <Profile session={session} onAuth={() => setAuthOpen(true)} onBecome={() => setOnboardOpen(true)} />}
      </View>

      {/* Voter-first auth sheet — dismissable so the Arena stays browsable */}
      <Modal visible={authOpen && !session} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setAuthOpen(false)}>
        <Auth onClose={() => setAuthOpen(false)} />
      </Modal>

      {/* Voter → competitor onboarding (signed-in only) */}
      <Modal visible={onboardOpen && !!session} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOnboardOpen(false)}>
        <Onboard onClose={() => setOnboardOpen(false)} onJoinTeam={() => { setOnboardOpen(false); setTab("team"); }} />
      </Modal>

      {/* "Your Verdicts" — the payoff loop (signed-in voters). A verdict tap opens
          the full Reveal ceremony; closing it nudges the Arena banner to refresh. */}
      <Modal visible={verdictsOpen && !!session} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => { setVerdictsOpen(false); setVerdictsTick((t) => t + 1); }}>
        <Verdicts
          session={session}
          onOpen={({ duelId, calledIt }) => { setVerdictsOpen(false); setVerdictsTick((t) => t + 1); setReveal({ duelId, youCalledIt: calledIt }); }}
          onClose={() => { setVerdictsOpen(false); setVerdictsTick((t) => t + 1); }}
        />
      </Modal>

      {/* The duel Reveal ceremony (modal; live duelId or a preloaded demo verdict) */}
      <Modal visible={!!reveal} animationType="fade" presentationStyle="fullScreen" onRequestClose={() => setReveal(null)}>
        {reveal ? <Reveal duelId={reveal.duelId} verdict={reveal.verdict} youCalledIt={reveal.youCalledIt} onClose={() => setReveal(null)} /> : null}
      </Modal>

      {/* Tab bar */}
      <View style={{ flexDirection: "row", borderTopWidth: 1, borderTopColor: neutrals.border, backgroundColor: neutrals.surface, paddingBottom: 18, paddingTop: 10 }}>
        {TABS.map((t) => {
          const on = t.key === tab;
          const tint = duelHues[t.tint].hi;
          return (
            <TouchableOpacity key={t.key} onPress={() => setTab(t.key)} activeOpacity={0.8} style={{ flex: 1, alignItems: "center", gap: 3, paddingTop: 2 }}>
              {on ? <MetalSeam hue={t.tint} height={3} style={[{ position: "absolute", top: -10, left: "30%", right: "30%", borderRadius: 3 }, glowStyle(duelHues[t.tint].base, 8, 0.7)]} /> : null}
              <Ionicons name={on ? t.icon : t.iconOff} size={22} color={on ? tint : neutrals.muted2} style={on ? glowStyle(duelHues[t.tint].base, 7, 0.6) : undefined} />
              <Text style={{ fontSize: 10, fontWeight: on ? "800" : "500", color: on ? tint : neutrals.muted2 }}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </SafeAreaView>
  );
}
