import { supabase } from "./supabase";

// Duel video upload — mirrors the Compete app's app/lib/upload.ts (shared bucket
// + path convention). The picked file is uploaded to the private entry-videos
// bucket under the competitor's own folder (competitor-scoped storage RLS via the
// session). Returns the storage PATH, which submit_duel_video records and
// get-playback-url (duel branch) later signs for the ring.
export type PickedVideo = { uri: string; mimeType?: string | null; fileName?: string | null };

const extFor = (v: PickedVideo): string => {
  const fromName = v.fileName?.split(".").pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,4}$/.test(fromName)) return fromName;
  if (v.mimeType?.includes("quicktime")) return "mov";
  if (v.mimeType?.includes("webm")) return "webm";
  return "mp4";
};
const ctypeFor = (ext: string): string =>
  ext === "mov" ? "video/quicktime" : ext === "webm" ? "video/webm" : "video/mp4";

async function putEntryVideo(path: string, v: PickedVideo, ext: string): Promise<string> {
  const buf = await (await fetch(v.uri)).arrayBuffer();
  const { error } = await supabase.storage.from("entry-videos").upload(path, buf, {
    contentType: ctypeFor(ext),
    upsert: true,
  });
  if (error) throw new Error(error.message);
  return path;
}

export async function uploadDuelVideo(competitorId: string, duelId: string, v: PickedVideo): Promise<string> {
  const ext = extFor(v);
  return putEntryVideo(`${competitorId}/duel-${duelId}_${Date.now()}.${ext}`, v, ext);
}

// Video-first entry: upload the clip BEFORE a duel exists (video-required-to-enter
// flow). Stored under the competitor's own folder (same bucket + storage RLS);
// request_duel's 3-arg overload records this PATH on the queue entry and then on
// the created duel's challenger/opponent_video, which get-playback-url later signs.
export async function uploadDuelEntryVideo(competitorId: string, v: PickedVideo): Promise<string> {
  const ext = extFor(v);
  return putEntryVideo(`${competitorId}/entry-${Date.now()}.${ext}`, v, ext);
}
