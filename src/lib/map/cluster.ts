import type { Emotion, Soundmark } from "@/lib/domain/types";

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface Cluster {
  key: string;
  members: Soundmark[];
  /** centroid in lat/lng */
  lat: number;
  lng: number;
  /** a single shared emotion, "neutral" (all untagged), or "mixed" */
  tone: Emotion | "neutral" | "mixed";
}

/**
 * Greedy screen-space clustering: each point joins the first cluster whose seed is within `radiusPx`.
 * Deterministic for a given input order (sorted by id) and projection.
 */
export function clusterPoints(
  items: Soundmark[],
  project: (lat: number, lng: number) => ScreenPoint,
  radiusPx = 44,
): Cluster[] {
  const placed = items.filter((m) => m.location).sort((a, b) => a.id.localeCompare(b.id));
  const seeds: { p: ScreenPoint; members: Soundmark[] }[] = [];
  for (const m of placed) {
    const p = project(m.location!.lat, m.location!.lng);
    const hit = seeds.find((s) => Math.hypot(s.p.x - p.x, s.p.y - p.y) <= radiusPx);
    if (hit) hit.members.push(m);
    else seeds.push({ p, members: [m] });
  }
  return seeds.map((s) => {
    const lat = s.members.reduce((a, m) => a + m.location!.lat, 0) / s.members.length;
    const lng = s.members.reduce((a, m) => a + m.location!.lng, 0) / s.members.length;
    return { key: s.members.map((m) => m.id).join("|"), members: s.members, lat, lng, tone: clusterTone(s.members) };
  });
}

export function clusterTone(members: Soundmark[]): Cluster["tone"] {
  const set = new Set(members.map((m) => m.emotion ?? "neutral"));
  if (set.size === 1) return [...set][0] as Emotion | "neutral";
  return "mixed";
}
