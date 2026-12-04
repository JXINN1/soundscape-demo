import { moodOf, type Depth } from "@/lib/mood/rules";
import { dominantMood, emotionLabel } from "./emotions";
import { normalizeLabel } from "./matching";
import { monthKey, monthLabel, STUDY_TIMEZONE, zonedParts } from "./time";
import { EMOTIONS, type Emotion, type PublicDrop, type Soundmark, type TrackInfo } from "./types";
import { memoryDepth } from "@/lib/mood/intensity";

/**
 * Rule-based personal collections. Every rule reads only stored memory data and the current date.
 * These are organized views of the person's own archive — not AI recommendations.
 */

export type AutoCollectionId =
  | "week"
  | "journey"
  | "places"
  | "late_night"
  | "found"
  | "semester"
  | `emotion:${Emotion}`
  | `place:${string}`;

export interface AutoCollection {
  id: AutoCollectionId;
  title: string;
  rule: string;
  memories: Soundmark[];
  /** cover orb: the most-recorded feeling of these memories (or the collection's theme when empty) */
  coverEmotion: Emotion | null;
  /** cover depth from the mood kit depth rule (count and share of that feeling) */
  coverDepth: Depth;
}

/** Track identity for de-duplication: provider ids first, then normalized metadata. */
export function trackKey(t: TrackInfo): string {
  if (t.isrc) return `isrc:${t.isrc.toUpperCase()}`;
  if (t.spotifyId) return `sp:${t.spotifyId}`;
  if (t.appleMusicId) return `am:${t.appleMusicId}`;
  const norm = (s: string) => s.toLowerCase().normalize("NFKC").replace(/[\s'’"().,!?-]+/g, " ").trim();
  return `meta:${norm(t.title)}|${norm(t.artist)}`;
}

export interface TrackEntry {
  key: string;
  track: TrackInfo;
  /** every memory connected to this song, oldest first — different memories of one song are preserved */
  memories: Soundmark[];
}

/** Listening view: identical tracks merged, every source memory kept. Order = first time each song appears. */
export function dedupeTracks(memories: Soundmark[]): TrackEntry[] {
  const out = new Map<string, TrackEntry>();
  for (const m of [...memories].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt) || a.id.localeCompare(b.id))) {
    if (!m.track) continue;
    const k = trackKey(m.track);
    const e = out.get(k);
    if (e) e.memories.push(m);
    else out.set(k, { key: k, track: m.track, memories: [m] });
  }
  return [...out.values()];
}

/** Late night = 22:00–04:59 in the memory's own captured timezone. */
export function isLateNight(m: Soundmark): boolean {
  const h = zonedParts(m.capturedAt, m.timezone || STUDY_TIMEZONE).hour;
  return h >= 22 || h < 5;
}

/**
 * Academic period containing `now` (Korean calendar, approximate and configurable):
 * Spring Mar 1 – Jun 30 · Fall Sep 1 – Dec 31 · otherwise the most recent semester.
 */
export function currentSemester(now: Date = new Date()): { label: string; from: string; to: string } {
  const p = zonedParts(now, STUDY_TIMEZONE);
  const y = p.year;
  if (p.month >= 9) return { label: `Fall ${y}`, from: `${y}-09-01`, to: `${y}-12-31` };
  if (p.month >= 3 && p.month <= 6) return { label: `Spring ${y}`, from: `${y}-03-01`, to: `${y}-06-30` };
  if (p.month >= 7) return { label: `Spring ${y}`, from: `${y}-03-01`, to: `${y}-06-30` };
  return { label: `Fall ${y - 1}`, from: `${y - 1}-09-01`, to: `${y - 1}-12-31` };
}

function dayKeyIn(iso: string): string {
  const p = zonedParts(iso, STUDY_TIMEZONE);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

/** Most-recorded feeling across memories — same rule as places (ties → most recent; unspecified never wins). */
export function dominantEmotion(ms: Soundmark[]): Emotion | null {
  return dominantMood(ms.map((m) => ({ emotion: m.emotion, at: m.capturedAt }))) ?? null;
}

export function topPlaces(ms: Soundmark[], limit = 3): { label: string; count: number }[] {
  const map = new Map<string, { label: string; count: number }>();
  for (const m of ms) {
    const label = m.placeLabel?.trim();
    if (!label) continue;
    const k = normalizeLabel(label);
    const e = map.get(k);
    if (e) e.count++;
    else map.set(k, { label, count: 1 });
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)).slice(0, limit);
}

const chrono = (ms: Soundmark[]) => [...ms].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt) || a.id.localeCompare(b.id));

