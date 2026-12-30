import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from "expo-audio";
import * as SecureStore from "expo-secure-store";

// =====================================================================
// Dueliverse sound layer — tiny, tasteful UI cues for the key moments: the vote
// unlock, the vote itself, and the crowd's verdict. PLACEHOLDER tones (synth,
// generated) — swap assets/sfx/*.wav for pro SFX later (same filenames).
// Respects the iOS silent switch (playsInSilentMode:false) and a user mute
// (persisted). Fully guarded: if anything fails, playback is a no-op, never a
// crash — the haptics still fire regardless.
// =====================================================================

export type SfxName = "unlock" | "vote" | "win";

const MUTE_KEY = "duel_sfx_muted_v1";
const SOURCES: Record<SfxName, number> = {
  unlock: require("../assets/sfx/unlock.wav"),
  vote: require("../assets/sfx/vote.wav"),
  win: require("../assets/sfx/win.wav"),
};

let muted = false;
let initialized = false;
const players: Partial<Record<SfxName, AudioPlayer>> = {};

export async function initSound(): Promise<void> {
  if (initialized) return;
  initialized = true;
  try { muted = (await SecureStore.getItemAsync(MUTE_KEY)) === "1"; } catch { /* default unmuted */ }
  try { await setAudioModeAsync({ playsInSilentMode: false }); } catch { /* best-effort */ }
  for (const name of Object.keys(SOURCES) as SfxName[]) {
    try { players[name] = createAudioPlayer(SOURCES[name]); } catch { /* skip this cue */ }
  }
}

export function isSfxMuted(): boolean { return muted; }

export async function setSfxMuted(next: boolean): Promise<void> {
  muted = next;
  try { await SecureStore.setItemAsync(MUTE_KEY, next ? "1" : "0"); } catch { /* non-fatal */ }
}

/** Fire a UI cue (fire-and-forget). No-op when muted or if the player is absent. */
export function playSfx(name: SfxName): void {
  if (muted) return;
  const p = players[name];
  if (!p) return;
  (async () => {
    try { await p.seekTo(0); } catch { /* fresh player may already be at 0 */ }
    try { p.play(); } catch { /* ignore */ }
  })();
}
