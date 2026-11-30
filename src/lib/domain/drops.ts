import { EMOTIONS, type DropContext, type Emotion, type PublicDrop, type Soundmark, type TrackInfo } from "./types";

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
  /** The most frequent feeling among the visible Drops here (ties → most recent). null if none recorded. */
  dominant: Emotion | null;
  /** Share of each feeling (including untagged as "none") among the visible Drops; drives the multicolor ring. */
  mix: { emotion: Emotion | null; count: number }[];
  mixed: boolean;
  sample: boolean;
}

/**
 * Group Drops by public place. Representative color rule: the most frequently recorded feeling among the
 * visible Drops at that place (ties broken by the most recent Drop). When more than one feeling is present the
 * marker shows a proportional multicolor ring and is labelled "mixed feelings" — a place never claims one
 * objectively measured emotion.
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
    const counts = new Map<Emotion | null, number>();
    for (const d of ds) counts.set(d.emotion, (counts.get(d.emotion) ?? 0) + 1);
    let dominant: Emotion | null = null;
    let best = 0;
    for (const d of ds) {
      if (!d.emotion) continue;
      const c = counts.get(d.emotion)!;
      if (c > best) {
        best = c;
        dominant = d.emotion;
      }
    }
    const mix = [...EMOTIONS, null]
      .filter((e) => counts.has(e as Emotion | null))
      .map((e) => ({ emotion: e as Emotion | null, count: counts.get(e as Emotion | null)! }));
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