export function autoCollections(all: Soundmark[], now: Date = new Date()): AutoCollection[] {
  const weekAgo = now.getTime() - 7 * 86_400_000;
  const sem = currentSemester(now);
  const list: Omit<AutoCollection, "coverDepth">[] = [
    {
      id: "week",
      title: "My Week in Music",
      rule: "Captured or picked up in the last 7 days",
      memories: chrono(all.filter((m) => new Date(m.capturedAt).getTime() >= weekAgo && new Date(m.capturedAt).getTime() <= now.getTime())),
      coverEmotion: null,
    },
    {
      id: "journey",
      title: "My Music Journey",
      rule: "Every identified song, in the order you found it",
      memories: chrono(all.filter((m) => m.track)),
      coverEmotion: null,
    },
    {
      id: "late_night",
      title: "Late-Night Memories",
      rule: "Captured between 22:00 and 04:59",
      memories: chrono(all.filter((m) => m.captureSource !== "pickup" && isLateNight(m))),
      coverEmotion: "nostalgic",
    },
    {
      id: "found",
      title: "Found Along the Way",
      rule: "Music you picked up from other people's Drops",
      memories: chrono(all.filter((m) => m.pickup)),
      coverEmotion: "romantic",
    },
    {
      id: "semester",
      title: `My Semester · ${sem.label}`,
      rule: `Captured ${sem.from} – ${sem.to} (Seoul time)`,
      memories: chrono(all.filter((m) => {
        const d = dayKeyIn(m.capturedAt);
        return d >= sem.from && d <= sem.to;
      })),
      coverEmotion: null,
    },
  ];
  const dom = dominantEmotion(all);
  if (dom) {
    list.push({
      id: `emotion:${dom}`,
      title: `My ${emotionLabel(dom)} Collection`,
      rule: `Your most-recorded feeling: ${emotionLabel(dom)}`,
      memories: chrono(all.filter((m) => m.emotion === dom)),
      coverEmotion: dom,
    });
  }
  for (const p of topPlaces(all, 2)) {
    list.push({
      id: `place:${p.label}`,
      title: `Sounds of ${p.label.split(",")[0]}`,
      rule: `Memories saved at "${p.label}"`,
      memories: chrono(all.filter((m) => normalizeLabel(m.placeLabel) === normalizeLabel(p.label))),
      coverEmotion: dominantEmotion(all.filter((m) => normalizeLabel(m.placeLabel) === normalizeLabel(p.label))),
    });
  }
  return list.map((c) => ({ ...c, ...coverMood(c.memories, c.coverEmotion) }));
}

/** Props for <SongArt> covering a set of memories (playlists, collections). */
export function coverProps(ms: Soundmark[]): { emotion: Emotion | null; depth: Depth } {
  const c = coverMood(ms);
  return { emotion: c.coverEmotion, depth: c.coverDepth };
}

/** Cover orb for any set of memories: dominant feeling + depth (mood kit v2); `fallback` when empty. */
export function coverMood(ms: Soundmark[], fallback: Emotion | null = null): { coverEmotion: Emotion | null; coverDepth: Depth } {
  const m = moodOf(ms.map((x) => ({ emotion: x.emotion, at: x.capturedAt, depth: memoryDepth(x) })));
  if (!m) return { coverEmotion: fallback, coverDepth: 1 };
  return { coverEmotion: m.key === "unspecified" ? null : m.key, coverDepth: m.depth };
}

export function findAutoCollection(all: Soundmark[], id: string, now: Date = new Date()): AutoCollection | null {
  return autoCollections(all, now).find((c) => c.id === id) ?? null;
}

/* ---------------- Rule-based public recommendations ---------------- */

export interface Recommendation {
  drop: PublicDrop;
  score: number;
  reasons: string[];
}

/**
 * Simple, explainable rules (no AI): favourite recorded feelings, nearness to places you saved, recent
 * activity, and songs you don't have yet. Drops you already collected or made are excluded.
 */
export function recommendDrops(drops: PublicDrop[], mine: Soundmark[], now: Date = new Date(), limit = 3): Recommendation[] {
  const myKeys = new Set(mine.filter((m) => m.track).map((m) => trackKey(m.track!)));
  const collected = new Set(mine.map((m) => m.pickup?.dropId ?? m.pickup?.sampleRef).filter(Boolean) as string[]);
  const emoCounts = new Map<Emotion, number>();
  for (const m of mine) if (m.emotion) emoCounts.set(m.emotion, (emoCounts.get(m.emotion) ?? 0) + 1);
  const topEmos = [...emoCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([e]) => e);
  const myPoints = mine.filter((m) => m.location).map((m) => m.location!);

  const out: Recommendation[] = [];
  for (const d of drops) {
    if (d.isOwn || collected.has(d.id) || d.status !== "published") continue;
    const newSongs = d.items.filter((i) => !myKeys.has(trackKey(i)));
    if (d.items.length > 0 && newSongs.length === 0) continue;
    let score = 0;
    const reasons: string[] = [];
    if (d.emotion && topEmos.includes(d.emotion)) {
      score += 2;
      reasons.push(`${emotionLabel(d.emotion)}, a feeling you often record`);
    }
    if (myPoints.some((p) => haversine(p, d.place) <= 1000)) {
      score += 2;
      reasons.push("Near a place you saved");
    }
    if (now.getTime() - new Date(d.createdAt).getTime() <= 7 * 86_400_000) {
      score += 1;
      reasons.push("Left in the last 7 days");
    }
    if (newSongs.length > 0) {
      score += 1;
      reasons.push(newSongs.length === 1 ? "A song you don't have yet" : `${newSongs.length} songs you don't have yet`);
    }
    out.push({ drop: d, score, reasons });
  }
  return out.sort((a, b) => b.score - a.score || b.drop.createdAt.localeCompare(a.drop.createdAt)).slice(0, limit);
}

function haversine(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371008.8;
  const toRad = (x: number) => (x * Math.PI) / 180;
  const s = Math.sin(toRad(b.lat - a.lat) / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(toRad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

export function monthRangeLabel(ms: Soundmark[]): string | null {
  if (!ms.length) return null;
  const sorted = chrono(ms);
  const first = monthLabel(monthKey(sorted[0].capturedAt));
  const last = monthLabel(monthKey(sorted[sorted.length - 1].capturedAt));
  return first === last ? first : `${first} – ${last}`;
}
