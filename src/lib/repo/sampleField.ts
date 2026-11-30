import { buildSampleDrops } from "@/fixtures/sampleDrops";
import { distanceMeters } from "@/lib/domain/geo";
import type { NearbyQuery, PublicDrop } from "@/lib/domain/types";

/** Fictional sample Drops, filtered with the same rules as real ones (straight-line distance, time, feeling, kind). */
export function sampleNearby(q: NearbyQuery, now: Date = new Date()): PublicDrop[] {
  return buildSampleDrops(now)
    .map((d) => ({ ...d, distanceM: Math.round(distanceMeters(q, d.place)) }))
    .filter((d) => d.distanceM! <= q.radiusM)
    .filter((d) => !q.since || d.createdAt >= q.since)
    .filter((d) => !q.emotion || d.emotion === q.emotion)
    .filter((d) => !q.kind || d.kind === q.kind)
    .sort((a, b) => a.distanceM! - b.distanceM! || b.createdAt.localeCompare(a.createdAt));
}

export function sampleDrop(id: string, now: Date = new Date()): PublicDrop | null {
  return buildSampleDrops(now).find((d) => d.id === id) ?? null;
}

export const isSampleDropId = (id: string) => id.startsWith("sample-drop-");
