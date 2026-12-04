import { moodOf, type Depth } from "@/lib/mood/rules";
import { dominantMood, moodMix } from "./emotions";
import type { DropContext, Emotion, PublicDrop, Soundmark, TrackInfo } from "./types";
import { dropDepth } from "@/lib/mood/intensity";

export const CONTEXT_LABELS: Record<DropContext, { label: string; hint: string }> = {
  heard_here: { label: "Heard here", hint: "Music you actually heard at this place" },
  for_this_spot: { label: "For this spot", hint: "Music you'd recommend for this place's atmosphere" },
  remember_this_moment: { label: "Remember this moment", hint: "Music tied to a personal memory here" },
};

export const RADIUS_STEPS = [300, 500, 1000, 3000] as const;
export type Period = "today" | "week" | "all";

export function periodSince(p: Period, now: Date = new Date()): string | null {
  if (p === "all") return null;
  return new Date(now.getTime() - (p === "today" ? 1 : 7) * 86_400_000).toISOString();
}

export function formatDistance(m: number | null | undefined): string {
  if (m == null) return "Distance unavailable";
  if (m >= 1000) return `${(m / 1000).toFixed(m >= 10_000 ? 0 : 1)} km`;
  return `${Math.max(10, Math.round(m / 10) * 10)} m`;
}

export interface PlaceGroup {
  key: string;
  name: string;
  lat: number;
  lng: number;
  distanceM: number;
  drops: PublicDrop[];
  /** Most-recorded feeling among the songs here (ties → most recent; null = unspecified). Drives the orb pin. */
  dominant: Emotion | null;
  /** Songs per feeling, largest first (null = unspecified). Drives the MOOD MIX bar. */
  mix: { emotion: Emotion | null; count: number }[];
  mixed: boolean;
  /** identified songs across the visible Drops here */
  songs: number;
  /** songs + song-less moments here — the number on the map badge and the zone size */
  count: number;
  /** orb depth 1–4 for this place (mood kit v2 depth rule: dominant feeling's count and share) */
  depth: Depth;
  sample: boolean;
}

/**
 * Group Drops by public place. Representative feeling: the most recorded among the songs here (ties → the most
 * recent; unspecified only if nothing else). Depth (1 light → 4 deep) follows the mood kit's depth rule, so a
 * place deepens as songs accumulate and stays the same on reload. A place never claims one objective emotion:
 * the sheet shows the full mood mix.
 */
export function groupByPlace(drops: PublicDrop[]): PlaceGroup[] {
  const map = new Map<string, PublicDrop[]>();
  for (const d of drops) {
    const k = d.place.id;
    const arr = map.get(k);
    if (arr) arr.push(d);
    else map.set(k, [d]);
  }
  const groups: PlaceGroup[] = [];
  for (const [key, ds] of map) {
    ds.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    // Each song at the place counts once (a Playlist Drop = its songs; a moment without a song = 1).
    const entries = ds.map((d) => ({ emotion: d.emotion, at: d.createdAt, weight: Math.max(1, d.items.length), depth: dropDepth(d) }));
    const dominant = dominantMood(entries) ?? null;
    const mix = moodMix(entries);
    const mood = moodOf(entries);
    groups.push({
      key,
      name: ds[0].place.name,
      lat: ds[0].place.lat,
      lng: ds[0].place.lng,
      distanceM: Math.min(...ds.map((d) => d.distanceM ?? Infinity)),
      drops: ds,
      dominant,
      mix,
      mixed: mix.length > 1,
      songs: ds.reduce((n, d) => n + d.items.length, 0),
      count: entries.reduce((n, e) => n + e.weight, 0),
      depth: mood?.depth ?? 1,
      sample: ds.every((d) => d.origin === "sample"),
    });
  }
  return groups.sort((a, b) => a.distanceM - b.distanceM || a.key.localeCompare(b.key));
}

/** Drop → TrackInfo for pickups / listening. */
export function itemToTrack(i: TrackInfo): TrackInfo {
  return {
    title: i.title, artist: i.artist, album: i.album ?? null, releaseDate: null, artworkUrl: i.artworkUrl ?? null,
    songLink: i.songLink ?? null, spotifyUrl: i.spotifyUrl ?? null, appleMusicUrl: i.appleMusicUrl ?? null,
    spotifyId: i.spotifyId ?? null, appleMusicId: i.appleMusicId ?? null, isrc: i.isrc ?? null,
  };
}

export function blankTrack(title: string, artist: string): TrackInfo {
  return {
    title: title.trim(), artist: artist.trim(), album: null, releaseDate: null, artworkUrl: null, songLink: null,
    spotifyUrl: null, appleMusicUrl: null, spotifyId: null, appleMusicId: null, isrc: null,
  };
}

/** "Song — Artist" lines → tracks (manual playlist entry). */
export function parseTrackLines(text: string): TrackInfo[] {
  return text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line) => {
      const [title, ...rest] = line.split(/\s+[—–-]\s+/);
      return blankTrack(title.slice(0, 200), rest.join(" — ").slice(0, 200));
    })
    .filter((t) => t.title && t.artist);
}

/** Display title for a memory: own title, then song, then a neutral label (never a fake song). */
export function memoryTitle(m: Pick<Soundmark, "memoryTitle" | "track">): string {
  return m.memoryTitle?.trim() || m.track?.title || "An unidentified moment";
}

/** Has this person already collected every song in the Drop? */
export function alreadyCollected(drop: PublicDrop, mine: Soundmark[]): boolean {
  return mine.some((m) => m.pickup?.dropId === drop.id || m.pickup?.sampleRef === drop.id);
}
