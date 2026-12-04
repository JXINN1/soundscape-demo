import { KAIST_HUBS } from "@/lib/fields/kaistSeed.generated";
import type { DropItem, Emotion, PublicDrop, Soundmark } from "@/lib/domain/types";

/** One listenable / collectable row: a single item of a public Drop (or a song-less moment). */
export interface TrackEntry {
  /** `${dropId}:${position}` */
  key: string;
  drop: PublicDrop;
  /** null = a song-less moment */
  item: DropItem | null;
  position: number;
  emotion: Emotion | null;
  placeRouteId: string;
}

export const HUBS_BY_KEY = new Map(KAIST_HUBS.map((h) => [h.key, h]));

/** Stable, readable route id: catalog hubs use their key (same in demo and live), user places their id. */
export function placeRouteId(place: PublicDrop["place"]): string {
  return place.catalogKey ?? place.id;
}

export function entryKey(dropId: string, position: number) {
  return `${dropId}:${position}`;
}

export function entriesOf(drops: PublicDrop[]): TrackEntry[] {
  const out: TrackEntry[] = [];
  for (const d of drops) {
    const route = placeRouteId(d.place);
    if (d.items.length === 0) out.push({ key: entryKey(d.id, -1), drop: d, item: null, position: -1, emotion: d.emotion, placeRouteId: route });
    for (const i of d.items) out.push({ key: entryKey(d.id, i.position), drop: d, item: i, position: i.position, emotion: d.emotion, placeRouteId: route });
  }
  return out;
}

/** Place inventory order: Soundscape Picks in editorial order first, then listeners' Drops (newest first). */
export function sortPlaceEntries(es: TrackEntry[]): TrackEntry[] {
  return [...es].sort((a, b) => {
    const ca = a.drop.contentSource === "curated" ? 0 : 1;
    const cb = b.drop.contentSource === "curated" ? 0 : 1;
    if (ca !== cb) return ca - cb;
    if (ca === 0) return (a.drop.editorialOrder ?? 99) - (b.drop.editorialOrder ?? 99) || a.drop.id.localeCompare(b.drop.id);
    return b.drop.createdAt.localeCompare(a.drop.createdAt) || a.drop.id.localeCompare(b.drop.id) || a.position - b.position;
  });
}

/**
 * Which items of a Drop are already in the person's Archive. Per item (not `.some` per Drop): uses the stored source
 * position; legacy pickups without a position are matched to the Drop's item with the same title/artist.
 */
export function savedPositions(drop: PublicDrop, mine: Soundmark[]): Set<number> {
  const out = new Set<number>();
  for (const m of mine) {
    if (m.collection !== "personal" || m.pickup?.dropId !== drop.id) continue;
    const p = m.pickup.position;
    if (p != null) {
      out.add(p);
      continue;
    }
    if (!m.track) {
      if (drop.items.length === 0) out.add(-1);
      continue;
    }
    const hit = drop.items.find((i) => i.title === m.track!.title && i.artist === m.track!.artist);
    if (hit) out.add(hit.position);
  }
  return out;
}

export function savedIdFor(drop: PublicDrop, position: number, mine: Soundmark[]): string | null {
  for (const m of mine) {
    if (m.collection !== "personal" || m.pickup?.dropId !== drop.id) continue;
    if (m.pickup.position === position) return m.id;
    if (m.pickup.position == null) {
      const item = drop.items.find((i) => i.position === position);
      if ((item && m.track && item.title === m.track.title && item.artist === m.track.artist) || (!item && !m.track && position === -1)) return m.id;
    }
  }
  return null;
}

export function provenanceLabel(d: PublicDrop): string {
  return d.contentSource === "curated" ? "Soundscape Picks" : d.alias || "Anonymous listener";
}
