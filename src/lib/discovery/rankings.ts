import type { ContentSource, Emotion } from "@/lib/domain/types";
import { EMOTIONS } from "@/lib/domain/types";

/**
 * Field charts — explicit definitions. This is the TypeScript mirror of public.field_charts (migration 0005); the demo
 * repository computes them from this browser's data, the live database from everyone's. tests/unit/rankings.test.ts
 * runs one fixture through both and expects identical results.
 *
 *  Trending here     distinct OTHER-user pickups per canonical track, last 7 days (a user saving the same track from two
 *                    Drops counts once). Self-pickups excluded. Ties → latest qualifying activity, then track key.
 *  Most picked up    the same metric, all time.
 *  Most dropped      distinct (community creator, source place) per track in the window; starter seeds excluded, so are
 *                    repeat reposts of the same track at the same place by the same person.
 *  Top shared feeling one feeling per eligible community Drop (a playlist counts once); untagged shown separately and
 *                    excluded from percentages. With no community Drops: "Curated mood mix" of the starter picks.
 *  Most played       observed in-app play starts (official embed playback_started) — field: one per actor/track/day,
 *                    place: one per actor/track/place/day. Not completed listens, not Spotify-wide plays.
 *  Most opened       external Spotify link opens, same deduplication, kept separate from plays.
 *  Contributors      last 30 days: distinct (other collector, Drop) pickup pairs on the author's Drops created in the
 *                    window ÷ Drops they published in the window (withdrawn Drops stay in the denominator). Ranked only
 *                    with ≥ 3 Drops and ≥ 3 distinct other collectors; curated content never competes.
 */

export type ChartWindow = "7d" | "30d" | "all";
export const CHART_WINDOWS: { id: ChartWindow; label: string }[] = [
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "all", label: "All time" },
];

export interface ChartItem {
  dropId: string;
  position: number;
  title: string;
  artist: string;
  artworkUrl: string | null;
  spotifyId: string | null;
  spotifyUrl: string | null;
  emotion: Emotion | null;
  contentSource: ContentSource;
  placeId: string;
  placeKey: string | null;
  placeName: string;
}

export interface ChartRow {
  trackKey: string;
  value: number;
  latestAt: string;
  item: ChartItem;
}

export interface FeelingStat {
  basis: "community" | "curated";
  drops: number;
  untagged: number;
  mix: { emotion: Emotion; count: number }[];
}

export interface ContributorRow {
  contributorId: string;
  displayName: string | null;
  drops: number;
  pickups: number;
  collectors: number;
  ratio: number;
}

export interface FieldCharts {
  field: string;
  place: string | null;
  window: ChartWindow;
  generatedAt: string;
  trending: ChartRow[];
  mostPickedUp: ChartRow[];
  mostDropped: ChartRow[];
  mostPlayed: ChartRow[];
  mostOpened: ChartRow[];
  topFeeling: FeelingStat;
  contributors: { ranked: ContributorRow[]; newcomers: number };
}

export interface ChartsQuery {
  fieldKey: string;
  /** place route id (catalog key or place id) or null for the whole field */
  place: string | null;
  window: ChartWindow;
}

/* ---------------- input model ---------------- */

export interface RankDrop {
  id: string;
  ownerId: string | null;
  contentSource: ContentSource;
  status: "published" | "withdrawn";
  /** published, not hidden by reports, place in an active field */
  visible: boolean;
  placeId: string;
  placeKey: string | null;
  placeName: string;
  fieldKey: string | null;
  createdAt: string;
  emotion: Emotion | null;
  alias: string | null;
  editorialOrder: number | null;
  items: { position: number; title: string; artist: string; artworkUrl: string | null; spotifyId: string | null; spotifyUrl: string | null; trackKey: string | null }[];
}

export interface RankFact {
  userId: string;
  dropId: string;
  position: number;
  trackKey: string | null;
  placeId: string;
  fieldKey: string | null;
  dropOwner: string | null;
  firstAt: string;
}

export interface RankEvent {
  actor: string;
  kind: "play_start" | "external_open";
  trackKey: string;
  placeId: string;
  fieldKey: string;
  /** Asia/Seoul calendar day YYYY-MM-DD */
  day: string;
  at: string;
}

export interface RankInput {
  drops: RankDrop[];
  facts: RankFact[];
  events: RankEvent[];
  /** opaque public id per community owner (never the owner id itself) */
  contributorIdOf: (ownerId: string) => string;
}

const DAY = 86_400_000;

