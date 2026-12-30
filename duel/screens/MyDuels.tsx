import { useCallback, useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, Modal, ActivityIndicator, Alert } from "react-native";
import * as ImagePicker from "expo-image-picker";
import type { Session } from "@supabase/supabase-js";
import { neutrals, duelHues, status as statusColors } from "@nmao/design-tokens";
import {
  myDuelResults, currentDuelPassword, duelEvents, requestDuelWithVideo, respondToDuel,
  submitDuelVideo, myActiveDuels, type DuelResult, type DuelEvent, type ActiveDuel,
} from "../lib/duel";
import { uploadDuelVideo, uploadDuelEntryVideo } from "../lib/upload";
import { duelGateState } from "../lib/gates";
import { myCompetitors } from "../lib/teams";
import { MetalButton } from "../lib/ui";
import Reveal from "./Reveal";

const EXPORT_PRESET = ImagePicker.VideoExportPreset.H264_1920x1080;

// My Duels: enter a duel (→ request_duel, consent-gated for minors), respond to
// pending challenges, upload your weekly video (say the password), and open the
// Reveal on a settled result. Needs a signed-in competitor identity.
export default function MyDuels({ session, onAuth }: { session: Session | null; onAuth: () => void }) {
  const [competitorId, setCompetitorId] = useState<string | null>(null);
  const [canDuel, setCanDuel] = useState(false);
  const [active, setActive] = useState<ActiveDuel[]>([]);
  const [results, setResults] = useState<DuelResult[] | null>(null);
  const [events, setEvents] = useState<DuelEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // duel id currently uploading
  const [reveal, setReveal] = useState<string | null>(null);
  const [pw, setPw] = useState<string | null>(null);

  const refresh = useCallback(async (cid: string) => {
    const [a, r] = await Promise.all([myActiveDuels(cid), myDuelResults(cid)]);
    setActive(a);
    setResults(r);
  }, []);

  useEffect(() => {
    let alive = true;
    if (!session) { setResults(null); setActive([]); setCompetitorId(null); setCanDuel(false); setPw(null); return; }
    setLoading(true);
    (async () => {
      const [comps, ev, p] = await Promise.all([myCompetitors(), duelEvents(), currentDuelPassword()]);
      if (!alive) return;
      setEvents(ev);
      setPw(p);
      if (!comps.length) { setResults([]); setLoading(false); return; }
      const cid = comps[0].id;
      setCompetitorId(cid);
      const gate = await duelGateState(cid);
      if (!alive) return;
      setCanDuel(gate.dueling);
      await refresh(cid);
      if (alive) setLoading(false);
    })();
    return () => { alive = false; };
  }, [session, refresh]);

  // Video-FIRST entry: pick an event, film/upload the clip, THEN enter. You can't
  // be matched without a video, so there's no post-match upload and no no-show.
  function enterDuel() {
    if (!competitorId) { onAuth(); return; }
    if (busy) return;
    if (!canDuel) {
      Alert.alert(
        "Consent needed to duel",
        "Dueling has to be approved before you can enter. If you're under 18, a parent or guardian must give consent first. You can still watch and vote in the Arena.",
      );
      return;
    }
    if (!events.length) { Alert.alert("No events", "Duel events aren't available right now — try again soon."); return; }
    Alert.alert(
      "Choose your event",
      "You'll film your entry next — then we match you with a waiting opponent (or hold your spot until one joins).",
      [
        ...events.map((e) => ({ text: e.name, onPress: () => enterWithVideo(e.code) })),
        { text: "Cancel", style: "cancel" as const },
      ],
    );
  }

  async function enterWithVideo(eventCode: string) {
    if (!competitorId || busy) return;
    const go = await new Promise<boolean>((resolve) => {
      Alert.alert(
        "Film your entry",
        `Say this week's password out loud on camera${pw ? ` — "${pw}"` : ""}, then your form. One unedited take. You're matched the moment you enter — a wrong or missing password can be reported and disqualified.`,
        [
          { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
          { text: "Choose video", onPress: () => resolve(true) },
        ],
      );
    });
    if (!go) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert("Permission needed", "Allow video library access to enter a duel."); return; }
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"], videoExportPreset: EXPORT_PRESET, videoMaxDuration: 150, quality: 1 });
    if (res.canceled || !res.assets?.length) return;
    const a = res.assets[0];
    setBusy("entering");
    try {
      const path = await uploadDuelEntryVideo(competitorId, { uri: a.uri, mimeType: a.mimeType, fileName: a.fileName });
      const r = await requestDuelWithVideo(competitorId, eventCode, path);
      if (!r.ok) throw new Error(r.error || "Couldn't enter");
      Alert.alert(
        r.queued ? "You're in the queue" : "Matched — you're live!",
        r.queued
          ? "Your video's in. We'll match you when an opponent enters, and voting opens automatically."
          : "You've been matched and voting is open — the crowd is deciding now. Watch for the result.",
      );
      await refresh(competitorId);
    } catch (e) {
      Alert.alert("Couldn't enter", (e as Error).message || "Please try again.");
    } finally {
      setBusy(null);
    }
  }

  function respond(duelId: string, accept: boolean) {
    if (!competitorId) return;
    Alert.alert(accept ? "Accept this duel?" : "Decline this duel?", undefined, [
      { text: "Cancel", style: "cancel" as const },
      {
        text: accept ? "Accept" : "Decline",
        style: accept ? "default" : "destructive",
        onPress: async () => {
          const res = await respondToDuel(duelId, accept);
          if (!res.ok) Alert.alert("Couldn't respond", res.error || "Try again.");
          await refresh(competitorId);
        },
      },
    ]);
  }

  async function uploadFor(duel: ActiveDuel) {
    if (!competitorId) return;
    if (busy) return; // one upload at a time — don't clobber an in-flight one
    const go = await new Promise<boolean>((resolve) => {
      Alert.alert(
        "Film your duel video",
        `Say this week's password out loud on camera${pw ? ` — "${pw}"` : ""}, then your form. One unedited take. A wrong or missing password can be reported and disqualified.`,
        [
          { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
          { text: "Choose video", onPress: () => resolve(true) },
        ],
      );
    });
    if (!go) return;
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) { Alert.alert("Permission needed", "Allow video library access to upload your duel."); return; }
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["videos"], videoExportPreset: EXPORT_PRESET, videoMaxDuration: 150, quality: 1 });
    if (res.canceled || !res.assets?.length) return;
    const a = res.assets[0];
    setBusy(duel.id);
    try {
      const path = await uploadDuelVideo(competitorId, duel.id, { uri: a.uri, mimeType: a.mimeType, fileName: a.fileName });
      const sub = await submitDuelVideo(duel.id, competitorId, path);
      if (!sub.ok) throw new Error(sub.error || "submit failed");
      Alert.alert("Video submitted", "Your duel video is in. You'll be notified when voting opens.");
      await refresh(competitorId);
    } catch (e) {
      Alert.alert("Upload failed", (e as Error).message || "Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }}>
      <MetalButton label={busy === "entering" ? "Entering…" : "⚔️  Enter a duel"} hue="crimson" onPress={enterDuel} textStyle={{ color: "#fff", fontSize: 16 }} />
      {session && !canDuel ? (
        <Text style={{ color: neutrals.muted2, fontSize: 11, textAlign: "center" }}>
          Dueling needs consent first (a parent/guardian for minors). You can watch & vote now.
        </Text>
      ) : null}

      {pw ? (
        <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: duelHues.gold.base, padding: 14 }}>
          <Text style={{ color: neutrals.muted2, fontSize: 10.5, letterSpacing: 1, textTransform: "uppercase", fontWeight: "700" }}>
            This week's password — say it on camera
          </Text>
          <Text style={{ color: duelHues.gold.base, fontSize: 24, fontWeight: "900", letterSpacing: 2, marginTop: 4 }}>{pw}</Text>
          <Text style={{ color: neutrals.muted2, fontSize: 11, marginTop: 4 }}>
            Say it before your form, one unedited take. A wrong or missing password can be reported and disqualified.
          </Text>
        </View>
      ) : null}

      <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14, marginTop: 8 }}>Active</Text>
      {loading ? (
        <View style={{ padding: 16, alignItems: "center" }}><ActivityIndicator color={duelHues.gold.base} /></View>
      ) : active.length ? (
        <View style={{ gap: 8 }}>
          {active.map((d) => (
            <View key={d.id} style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 14, gap: 10 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 13 }}>{d.event?.toUpperCase() || "DUEL"}</Text>
                <Text style={{ color: neutrals.muted2, fontSize: 11 }}>{d.status.replace("_", " ")}</Text>
              </View>
              {d.status === "pending" ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <ActBtn label="Accept" onPress={() => respond(d.id, true)} />
                  <ActBtn label="Decline" danger onPress={() => respond(d.id, false)} />
                </View>
              ) : d.myVideoIn ? (
                <Text style={{ color: statusColors.success, fontSize: 12, fontWeight: "700" }}>✓ Video submitted — waiting on the ring.</Text>
              ) : d.status === "accepted" ? (
                busy === d.id ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <ActivityIndicator color={duelHues.gold.base} /><Text style={{ color: neutrals.muted, fontSize: 12 }}>Uploading…</Text>
                  </View>
                ) : (
                  <ActBtn label="⬆  Upload your video" onPress={() => uploadFor(d)} />
                )
              ) : (
                <Text style={{ color: neutrals.muted2, fontSize: 12 }}>In progress…</Text>
              )}
            </View>
          ))}
        </View>
      ) : (
        <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 16 }}>
          <Text style={{ color: neutrals.muted2, fontSize: 12 }}>No active duels yet.</Text>
        </View>
      )}

      <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14, marginTop: 8 }}>Results</Text>
      {!session ? (
        <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 16 }}>
          <Text style={{ color: neutrals.muted2, fontSize: 12 }}>Your settled duels will appear here.</Text>
        </View>
      ) : results && results.length ? (
        <View style={{ gap: 8 }}>
          {results.map((r) => (
            <TouchableOpacity key={r.duel_id} onPress={() => setReveal(r.duel_id)} activeOpacity={0.8}
              style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 14 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <ResultBadge result={r.result} />
                <Text style={{ color: neutrals.muted, fontSize: 12 }}>{formatWhen(r.created_at)}</Text>
              </View>
              <Text style={{ color: duelHues.gold.hi, fontSize: 12, fontWeight: "700" }}>Reveal ›</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : (
        <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 16 }}>
          <Text style={{ color: neutrals.muted2, fontSize: 12 }}>No settled duels yet — enter the Arena to get started.</Text>
        </View>
      )}

      {!session ? (
        <TouchableOpacity onPress={onAuth} style={{ marginTop: 6, alignItems: "center" }}>
          <Text style={{ color: duelHues.gold.hi, fontWeight: "700", fontSize: 13 }}>Sign in to compete</Text>
        </TouchableOpacity>
      ) : null}

      <Modal visible={!!reveal} animationType="slide" onRequestClose={() => setReveal(null)}>
        {reveal ? <Reveal duelId={reveal} onClose={() => setReveal(null)} /> : null}
      </Modal>
    </ScrollView>
  );
}

