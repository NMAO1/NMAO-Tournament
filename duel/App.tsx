import { useEffect, useState } from "react";
import { View, Text, TouchableOpacity, SafeAreaView, Modal } from "react-native";
import { StatusBar } from "expo-status-bar";
import * as SecureStore from "expo-secure-store";
import type { Session } from "@supabase/supabase-js";
import { neutrals, duelHues } from "@nmao/design-tokens";
import { supabase } from "./lib/supabase";
import Arena from "./screens/Arena";
import MyDuels from "./screens/MyDuels";
import Team from "./screens/Team";
import Merch from "./screens/Merch";
import Profile from "./screens/Profile";
import Auth from "./screens/Auth";
import Onboard from "./screens/Onboard";
import Eula from "./screens/Eula";

const EULA_KEY = "duel_eula_accepted_v1";

// ---------------------------------------------------------------------------
// NMAO Duel — standalone client SKELETON (BLUEPRINT Track D).
// Thin second client over the shared Tournament backend. Opens on the Arena so a
// pure VOTER needs no competitor identity to start (voter-first, BLUEPRINT §2.3).
// Hand-rolled tab shell mirrors the Compete app's pattern. Reveal is a modal
// (reached from a duel result), not a tab — screen stub lives in screens/Reveal.
// ---------------------------------------------------------------------------
type Tab = "arena" | "myduels" | "team" | "merch" | "profile";

const TABS: { key: Tab; label: string; title: string; icon: string; hue: string }[] = [
  { key: "arena", label: "Arena", title: "The Arena", icon: "⚔️", hue: duelHues.crimson.hi },
  { key: "myduels", label: "My Duels", title: "My Duels", icon: "🥋", hue: duelHues.azure.hi },
  { key: "team", label: "Team", title: "My Team", icon: "🛡️", hue: duelHues.azure.hi },
  { key: "merch", label: "Merch", title: "Merch", icon: "🛍️", hue: duelHues.gold.hi },
  { key: "profile", label: "Profile", title: "Profile", icon: "👤", hue: neutrals.text },
];

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [eulaAccepted, setEulaAccepted] = useState<boolean | null>(null); // null = loading
  const [tab, setTab] = useState<Tab>("arena");
  const [authOpen, setAuthOpen] = useState(false);
  const [onboardOpen, setOnboardOpen] = useState(false);

  useEffect(() => {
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
        <Text style={{ color: active.hue, fontWeight: "900", fontSize: 18, letterSpacing: 1 }}>{active.title}</Text>
        <Text style={{ color: duelHues.gold.base, fontWeight: "900", fontSize: 13, letterSpacing: 2 }}>DUELIVERSE</Text>
      </View>

      {/* Body */}
      <View style={{ flex: 1 }}>
        {!ready ? null
          : tab === "arena" ? <Arena session={session} onAuth={() => setAuthOpen(true)} />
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

      {/* Tab bar */}
      <View style={{ flexDirection: "row", borderTopWidth: 1, borderTopColor: neutrals.border, backgroundColor: neutrals.surface, paddingBottom: 18, paddingTop: 8 }}>
        {TABS.map((t) => {
          const on = t.key === tab;
          return (
            <TouchableOpacity key={t.key} onPress={() => setTab(t.key)} style={{ flex: 1, alignItems: "center", gap: 3 }}>
              <Text style={{ fontSize: 20, opacity: on ? 1 : 0.5 }}>{t.icon}</Text>
              <Text style={{ fontSize: 10, fontWeight: on ? "800" : "500", color: on ? t.hue : neutrals.muted2 }}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </SafeAreaView>
  );
}
