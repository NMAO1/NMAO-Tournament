import { useEffect, useState } from "react";
import { View, Text, ScrollView, TouchableOpacity, Modal, ActivityIndicator } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { neutrals, duelHues, status as statusColors } from "@nmao/design-tokens";
import { myDuelResults, currentDuelPassword, type DuelResult } from "../lib/duel";
import { myCompetitors } from "../lib/teams";
import Reveal from "./Reveal";

// My Duels: enter a duel (→ request_duel, consent-gated), see active/pending, and
// settled results (my_duel_results). Tapping a settled result opens the Reveal
// ceremony. Create + consent gating land in the team-join slice; results + reveal
// are wired here. Needs a competitor identity (signed-in competitor).
export default function MyDuels({ session, onAuth }: { session: Session | null; onAuth: () => void }) {
  const [results, setResults] = useState<DuelResult[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [reveal, setReveal] = useState<string | null>(null); // active reveal duel_id
  const [pw, setPw] = useState<string | null>(null);         // this week's say-on-camera password

  useEffect(() => {
    if (!session) { setPw(null); return; }
    let alive = true;
    currentDuelPassword().then((p) => { if (alive) setPw(p); });
    return () => { alive = false; };
  }, [session]);

  useEffect(() => {
    let alive = true;
    if (!session) { setResults(null); return; }
    setLoading(true);
    (async () => {
      const comps = await myCompetitors();
      if (!alive) return;
      if (!comps.length) { setResults([]); setLoading(false); return; }
      const r = await myDuelResults(comps[0].id);
      if (!alive) return;
      setResults(r);
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [session]);

  return (
    <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }}>
      <TouchableOpacity style={{ backgroundColor: duelHues.crimson.base, borderRadius: 12, padding: 16, alignItems: "center" }}>
        <Text style={{ color: "#fff", fontWeight: "900", fontSize: 15 }}>⚔️  Enter a duel</Text>
      </TouchableOpacity>
      <Text style={{ color: neutrals.muted2, fontSize: 11, fontStyle: "italic", textAlign: "center" }}>
        Skeleton — will open the event picker and call request_duel (consent-gated for minors).
      </Text>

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
      <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 16 }}>
        <Text style={{ color: neutrals.muted2, fontSize: 12 }}>No active duels yet.</Text>
      </View>

      <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14, marginTop: 8 }}>Results</Text>
      {!session ? (
        <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 16 }}>
          <Text style={{ color: neutrals.muted2, fontSize: 12 }}>Your settled duels will appear here.</Text>
        </View>
      ) : loading ? (
        <View style={{ padding: 16, alignItems: "center" }}><ActivityIndicator color={duelHues.gold.base} /></View>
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

      {/* Duel reveal ceremony — opened from a settled result */}
      <Modal visible={!!reveal} animationType="slide" onRequestClose={() => setReveal(null)}>
        {reveal ? <Reveal duelId={reveal} onClose={() => setReveal(null)} /> : null}
      </Modal>
    </ScrollView>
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
