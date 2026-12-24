/**
 * Place Insights — what a partner report would show, computed from the field's PUBLIC Drops only
 * (the same data anyone sees on the map). Community numbers for a place appear only once at least
 * INSIGHT_MIN_CONTRIBUTORS different listeners have dropped there, so nobody can be singled out.
 * Never uses private memories, pickups by person, aliases or exact times.
 */
import type { Emotion, PublicDrop } from "@/lib/domain/types";
import { INSIGHT_MIN_CONTRIBUTORS } from "./catalog";

export interface PlaceInsight {
  placeId: string;
  name: string;
  picks: number;
  /** null below the privacy floor */
  community: { drops: number; contributors: number; songs: number; topFeeling: Emotion | null; topFeelingShare: number; busiest: "morning" | "afternoon" | "evening" | "night" | null } | null;
  contributors: number;
}

export interface FieldTotals {
  places: number;
  songs: number;
  picks: number;
  communityDrops: number;
  contributors: number;
}

const kstHour = (iso: string) => (new Date(iso).getUTCHours() + 9) % 24;
const partOfDay = (h: number) => (h >= 6 && h < 12 ? "morning" : h >= 12 && h < 18 ? "afternoon" : h >= 18 && h < 23 ? "evening" : "night");

const visible = (d: PublicDrop) => d.status === "published" && d.inField;

export function fieldTotals(drops: PublicDrop[]): FieldTotals {
  const v = drops.filter(visible);
  const community = v.filter((d) => d.contentSource === "community");
  return {
    places: new Set(v.map((d) => d.place.id)).size,
    songs: v.reduce((n, d) => n + Math.max(1, d.items.length), 0),
    picks: v.filter((d) => d.contentSource === "curated").length,
    communityDrops: community.length,
    contributors: new Set(community.map((d) => d.contributorId).filter(Boolean)).size,
  };
}

export function placeInsights(drops: PublicDrop[], min = INSIGHT_MIN_CONTRIBUTORS): PlaceInsight[] {
  const byPlace = new Map<string, PublicDrop[]>();
  for (const d of drops.filter(visible)) byPlace.set(d.place.id, [...(byPlace.get(d.place.id) ?? []), d]);
  const out: PlaceInsight[] = [];
  for (const [placeId, list] of byPlace) {
    const community = list.filter((d) => d.contentSource === "community");
    const contributors = new Set(community.map((d) => d.contributorId).filter(Boolean)).size;
    let insight: PlaceInsight["community"] = null;
    if (contributors >= min) {
      const feel = new Map<Emotion, number>();
      for (const d of community) if (d.emotion) feel.set(d.emotion, (feel.get(d.emotion) ?? 0) + 1);
      const top = [...feel.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
      const tagged = [...feel.values()].reduce((a, b) => a + b, 0);
      const parts = new Map<string, number>();
      for (const d of community) parts.set(partOfDay(kstHour(d.createdAt)), (parts.get(partOfDay(kstHour(d.createdAt))) ?? 0) + 1);
      const busiest = ([...parts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null) as NonNullable<PlaceInsight["community"]>["busiest"];
      insight = {
        drops: community.length,
        contributors,
        songs: community.reduce((n, d) => n + Math.max(1, d.items.length), 0),
        topFeeling: top?.[0] ?? null,
        topFeelingShare: top && tagged ? top[1] / tagged : 0,
        busiest,
      };
    }
    out.push({ placeId, name: list[0].place.name, picks: list.filter((d) => d.contentSource === "curated").length, community: insight, contributors });
  }
  return out.sort((a, b) => (b.community?.drops ?? 0) - (a.community?.drops ?? 0) || b.picks - a.picks || a.name.localeCompare(b.name));
}
