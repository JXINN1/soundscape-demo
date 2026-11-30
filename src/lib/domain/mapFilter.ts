import { matchesPlace } from "./matching";
import { dayKey } from "./time";
import type { Emotion, PlaceCriterion, Soundmark } from "./types";

export interface MapFilter {
  /** null = all; "none" = only memories without a feeling */
  emotion: Emotion | "none" | null;
  place: PlaceCriterion | null;
  /** YYYY-MM-DD inclusive, study timezone */
  from: string | null;
  to: string | null;
}

export const EMPTY_MAP_FILTER: MapFilter = { emotion: null, place: null, from: null, to: null };

export function isFilterActive(f: MapFilter): boolean {
  return f.emotion !== null || f.place !== null || !!f.from || !!f.to;
}

export function matchesMapFilter(m: Soundmark, f: MapFilter): boolean {
  if (f.emotion === "none" && m.emotion !== null) return false;
  if (f.emotion && f.emotion !== "none" && m.emotion !== f.emotion) return false;
  if (!matchesPlace(m, f.place)) return false;
  const d = dayKey(m.capturedAt);
  if (f.from && d < f.from) return false;
  if (f.to && d > f.to) return false;
  return true;
}

export function applyMapFilter(all: Soundmark[], f: MapFilter) {
  const matched = all.filter((m) => matchesMapFilter(m, f));
  return {
    matched,
    placed: matched.filter((m) => m.location),
    unplaced: matched.filter((m) => !m.location),
  };
}