function since(window: ChartWindow, now: number): number {
  return window === "7d" ? now - 7 * DAY : window === "30d" ? now - 30 * DAY : -Infinity;
}

const t = (iso: string) => new Date(iso).getTime();
const isEmotion = (e: unknown): e is Emotion => (EMOTIONS as readonly string[]).includes(e as string);

function representative(input: RankInput, fieldKey: string, placeId: string | null, trackKey: string): ChartItem | null {
  let best: { d: RankDrop; i: RankDrop["items"][number] } | null = null;
  const better = (a: { d: RankDrop; i: RankDrop["items"][number] }, b: { d: RankDrop; i: RankDrop["items"][number] }) => {
    const ca = a.d.contentSource === "curated" ? 0 : 1;
    const cb = b.d.contentSource === "curated" ? 0 : 1;
    if (ca !== cb) return ca < cb;
    const oa = a.d.editorialOrder ?? Infinity;
    const ob = b.d.editorialOrder ?? Infinity;
    if (oa !== ob) return oa < ob;
    if (a.d.createdAt !== b.d.createdAt) return t(a.d.createdAt) > t(b.d.createdAt);
    if (a.d.id !== b.d.id) return a.d.id < b.d.id;
    return a.i.position < b.i.position;
  };
  for (const d of input.drops) {
    if (!d.visible || d.fieldKey !== fieldKey || (placeId && d.placeId !== placeId)) continue;
    for (const i of d.items) {
      if (i.trackKey !== trackKey) continue;
      const c = { d, i };
      if (!best || better(c, best)) best = c;
    }
  }
  if (!best) return null;
  const { d, i } = best;
  return {
    dropId: d.id, position: i.position, title: i.title, artist: i.artist, artworkUrl: i.artworkUrl, spotifyId: i.spotifyId,
    spotifyUrl: i.spotifyUrl, emotion: d.emotion, contentSource: d.contentSource, placeId: d.placeId, placeKey: d.placeKey, placeName: d.placeName,
  };
}

function rows(input: RankInput, fieldKey: string, placeId: string | null, m: Map<string, { v: number; latest: number; latestAt: string }>): ChartRow[] {
  const out: ChartRow[] = [];
  for (const [trackKey, x] of m) {
    if (x.v <= 0) continue;
    const item = representative(input, fieldKey, placeId, trackKey);
    if (item) out.push({ trackKey, value: x.v, latestAt: x.latestAt, item });
  }
  return out.sort((a, b) => b.value - a.value || t(b.latestAt) - t(a.latestAt) || (a.trackKey < b.trackKey ? -1 : a.trackKey > b.trackKey ? 1 : 0));
}

function bump(m: Map<string, { set: Set<string>; latest: number; latestAt: string }>, key: string, member: string, at: string) {
  const cur = m.get(key) ?? { set: new Set<string>(), latest: -Infinity, latestAt: at };
  cur.set.add(member);
  if (t(at) > cur.latest) {
    cur.latest = t(at);
    cur.latestAt = at;
  }
  m.set(key, cur);
}

const counted = (m: Map<string, { set: Set<string>; latest: number; latestAt: string }>) =>
  new Map([...m].map(([k, x]) => [k, { v: x.set.size, latest: x.latest, latestAt: x.latestAt }]));

