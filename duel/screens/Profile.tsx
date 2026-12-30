import { useEffect, useState, type ReactNode } from "react";
import { View, Text, ScrollView, TouchableOpacity, Alert, ActivityIndicator, Linking, Switch } from "react-native";
import type { Session } from "@supabase/supabase-js";
import { neutrals, duelHues, status, type DuelHue } from "@nmao/design-tokens";
import { supabase } from "../lib/supabase";
import { signOutUser } from "../lib/auth";
import { myCompetitors, type MyCompetitor } from "../lib/teams";
import {
  myDuelVoterStats, type VoterStats,
  myBlockedDuelists, unblockDuelistAsVoter, type BlockedDuelist,
} from "../lib/duel";
import { Metal, MetalSeam, displayFont, glowStyle } from "../lib/ui";
import { initSound, isSfxMuted, setSfxMuted, playSfx } from "../lib/sound";
import SponsorFramePicker from "../components/SponsorFramePicker";
import PrizeList from "../components/PrizeList";
import GiveawayList from "../components/GiveawayList";
import ChallengeList from "../components/ChallengeList";

const SUPPORT_EMAIL = "support@nmao.us";

// Profile — the voter's record. Three headline tiles (votes cast, daily streak,
// "Called it" accuracy), a Sharp-Eye accuracy bar, competitor status + sponsor
// surfaces (when a competitor), and Safety & contact (blocked accounts, support).
// Voter-first: a pure spectator with no competitor record still gets real stats
// (my_duel_voter_stats reads from duel_votes). Signed-out shows a crisp teaser.
export default function Profile({ session, onAuth, onBecome }: { session: Session | null; onAuth: () => void; onBecome: () => void }) {
  const [comp, setComp] = useState<MyCompetitor | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [stats, setStats] = useState<VoterStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Blocked-accounts drawer state.
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [blocked, setBlocked] = useState<BlockedDuelist[] | null>(null);
  const [blockedBusy, setBlockedBusy] = useState(false);

  // Sound-effects preference (persisted in lib/sound).
  const [sfxOn, setSfxOn] = useState(true);
  useEffect(() => { initSound().then(() => setSfxOn(!isSfxMuted())); }, []);
  function toggleSfx(on: boolean) {
    setSfxOn(on);
    setSfxMuted(!on);
    if (on) playSfx("unlock"); // let them hear it come on
  }

  useEffect(() => {
    let alive = true;
    if (!session) { setComp(null); setLoaded(false); setStats(null); setBlocked(null); setBlockedOpen(false); return; }
    setLoaded(false);
    setStatsLoading(true);
    myCompetitors().then((list) => { if (alive) { setComp(list[0] ?? null); setLoaded(true); } });
    myDuelVoterStats().then((s) => { if (alive) { setStats(s); setStatsLoading(false); } });
    return () => { alive = false; };
  }, [session]);

  function loadBlocked() {
    setBlockedBusy(true);
    myBlockedDuelists().then((list) => { setBlocked(list); setBlockedBusy(false); });
  }
  function toggleBlocked() {
    const next = !blockedOpen;
    setBlockedOpen(next);
    if (next && blocked === null) loadBlocked();
  }
  function unblock(b: BlockedDuelist) {
    Alert.alert("Unblock this duelist?", `${b.name} will appear in your Arena again.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Unblock",
        onPress: async () => {
          const r = await unblockDuelistAsVoter(b.competitorId);
          if (!r.ok) { Alert.alert("Couldn't unblock", r.error || "Please try again."); return; }
          setBlocked((prev) => (prev ?? []).filter((x) => x.competitorId !== b.competitorId));
        },
      },
    ]);
  }

  function confirmDelete() {
    Alert.alert(
      "Delete your account?",
      "This permanently deletes your Dueliverse account and removes your personal data and videos. This can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Continue", style: "destructive", onPress: confirmDeleteFinal },
      ],
    );
  }
  function confirmDeleteFinal() {
    Alert.alert(
      "Are you sure?",
      "Last chance — your account and data will be permanently removed.",
      [
        { text: "Keep my account", style: "cancel" },
        {
          text: "Permanently delete",
          style: "destructive",
          onPress: async () => {
            setDeleting(true);
            const { data, error } = await supabase.functions.invoke("delete-account", { body: {} });
            setDeleting(false);
            const failed = !!error || (data && (data as { ok?: boolean }).ok === false);
            if (failed) {
              Alert.alert("Couldn't delete", error?.message || (data as { error?: string })?.error || `Please contact ${SUPPORT_EMAIL}.`);
              return;
            }
            await signOutUser();
            Alert.alert("Account deleted", "Your account and data have been removed.");
          },
        },
      ],
    );
  }

  // Headline tile values — "—" while signed-out / loading / no data yet.
  const show = (n: number | null | undefined, suffix = "") =>
    session && !statsLoading && n != null ? `${n}${suffix}` : "—";
  const votesVal = show(stats?.votesCast);
  const streakVal = show(stats?.dayStreak);
  const calledVal = session && !statsLoading && stats?.accuracy != null ? `${stats.accuracy}%` : "—";

  return (
    <ScrollView contentContainerStyle={{ padding: 18, gap: 14 }}>
      {/* Headline stat tiles */}
      <View style={{ flexDirection: "row", gap: 10 }}>
        <StatTile label="VOTES" value={votesVal} hue="azure" />
        <StatTile label="DAY STREAK" value={streakVal} hue="crimson" flame={!!stats && stats.dayStreak > 0} />
        <StatTile label="CALLED IT" value={calledVal} hue="gold" />
      </View>

      {/* Sharp-Eye accuracy — the voter's signature stat */}
      <Card>
        <RowLabel>Sharp-Eye accuracy</RowLabel>
        {!session ? (
          <Text style={{ color: neutrals.muted, fontSize: 13, lineHeight: 19 }}>
            Your voting record lives here — votes cast, your daily streak, and how often the crowd's verdict
            matches your call. Sign in to start building it.
          </Text>
        ) : statsLoading ? (
          <ActivityIndicator color={duelHues.gold.base} />
        ) : stats && stats.qualified > 0 ? (
          <View style={{ gap: 8 }}>
            <AccuracyBar pct={stats.accuracy ?? 0} />
            <Text style={{ color: neutrals.muted, fontSize: 12 }}>
              You called <Text style={{ color: neutrals.text, fontWeight: "800" }}>{stats.correct}</Text> of{" "}
              <Text style={{ color: neutrals.text, fontWeight: "800" }}>{stats.qualified}</Text> settled duels right.
            </Text>
          </View>
        ) : (
          <Text style={{ color: neutrals.muted, fontSize: 13, lineHeight: 19 }}>
            Vote on a duel and come back once the crowd settles it — that's when your Sharp-Eye accuracy starts to climb.
          </Text>
        )}
      </Card>

      {/* Competitor status / become-a-competitor CTA (signed-in only) */}
      {session ? (
        comp ? (
          <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 16, gap: 4 }}>
            <Text style={{ color: duelHues.azure.hi, fontWeight: "800", fontSize: 13, letterSpacing: 0.5 }}>COMPETING AS</Text>
            <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 16 }}>{comp.first_name} {comp.last_name}</Text>
            <Text style={{ color: neutrals.muted2, fontSize: 12 }}>{comp.declared_rank || "Rank not set"}</Text>
          </View>
        ) : loaded ? (
          <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 16, gap: 10 }}>
            <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 15 }}>Ready to step into the Arena?</Text>
            <Text style={{ color: neutrals.muted, fontSize: 13, lineHeight: 19 }}>You're here as a voter. Become a competitor to challenge others and have the crowd vote on your duels.</Text>
            <TouchableOpacity onPress={onBecome} activeOpacity={0.85} style={{ borderRadius: 12, overflow: "hidden" }}>
              <Metal hue="gold" style={{ paddingVertical: 13, alignItems: "center" }}>
                <Text style={{ color: "#141210", fontWeight: "800", fontSize: 14 }}>Become a competitor</Text>
              </Metal>
            </TouchableOpacity>
          </View>
        ) : null
      ) : null}

      {/* Equip a sponsor frame (renders only when one is available to this competitor). */}
      {session && comp ? <SponsorFramePicker competitorId={comp.id} /> : null}
      {/* Sponsored prizes won (renders only when the competitor has any). */}
      {session && comp ? <PrizeList competitorId={comp.id} /> : null}
      {/* Sponsor challenges with live progress (renders only when any are active). */}
      {session && comp ? <ChallengeList competitorId={comp.id} /> : null}
      {/* Open sponsor giveaways (renders only when there are any). */}
      {session && comp ? <GiveawayList competitorId={comp.id} /> : null}

      {/* Preferences */}
      <RowLabel>Preferences</RowLabel>
      <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, overflow: "hidden" }}>
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 13, gap: 12 }}>
          <Text style={{ fontSize: 16 }}>🔊</Text>
          <View style={{ flex: 1 }}>
            <Text style={{ color: neutrals.text, fontSize: 15, fontWeight: "700" }}>Sound effects</Text>
            <Text style={{ color: neutrals.muted2, fontSize: 11, marginTop: 1 }}>Cues on unlock, vote, and verdict</Text>
          </View>
          <Switch
            value={sfxOn}
            onValueChange={toggleSfx}
            trackColor={{ false: neutrals.surface2, true: duelHues.gold.shadow }}
            thumbColor={sfxOn ? duelHues.gold.hi : neutrals.muted2}
          />
        </View>
      </View>

      {/* Safety & contact */}
      <RowLabel>Safety &amp; contact</RowLabel>
      <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, overflow: "hidden" }}>
        {session ? (
          <>
            <ActionRow
              icon="🚫"
              label="Blocked accounts"
              value={blocked ? String(blocked.length) : undefined}
              chevron={blockedOpen ? "▾" : "▸"}
              onPress={toggleBlocked}
            />
            {blockedOpen ? (
              <View style={{ borderTopWidth: 1, borderTopColor: neutrals.border, paddingHorizontal: 14, paddingVertical: 10 }}>
                {blockedBusy ? (
                  <ActivityIndicator color={duelHues.gold.base} />
                ) : blocked && blocked.length > 0 ? (
                  blocked.map((b) => (
                    <View key={b.competitorId} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8 }}>
                      <View style={{ flex: 1, paddingRight: 10 }}>
                        <Text style={{ color: neutrals.text, fontSize: 14, fontWeight: "700" }} numberOfLines={1}>{b.name}</Text>
                        {b.school ? <Text style={{ color: neutrals.muted2, fontSize: 11 }} numberOfLines={1}>{b.school}</Text> : null}
                      </View>
                      <TouchableOpacity onPress={() => unblock(b)} activeOpacity={0.8}
                        style={{ borderRadius: 8, borderWidth: 1, borderColor: duelHues.azure.shadow, paddingHorizontal: 12, paddingVertical: 6 }}>
                        <Text style={{ color: duelHues.azure.hi, fontSize: 12, fontWeight: "700" }}>Unblock</Text>
                      </TouchableOpacity>
                    </View>
                  ))
                ) : (
                  <Text style={{ color: neutrals.muted2, fontSize: 12, paddingVertical: 4 }}>
                    You haven't blocked anyone. Block a duelist from any duel to stop seeing or being matched with them.
                  </Text>
                )}
              </View>
            ) : null}
            <Divider />
          </>
        ) : null}
        <ActionRow icon="✉️" label="Contact support" value={SUPPORT_EMAIL}
          onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {})} />
      </View>
      <Text style={{ color: neutrals.muted2, fontSize: 11, lineHeight: 16, paddingHorizontal: 2 }}>
        Found something wrong in a duel? Tap <Text style={{ color: neutrals.muted }}>Report a problem</Text> on that duel —
        every report is reviewed and content can be hidden pending review.
      </Text>

      {session ? (
        <View style={{ gap: 6, marginTop: 4 }}>
          <Text style={{ color: neutrals.muted2, fontSize: 12, textAlign: "center" }}>Signed in as {session.user.email ?? "you"}</Text>
          <TouchableOpacity onPress={() => signOutUser()} style={{ padding: 12, alignItems: "center" }}>
            <Text style={{ color: duelHues.crimson.hi, fontWeight: "700", fontSize: 13 }}>Sign out</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={confirmDelete} disabled={deleting} style={{ padding: 10, alignItems: "center" }}>
            <Text style={{ color: neutrals.muted2, fontSize: 12, textDecorationLine: "underline" }}>
              {deleting ? "Deleting…" : "Delete my account"}
            </Text>
          </TouchableOpacity>
        </View>
      ) : (
        <TouchableOpacity onPress={onAuth} activeOpacity={0.85} style={{ marginTop: 4, borderRadius: 12, overflow: "hidden" }}>
          <Metal hue="gold" style={{ paddingVertical: 14, alignItems: "center" }}>
            <Text style={{ color: "#141210", fontWeight: "800", fontSize: 15 }}>Create a free account · Sign in</Text>
          </Metal>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}

// ---- pieces ----------------------------------------------------------------

function StatTile({ label, value, hue, flame }: { label: string; value: string; hue: DuelHue; flame?: boolean }) {
  const accent = duelHues[hue].hi;
  return (
    <View style={{ flex: 1, backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, overflow: "hidden" }}>
      <MetalSeam hue={hue} height={3} />
      <View style={{ paddingVertical: 14, paddingHorizontal: 8, alignItems: "center", gap: 3 }}>
        <Text style={{ color: accent, fontFamily: displayFont, fontWeight: "700", fontSize: 24 }}>
          {flame ? "🔥" : ""}{value}
        </Text>
        <Text style={{ color: neutrals.muted2, fontSize: 9, letterSpacing: 0.6, fontWeight: "700" }}>{label}</Text>
      </View>
    </View>
  );
}

function AccuracyBar({ pct }: { pct: number }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <View>
      <View style={{ height: 12, borderRadius: 6, overflow: "hidden", backgroundColor: neutrals.surface2, borderWidth: 1, borderColor: neutrals.border }}>
        <View style={{ width: `${clamped}%`, height: "100%", overflow: "hidden" }}>
          <Metal hue="gold" horizontal style={{ flex: 1 }} />
        </View>
      </View>
      <Text style={{ color: duelHues.gold.hi, fontFamily: displayFont, fontWeight: "700", fontSize: 18, marginTop: 6 }}>{clamped}%</Text>
    </View>
  );
}

function ActionRow({ icon, label, value, chevron, onPress }: { icon: string; label: string; value?: string; chevron?: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7}
      style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 14 }}>
      <Text style={{ fontSize: 15 }}>{icon}</Text>
      <Text style={{ color: neutrals.text, fontSize: 14, fontWeight: "600", flex: 1 }}>{label}</Text>
      {value ? <Text style={{ color: neutrals.muted2, fontSize: 12 }}>{value}</Text> : null}
      <Text style={{ color: neutrals.muted2, fontSize: 14 }}>{chevron ?? "›"}</Text>
    </TouchableOpacity>
  );
}

function Divider() {
  return <View style={{ height: 1, backgroundColor: neutrals.border }} />;
}

function Card({ children }: { children: ReactNode }) {
  return (
    <View style={{ backgroundColor: neutrals.surface, borderRadius: 12, borderWidth: 1, borderColor: neutrals.border, padding: 16, gap: 10 }}>
      {children}
    </View>
  );
}

function RowLabel({ children }: { children: ReactNode }) {
  return <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 14 }}>{children}</Text>;
}
