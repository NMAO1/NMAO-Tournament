import { useState } from "react";
import { Modal, View, Text, TextInput, TouchableOpacity, ActivityIndicator } from "react-native";
import { neutrals, hues } from "@nmao/design-tokens";
import { askMyParent } from "../lib/consent";

// =====================================================================
// AskParentPrompt — the "ask my parent" trigger UI (Duel consent Path B).
// A screen opens this when a minor lacks the data gate (duelGateState().data=false)
// and tries to duel. Collects a guardian email/phone and fires askMyParent(),
// which sends the guardian a consent link. On success it shows a "waiting on your
// parent" confirmation. Design: docs/DUEL-GUARDIAN-CONSENT-FLOW.md §1, §8.
//
// Usage:
//   <AskParentPrompt visible={ask} competitorId={id} onClose={() => setAsk(false)} />
// Pass requestPublic to also ask for the public-feed scope up front.
// =====================================================================
export function AskParentPrompt({
  visible, competitorId, onClose, requestPublic = false,
}: {
  visible: boolean;
  competitorId: string;
  onClose: () => void;
  requestPublic?: boolean;
}) {
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  function reset() { setEmail(""); setPhone(""); setErr(null); setSent(false); setBusy(false); }
  function close() { reset(); onClose(); }

  async function send() {
    setErr(null); setBusy(true);
    const gates = requestPublic
      ? (["data", "dueling", "public"] as const)
      : (["data", "dueling"] as const);
    const r = await askMyParent(competitorId, { email, phone }, [...gates]);
    setBusy(false);
    if (!r.ok) { setErr(r.error || "Something went wrong. Please try again."); return; }
    setSent(true);
  }

  const canSend = !busy && (email.trim().length > 0 || phone.trim().length > 0);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.5)" }}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={close} />
        <View style={{ backgroundColor: neutrals.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 20, paddingBottom: 28 }}>
          {sent ? (
            <View style={{ alignItems: "center", paddingVertical: 10 }}>
              <Text style={{ fontSize: 34, marginBottom: 6 }}>✓</Text>
              <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 16, marginBottom: 6 }}>Sent to your parent</Text>
              <Text style={{ color: neutrals.muted2, fontSize: 13, textAlign: "center", lineHeight: 19 }}>
                We've sent a link for a parent or guardian to approve you. You can start dueling as soon as they do.
              </Text>
              <TouchableOpacity onPress={close} style={{ marginTop: 18, backgroundColor: hues.gold.base, borderRadius: 10, paddingVertical: 12, paddingHorizontal: 28 }}>
                <Text style={{ color: "#141210", fontWeight: "800" }}>Got it</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <Text style={{ color: neutrals.text, fontWeight: "800", fontSize: 16, marginBottom: 6 }}>Ask a parent to approve you</Text>
              <Text style={{ color: neutrals.muted2, fontSize: 13, lineHeight: 19, marginBottom: 16 }}>
                A parent or guardian needs to approve before you can duel. Where should we send them a link? You won't be shown publicly until they approve.
              </Text>

              <Text style={{ color: neutrals.muted, fontSize: 11, fontWeight: "700", marginBottom: 4 }}>PARENT'S EMAIL</Text>
              <TextInput
                value={email} onChangeText={setEmail} placeholder="parent@example.com" placeholderTextColor={neutrals.muted2}
                autoCapitalize="none" keyboardType="email-address" autoCorrect={false}
                style={{ color: neutrals.text, borderWidth: 1, borderColor: neutrals.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, marginBottom: 12 }}
              />
              <Text style={{ color: neutrals.muted, fontSize: 11, fontWeight: "700", marginBottom: 4 }}>OR PARENT'S PHONE</Text>
              <TextInput
                value={phone} onChangeText={setPhone} placeholder="(555) 555-1234" placeholderTextColor={neutrals.muted2}
                keyboardType="phone-pad"
                style={{ color: neutrals.text, borderWidth: 1, borderColor: neutrals.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 }}
              />

              {err ? <Text style={{ color: hues.ruby.base, fontSize: 12, marginTop: 10 }}>{err}</Text> : null}

              <TouchableOpacity
                onPress={send} disabled={!canSend}
                style={{ marginTop: 18, backgroundColor: canSend ? hues.gold.base : neutrals.border, borderRadius: 10, paddingVertical: 13, alignItems: "center" }}
              >
                {busy ? <ActivityIndicator color="#141210" /> : <Text style={{ color: canSend ? "#141210" : neutrals.muted2, fontWeight: "800" }}>Send approval link</Text>}
              </TouchableOpacity>
              <TouchableOpacity onPress={close} style={{ marginTop: 8, paddingVertical: 10, alignItems: "center" }}>
                <Text style={{ color: neutrals.muted2, fontSize: 13 }}>Not now</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}
