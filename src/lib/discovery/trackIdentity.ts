import type { TrackInfo } from "@/lib/domain/types";

/**
 * Canonical recording identity for charts — the TypeScript mirror of public._resolve_track_key (migration 0005).
 *
 *  1. Provider IDs in preference order: Spotify → ISRC → Apple Music.
 *  2. If any of the item's IDs was seen before, the item joins that existing identity (so a Spotify-only starter
 *     seed and an AudD match with the same Spotify ID plus an ISRC share one key). All its IDs are then registered.
 *  3. Only an item with NO provider ID falls back to normalised title|artist (documented fallback; it joins an
 *     identified recording with exactly the same normalised title and artist if one was registered).
 * Different provider IDs are never merged by title. The personal Archive does NOT use this (distinct memories stay).
 */

const norm = (s: string) => s.toLowerCase().normalize("NFKC").replace(/[\s'’"().,!?-]+/g, " ").trim();

export function metaKey(title: string, artist: string): string {
  return `meta:${norm(title ?? "")}|${norm(artist ?? "")}`;
}

export function providerIds(t: Pick<TrackInfo, "spotifyId" | "isrc" | "appleMusicId">): string[] {
  const out: string[] = [];
  if (t.spotifyId?.trim()) out.push(`sp:${t.spotifyId.trim()}`);
  if (t.isrc?.trim()) out.push(`isrc:${t.isrc.trim().toUpperCase()}`);
  if (t.appleMusicId?.trim()) out.push(`am:${t.appleMusicId.trim()}`);
  return out;
}

export class TrackIdentity {
  constructor(public aliases: Record<string, string> = {}) {}

  resolve(t: Pick<TrackInfo, "spotifyId" | "isrc" | "appleMusicId" | "title" | "artist">): string {
    const ids = providerIds(t);
    const meta = metaKey(t.title, t.artist);
    if (ids.length) {
      const known = ids.find((id) => this.aliases[id] !== undefined);
      const key = known ? this.aliases[known] : ids[0];
      for (const id of ids) if (this.aliases[id] === undefined) this.aliases[id] = key;
      if (this.aliases[meta] === undefined) this.aliases[meta] = key;
      return key;
    }
    return this.aliases[meta] ?? meta;
  }
}
