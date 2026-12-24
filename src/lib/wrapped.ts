/**
 * Soundscape Wrapped — a year of memories in numbers. Pure: computed from the listener's own personal Archive
 * (never other people's data); community numbers (Drops, points, rank) are passed in from the ranking.
 */
import type { Soundmark } from "@/lib/domain/types";
import { memoryPlace } from "@/lib/album";
import { songKey } from "@/lib/mood/intensity";
import { moodKey, type MoodKey } from "@/lib/mood/rules";

export const WRAPPED_MIN_MEMORIES = 3;

export interface WrappedCommunity {
  drops: number;
  /** different listeners who kept my Drops this year (points) */
  points: number;
  rank: number | null;
  credits: number;
}

export interface WrappedStats {
  year: number;
  memories: number;
  songs: number;
  artists: number;
  places: number;
  days: number;
  feelings: { key: MoodKey; count: number; share: number }[];
  topFeeling: { key: MoodKey; share: number } | null;
  topSong: { title: string; artist: string; count: number; key: MoodKey } | null;
  topArtist: { name: string; count: number } | null;
  topPlace: { name: string; count: number } | null;
  months: { month: number; count: number; key: MoodKey | null }[];
  busiestMonth: { month: number; count: number } | null;
  /** songs I picked up from other people's Drops */
  pickedUp: number;
  first: { title: string; artist: string; at: string; place: string | null } | null;
  timeOfDay: "morning" | "afternoon" | "golden" | "midnight";
  persona: { title: string; line: string };
}

export const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTH_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const NOUN: Record<MoodKey, string> = {
  calm: "Drifter", happy: "Sunseeker", sad: "Poet", nostalgic: "Archivist", romantic: "Romantic", excited: "Spark", anger: "Rebel", unspecified: "Wanderer",
};
const TIME_WORD = { morning: "Early-Light", afternoon: "Daydream", golden: "Golden-Hour", midnight: "Midnight" } as const;
const TIME_LINE = {
  morning: "Your songs found you before the day got loud.",
  afternoon: "You kept the soundtrack of ordinary afternoons.",
  golden: "Your favourite moments happened as the light went soft.",
  midnight: "The best of your year was saved after dark.",
} as const;

function bucket(hour: number): WrappedStats["timeOfDay"] {
  if (hour >= 5 && hour < 11) return "morning";
  if (hour >= 11 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "golden";
  return "midnight";
}

function topOf<T>(items: T[], keyOf: (t: T) => string | null): { key: string; count: number; latest: T } | null {
  const m = new Map<string, { count: number; latest: T }>();
  for (const it of items) {
    const k = keyOf(it);
    if (!k) continue;
    const cur = m.get(k);
    m.set(k, { count: (cur?.count ?? 0) + 1, latest: cur?.latest ?? it });
  }
  let best: { key: string; count: number; latest: T } | null = null;
  for (const [key, v] of m) if (!best || v.count > best.count) best = { key, ...v };
  return best;
}

/** Personal memories captured in `year` (local time), newest first. */
export function memoriesOfYear(ms: Soundmark[], year: number): Soundmark[] {
  return ms
    .filter((m) => m.collection === "personal" && new Date(m.capturedAt).getFullYear() === year)
    .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
}

export function computeWrapped(all: Soundmark[], year: number): WrappedStats {
  const ms = memoriesOfYear(all, year); // newest first, so ties go to the most recent
  const withSong = ms.filter((m) => m.track);
  const feelingCounts = new Map<MoodKey, number>();
  for (const m of ms) if (m.emotion) feelingCounts.set(moodKey(m.emotion), (feelingCounts.get(moodKey(m.emotion)) ?? 0) + 1);
  const tagged = [...feelingCounts.values()].reduce((a, b) => a + b, 0);
  const feelings = [...feelingCounts.entries()]
    .map(([key, count]) => ({ key, count, share: tagged ? count / tagged : 0 }))
    .sort((a, b) => b.count - a.count);

  const song = topOf(withSong, (m) => songKey(m.track!));
  const artist = topOf(withSong, (m) => m.track!.artist.trim().toLowerCase());
  const place = topOf(ms, (m) => memoryPlace(m));

  const months = Array.from({ length: 12 }, (_, month) => {
    const inMonth = ms.filter((m) => new Date(m.capturedAt).getMonth() === month);
    const k = topOf(inMonth.filter((m) => m.emotion), (m) => moodKey(m.emotion));
    return { month, count: inMonth.length, key: (k?.key as MoodKey) ?? null };
  });
  const busiest = months.reduce<{ month: number; count: number } | null>((b, m) => (m.count > 0 && (!b || m.count > b.count) ? { month: m.month, count: m.count } : b), null);

  const hours = topOf(ms, (m) => bucket(new Date(m.capturedAt).getHours()));
  const timeOfDay = (hours?.key as WrappedStats["timeOfDay"]) ?? "afternoon";
  const topKey = feelings[0]?.key ?? "unspecified";
  const firstM = ms[ms.length - 1];

  return {
    year,
    memories: ms.length,
    songs: new Set(withSong.map((m) => songKey(m.track!))).size,
    artists: new Set(withSong.map((m) => m.track!.artist.trim().toLowerCase())).size,
    places: new Set(ms.map((m) => memoryPlace(m)).filter(Boolean)).size,
    days: new Set(ms.map((m) => new Date(m.capturedAt).toDateString())).size,
    feelings,
    topFeeling: feelings[0] ? { key: feelings[0].key, share: feelings[0].share } : null,
    topSong: song ? { title: song.latest.track!.title, artist: song.latest.track!.artist, count: song.count, key: moodKey(song.latest.emotion) } : null,
    topArtist: artist ? { name: artist.latest.track!.artist, count: artist.count } : null,
    topPlace: place ? { name: place.key, count: place.count } : null,
    months,
    busiestMonth: busiest,
    pickedUp: ms.filter((m) => m.pickup).length,
    first: firstM ? { title: firstM.track?.title ?? firstM.memoryTitle ?? "A moment", artist: firstM.track?.artist ?? "", at: firstM.capturedAt, place: memoryPlace(firstM) } : null,
    timeOfDay,
    persona: { title: `The ${TIME_WORD[timeOfDay]} ${NOUN[topKey]}`, line: TIME_LINE[timeOfDay] },
  };
}
