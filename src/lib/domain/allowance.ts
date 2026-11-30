import { monthKey } from "./time";
import type { Collection, CreatePlaylistRequest, CreatePlaylistResult, MemoryPlaylist, Soundmark, UsageState } from "./types";

/**
 * Playlist creation rules for the demo repository (the live repository enforces the same rules in
 * create_memory_playlist). There is NO monthly limit any more; creations are still counted per month as a
 * research statistic. Historical playlists (including retired "premium_demo" ones) are kept as they are.
 */
export interface PlaylistStore {
  playlists: MemoryPlaylist[];
  /** key: `${collection}:${YYYY-MM}` → successful new creations (research counter only) */
  usage: Record<string, number>;
}

export function usageFor(store: PlaylistStore, collection: Collection, now: Date): UsageState {
  const mk = monthKey(now);
  return { collection, monthKey: mk, count: store.usage[`${collection}:${mk}`] ?? 0 };
}

/**
 * - Same requestId → existing playlist returned, nothing created twice (idempotent retry).
 * - Empty selection → nothing persisted.
 * - References must be the caller's memories in the same collection.
 */
export function applyCreate(
  store: PlaylistStore,
  req: CreatePlaylistRequest,
  ownSoundmarks: Soundmark[],
  now: Date,
  newId: () => string,
): { store: PlaylistStore; result: CreatePlaylistResult } {
  const existing = store.playlists.find((p) => p.requestId === req.requestId);
  if (existing) {
    return { store, result: { status: "existing", playlist: existing, usage: usageFor(store, existing.collection, now) } };
  }
  const ids = [...new Set(req.soundmarkIds)];
  if (ids.length === 0) return { store, result: { status: "empty" } };
  const valid = new Set(ownSoundmarks.filter((m) => m.collection === req.collection).map((m) => m.id));
  if (!ids.every((id) => valid.has(id))) throw new Error("A selected memory is not in this collection.");

  const playlist: MemoryPlaylist = {
    id: newId(),
    collection: req.collection,
    title: req.title.trim().slice(0, 80) || "Memory Playlist",
    preset: req.preset,
    criteria: req.criteria,
    soundmarkIds: ids,
    requestId: req.requestId,
    tier: "free",
    createdAt: now.toISOString(),
  };
  const key = `${req.collection}:${monthKey(now)}`;
  const next: PlaylistStore = {
    playlists: [playlist, ...store.playlists],
    usage: { ...store.usage, [key]: (store.usage[key] ?? 0) + 1 },
  };
  return { store: next, result: { status: "created", playlist, usage: usageFor(next, req.collection, now) } };
}
