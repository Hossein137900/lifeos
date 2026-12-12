import { ObjectId } from "mongodb";
import { z } from "zod";
import { getDb } from "@/src/core/db/client";
import { withMutationReceipt } from "@/src/core/db/mutation";
import { fileCollection } from "@/src/modules/files/service";

const id = z.string().regex(/^[0-9a-f]{24}$/i);
export const trackSchema = z.object({ fileId: id, title: z.string().trim().min(1).max(160),
  artist: z.string().trim().max(120).default(""), operationId: z.uuid() });
export const playlistSchema = z.object({ name: z.string().trim().min(2).max(100),
  trackIds: z.array(id).max(100), operationId: z.uuid() });
export const progressSchema = z.object({ trackId: id, positionSeconds: z.number().finite().min(0).max(864000),
  durationSeconds: z.number().finite().min(0).max(864000).nullable(), operationId: z.uuid() });
type Track = { _id: ObjectId; ownerId: string; fileId: ObjectId; title: string; artist: string;
  createdAt: Date; updatedAt: Date; deletedAt?: Date; version: number; schemaVersion: number };
type Playlist = { _id: ObjectId; ownerId: string; name: string; trackIds: ObjectId[];
  createdAt: Date; updatedAt: Date; deletedAt?: Date; version: number; schemaVersion: number };
type Progress = { ownerId: string; trackId: ObjectId; positionSeconds: number; durationSeconds: number | null;
  updatedAt: Date; version: number };
const tracks = () => getDb().collection<Track>("audioTracks");
const playlists = () => getDb().collection<Playlist>("playlists");
const progress = () => getDb().collection<Progress>("playbackProgress");
export const trackDto = (item: Track, positionSeconds = 0) => ({ id: item._id.toHexString(),
  fileId: item.fileId.toHexString(), title: item.title, artist: item.artist, positionSeconds,
  version: item.version });
const playlistDto = (item: Playlist) => ({ id: item._id.toHexString(), name: item.name,
  trackIds: item.trackIds.map((id) => id.toHexString()), version: item.version });
export async function audioOverview(ownerId: string) {
  const [allTracks, allPlaylists, allProgress] = await Promise.all([
    tracks().find({ ownerId, deletedAt: { $exists: false } }).sort({ createdAt: -1 }).limit(100).toArray(),
    playlists().find({ ownerId, deletedAt: { $exists: false } }).sort({ createdAt: -1 }).limit(50).toArray(),
    progress().find({ ownerId }).toArray(),
  ]);
  return { tracks: allTracks.map((item) => trackDto(item,
    allProgress.find((entry) => entry.trackId.equals(item._id))?.positionSeconds ?? 0)),
    playlists: allPlaylists.map(playlistDto) };
}
export async function createTrack(ownerId: string, raw: unknown) {
  const input = trackSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "audio.track.create", async (session) => {
    const file = await fileCollection().findOne({ _id: new ObjectId(input.fileId), ownerId,
      mime: { $in: ["audio/mpeg", "audio/ogg", "audio/wav", "audio/mp4"] },
      uploadStatus: "ready", deletedAt: { $exists: false } }, { session });
    if (!file) throw new Error("AUDIO_FILE_NOT_FOUND");
    const existing = await tracks().findOne({ ownerId, fileId: file._id, deletedAt: { $exists: false } }, { session });
    if (existing) return trackDto(existing);
    const now = new Date();
    const item: Track = { _id: new ObjectId(), ownerId, fileId: file._id, title: input.title,
      artist: input.artist, createdAt: now, updatedAt: now, version: 1, schemaVersion: 1 };
    await tracks().insertOne(item, { session });
    return trackDto(item);
  });
}
export async function createPlaylist(ownerId: string, raw: unknown) {
  const input = playlistSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "audio.playlist.create", async (session) => {
    const ids = [...new Set(input.trackIds)];
    const count = await tracks().countDocuments({ ownerId, _id: { $in: ids.map((value) => new ObjectId(value)) },
      deletedAt: { $exists: false } }, { session });
    if (count !== ids.length) throw new Error("TRACK_NOT_FOUND");
    const now = new Date();
    const item: Playlist = { _id: new ObjectId(), ownerId, name: input.name,
      trackIds: ids.map((value) => new ObjectId(value)), createdAt: now, updatedAt: now,
      version: 1, schemaVersion: 1 };
    await playlists().insertOne(item, { session });
    return playlistDto(item);
  });
}
export async function saveProgress(ownerId: string, raw: unknown) {
  const input = progressSchema.parse(raw);
  return withMutationReceipt(ownerId, input.operationId, "audio.progress", async (session) => {
    const trackId = new ObjectId(input.trackId);
    if (!await tracks().findOne({ _id: trackId, ownerId, deletedAt: { $exists: false } }, { session }))
      throw new Error("TRACK_NOT_FOUND");
    const positionSeconds = input.durationSeconds === null ? input.positionSeconds
      : Math.min(input.positionSeconds, input.durationSeconds);
    await progress().updateOne({ ownerId, trackId }, { $set: { positionSeconds,
      durationSeconds: input.durationSeconds, updatedAt: new Date() },
      $setOnInsert: { ownerId, trackId }, $inc: { version: 1 } }, { upsert: true, session });
    return { positionSeconds };
  });
}