function ActBtn({ label, onPress, danger }: { label: string; onPress: () => void; danger?: boolean }) {
  return (
    <TouchableOpacity onPress={onPress} style={{ flex: 1, alignItems: "center", paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: danger ? statusColors.danger : duelHues.gold.base, backgroundColor: (danger ? statusColors.danger : duelHues.gold.base) + "14" }}>
      <Text style={{ color: danger ? statusColors.danger : duelHues.gold.hi, fontWeight: "800", fontSize: 13 }}>{label}</Text>
    </TouchableOpacity>
  );
}

function ResultBadge({ result }: { result: string }) {
  const r = (result || "").toLowerCase();
  const won = r === "won" || r === "win" || r === "challenger" || r === "opponent_won"; // tolerant; server strings vary
  const label = r.includes("draw") || r.includes("no_contest") ? "DRAW" : won ? "WON" : r ? "LOST" : "—";
  const hue = label === "WON" ? statusColors.success : label === "LOST" ? statusColors.danger : neutrals.muted;
  return (
    <View style={{ borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3, borderWidth: 1, borderColor: hue, backgroundColor: hue + "1A" }}>
      <Text style={{ color: hue, fontSize: 11, fontWeight: "800", letterSpacing: 0.5 }}>{label}</Text>
    </View>
  );
}

function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}