export function computeCharts(input: RankInput, q: { fieldKey: string; placeId: string | null; place: string | null; window: ChartWindow; now: Date }): FieldCharts {
  const now = q.now.getTime();
  const from = since(q.window, now);
  const inPlace = (pid: string) => !q.placeId || pid === q.placeId;
  const byId = new Map(input.drops.map((d) => [d.id, d]));

  const trending = new Map<string, { set: Set<string>; latest: number; latestAt: string }>();
  const picked = new Map<string, { set: Set<string>; latest: number; latestAt: string }>();
  for (const f of input.facts) {
    if (f.fieldKey !== q.fieldKey || !f.trackKey || !inPlace(f.placeId) || f.userId === f.dropOwner) continue;
    const at = t(f.firstAt);
    if (at > now) continue;
    bump(picked, f.trackKey, f.userId, f.firstAt);
    if (at > now - 7 * DAY) bump(trending, f.trackKey, f.userId, f.firstAt);
  }

  const dropped = new Map<string, { set: Set<string>; latest: number; latestAt: string }>();
  for (const d of input.drops) {
    if (d.contentSource !== "community" || !d.visible || d.fieldKey !== q.fieldKey || !inPlace(d.placeId)) continue;
    const at = t(d.createdAt);
    if (at < from || at > now) continue;
    for (const i of d.items) if (i.trackKey) bump(dropped, i.trackKey, `${d.ownerId}|${d.placeId}`, d.createdAt);
  }

  const listen = (kind: RankEvent["kind"]) => {
    const m = new Map<string, { set: Set<string>; latest: number; latestAt: string }>();
    for (const e of input.events) {
      if (e.kind !== kind || e.fieldKey !== q.fieldKey || !inPlace(e.placeId)) continue;
      const at = t(e.at);
      if (at < from || at > now) continue;
      bump(m, e.trackKey, q.placeId ? `${e.actor}|${e.placeId}|${e.day}` : `${e.actor}|${e.day}`, e.at);
    }
    return m;
  };

  // feeling
  const community = input.drops.filter((d) => d.contentSource === "community" && d.visible && d.fieldKey === q.fieldKey && inPlace(d.placeId) && t(d.createdAt) >= from && t(d.createdAt) <= now);
  const basis: FeelingStat["basis"] = community.length > 0 ? "community" : "curated";
  const pool = basis === "community" ? community : input.drops.filter((d) => d.contentSource === "curated" && d.visible && d.fieldKey === q.fieldKey && inPlace(d.placeId));
  const counts = new Map<Emotion, number>();
  let untagged = 0;
  for (const d of pool) {
    if (isEmotion(d.emotion)) counts.set(d.emotion, (counts.get(d.emotion) ?? 0) + 1);
    else untagged++;
  }
  const topFeeling: FeelingStat = {
    basis, drops: pool.length, untagged,
    mix: [...counts].map(([emotion, count]) => ({ emotion, count })).sort((a, b) => b.count - a.count || (a.emotion < b.emotion ? -1 : 1)),
  };

  // contributors (field-wide, 30 days)
  const c30 = now - 30 * DAY;
  const authored = input.drops.filter((d) => d.contentSource === "community" && d.ownerId && d.fieldKey === q.fieldKey && t(d.createdAt) > c30 && t(d.createdAt) <= now);
  const per = new Map<string, { drops: Set<string>; pairs: Set<string>; collectors: Set<string> }>();
  for (const d of authored) {
    const x = per.get(d.ownerId!) ?? { drops: new Set(), pairs: new Set(), collectors: new Set() };
    x.drops.add(d.id);
    per.set(d.ownerId!, x);
  }
  for (const f of input.facts) {
    const d = byId.get(f.dropId);
    if (!d || !d.ownerId || !per.has(d.ownerId) || !per.get(d.ownerId)!.drops.has(d.id)) continue;
    if (f.userId === d.ownerId) continue;
    const at = t(f.firstAt);
    if (!(at > c30 && at <= now)) continue;
    const x = per.get(d.ownerId)!;
    x.pairs.add(`${f.userId}|${f.dropId}`);
    x.collectors.add(f.userId);
  }
  const ranked: ContributorRow[] = [];
  let newcomers = 0;
  for (const [owner, x] of per) {
    if (x.drops.size >= 3 && x.collectors.size >= 3) {
      const visibleAlias = input.drops
        .filter((d) => d.ownerId === owner && d.alias && d.visible)
        .sort((a, b) => t(b.createdAt) - t(a.createdAt))[0]?.alias ?? null;
      ranked.push({
        contributorId: input.contributorIdOf(owner), displayName: visibleAlias, drops: x.drops.size, pickups: x.pairs.size,
        collectors: x.collectors.size, ratio: Math.round((x.pairs.size / x.drops.size) * 100) / 100,
      });
    } else newcomers++;
  }
  ranked.sort((a, b) => b.ratio - a.ratio || b.pickups - a.pickups || (a.contributorId < b.contributorId ? -1 : 1));

  return {
    field: q.fieldKey,
    place: q.place,
    window: q.window,
    generatedAt: q.now.toISOString(),
    trending: rows(input, q.fieldKey, q.placeId, counted(trending)),
    mostPickedUp: rows(input, q.fieldKey, q.placeId, counted(picked)),
    mostDropped: rows(input, q.fieldKey, q.placeId, counted(dropped)),
    mostPlayed: rows(input, q.fieldKey, q.placeId, counted(listen("play_start"))),
    mostOpened: rows(input, q.fieldKey, q.placeId, counted(listen("external_open"))),
    topFeeling,
    contributors: { ranked, newcomers },
  };
}

/** Calendar day in Asia/Seoul (UTC+9, no DST) for play/open deduplication. */
export function seoulDay(at: Date): string {
  return new Date(at.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}
