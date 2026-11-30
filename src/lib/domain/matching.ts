import { emotionLabel, EMOTION_STYLES } from "./emotions";
import { distanceMeters, formatRadius } from "./geo";
import {
  daypartLabel, daypartOf, dayKey, DAYPARTS, formatDayKey, formatDateTime, monthKey, monthLabel, monthName,
  STUDY_TIMEZONE,
} from "./time";
import type { PlaceCriterion, PlaylistCriteria, PresetId, Soundmark, TimeCriterion } from "./types";

/**
 * Matching rules (shared by map filters, playlist previews and saved playlists):
 *  - AND across dimensions (feeling, place, time, daypart, keyword).
 *  - OR within multiple selected feelings.
 *  - No feeling selected → tagged and untagged memories both pass.
 *  - Place label → case-insensitive, trimmed exact match on the saved place label.
 *  - Place radius → requires saved coordinates; memories without coordinates never pass.
 *  - Month / date range → evaluated on the capture time in the study timezone; range is inclusive.
 *  - Daypart → capture hour in the study timezone (see time.ts for intervals).
 *  - Keyword → case-insensitive literal substring of the note; memories without a note never pass.
 *  - Criteria are never broadened to fill a result.
 */

export function normalizeLabel(s: string | null | undefined): string {
  return (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

export function matchesPlace(m: Soundmark, place: PlaceCriterion | null): boolean {
  if (!place) return true;
  if (place.kind === "label") {
    const want = normalizeLabel(place.label);
    return want.length > 0 && normalizeLabel(m.placeLabel) === want;
  }
  if (!m.location) return false;
  return distanceMeters(m.location, place) <= place.radiusM;
}

export function matchesTime(m: Soundmark, time: TimeCriterion | null): boolean {
  if (!time) return true;
  if (time.kind === "month") return monthKey(m.capturedAt, STUDY_TIMEZONE) === time.month;
  const d = dayKey(m.capturedAt, STUDY_TIMEZONE);
  return d >= time.from && d <= time.to;
}

export function matchesCriteria(m: Soundmark, c: PlaylistCriteria): boolean {
  if (c.emotions.length > 0 && (!m.emotion || !c.emotions.includes(m.emotion))) return false;
  if (!matchesPlace(m, c.place)) return false;
  if (!matchesTime(m, c.time)) return false;
  if (c.daypart && daypartOf(m.capturedAt, STUDY_TIMEZONE) !== c.daypart) return false;
  if (c.keyword && c.keyword.trim()) {
    const k = c.keyword.trim().toLowerCase();
    if (!m.note || !m.note.toLowerCase().includes(k)) return false;
  }
  return true;
}

/** Oldest-first so a playlist reads like a journey through time. */
export function selectMatches(all: Soundmark[], c: PlaylistCriteria): Soundmark[] {
  return all
    .filter((m) => matchesCriteria(m, c))
    .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt) || a.id.localeCompare(b.id));
}

export function emptyCriteria(): PlaylistCriteria {
  return { emotions: [], place: null, time: null, daypart: null, keyword: null };
}

export function hasAnyCriterion(c: PlaylistCriteria): boolean {
  return c.emotions.length > 0 || !!c.place || !!c.time || !!c.daypart || !!(c.keyword && c.keyword.trim());
}

export function placeName(p: PlaceCriterion): string {
  if (p.kind === "label") return p.label.trim();
  return p.anchorLabel ? `${formatRadius(p.radiusM)} around ${p.anchorLabel}` : `${formatRadius(p.radiusM)} around a saved pin`;
}

function joinEmotions(c: PlaylistCriteria): string | null {
  if (c.emotions.length === 0) return null;
  const labels = c.emotions.map((e) => EMOTION_STYLES[e].label);
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} & ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")} & ${labels[labels.length - 1]}`;
}

function timePhrase(t: TimeCriterion): string {
  if (t.kind === "month") return monthLabel(t.month);
  return t.from === t.to ? formatDayKey(t.from) : `${formatDayKey(t.from)} – ${formatDayKey(t.to)}`;
}

/**
 * Deterministic title built only from selected criteria — never invented feelings or stories.
 */
export function buildTitle(c: PlaylistCriteria, preset: PresetId): string {
  const feel = joinEmotions(c);
  const dp = c.daypart ? DAYPARTS.find((d) => d.id === c.daypart)!.plural : null;
  const place = c.place
    ? c.place.kind === "label"
      ? `in ${c.place.label.trim()}`
      : c.place.anchorLabel
        ? `near ${c.place.anchorLabel}`
        : "near a saved pin"
    : null;

  if (preset === "month_place" && c.time?.kind === "month" && c.place) {
    const head = `My ${monthName(c.time.month)} ${place}`;
    return feel ? `${head} · ${feel}` : head;
  }

  const noun = dp ?? "Moments";
  let title = feel ? `${feel} ${noun}` : noun === "Moments" ? "Moments" : noun;
  if (place) title += ` ${place}`;
  if (c.time) title += c.time.kind === "month" ? `, ${monthName(c.time.month)}` : `, ${timePhrase(c.time)}`;
  if (c.keyword && c.keyword.trim()) title += ` · “${c.keyword.trim()}”`;
  return title;
}

/** One-line description of the criteria, e.g. "Calm · Seongsu · October 2026 · Evenings". */
export function describeCriteria(c: PlaylistCriteria): string[] {
  const parts: string[] = [];
  parts.push(c.emotions.length ? `Feeling: ${joinEmotions(c)}` : "Feeling: any (including none)");
  if (c.place) parts.push(`Place: ${placeName(c.place)}`);
  if (c.time) parts.push(`When: ${timePhrase(c.time)}`);
  if (c.daypart) {
    const d = DAYPARTS.find((x) => x.id === c.daypart)!;
    parts.push(`Time of day: ${d.label} (${d.range})`);
  }
  if (c.keyword && c.keyword.trim()) parts.push(`Note contains “${c.keyword.trim()}”`);
  return parts;
}

/** Factual "why included" lines derived from the memory's recorded fields and the selected criteria. */
export function whyIncluded(m: Soundmark, c: PlaylistCriteria): string[] {
  const out: string[] = [];
  if (c.emotions.length && m.emotion) out.push(`You tagged it ${emotionLabel(m.emotion)}`);
  if (c.place?.kind === "label") out.push(`Saved at ${m.placeLabel ?? c.place.label}`);
  if (c.place?.kind === "radius" && m.location) {
    out.push(`Saved within ${formatRadius(c.place.radiusM)} of ${c.place.anchorLabel ?? "the selected pin"}`);
  }
  if (c.time) out.push(`Captured ${formatDateTime(m.capturedAt)}`);
  if (c.daypart) out.push(`${daypartLabel(daypartOf(m.capturedAt))} capture`);
  if (c.keyword && c.keyword.trim()) out.push(`Your note mentions “${c.keyword.trim()}”`);
  return out;
}

/** Suggestions when nothing matches — each one removes exactly one constraint and reports the count. */
export function relaxSuggestions(all: Soundmark[], c: PlaylistCriteria): { label: string; criteria: PlaylistCriteria; count: number }[] {
  const options: { label: string; criteria: PlaylistCriteria }[] = [];
  if (c.emotions.length) options.push({ label: "Any feeling", criteria: { ...c, emotions: [] } });
  if (c.place) options.push({ label: "Any place", criteria: { ...c, place: null } });
  if (c.time) options.push({ label: "Any date", criteria: { ...c, time: null } });
  if (c.daypart) options.push({ label: "Any time of day", criteria: { ...c, daypart: null } });
  if (c.keyword) options.push({ label: "No keyword", criteria: { ...c, keyword: null } });
  return options
    .map((o) => ({ ...o, count: selectMatches(all, o.criteria).length }))
    .filter((o) => o.count > 0);
}

/* ---------- Free guided presets ---------- */

export const PRESETS: { id: Exclude<PresetId, "custom">; name: string; blurb: string }[] = [
  { id: "feeling_place", name: "A Feeling in a Place", blurb: "One feeling (or any) + a saved place" },
  { id: "feeling_time", name: "A Feeling at a Time", blurb: "One feeling (or any) + a month and/or time of day" },
  { id: "month_place", name: "My Month in a Place", blurb: "A month + a saved place, optional feeling" },
];

/** Validates that a free preset's criteria are within what the preset allows. Returns an error message or null. */
export function validatePreset(preset: PresetId, c: PlaylistCriteria): string | null {
  if (preset === "custom") return hasAnyCriterion(c) ? null : "Choose at least one criterion.";
  if (c.emotions.length > 1) return "Guided playlists use one feeling. Multiple feelings are a Premium combination.";
  if (c.keyword) return "Note keywords are a Premium combination.";
  if (c.time?.kind === "range") return "Custom date ranges are a Premium combination.";
  switch (preset) {
    case "feeling_place":
      if (!c.place) return "Choose a saved place.";
      if (c.time || c.daypart) return "This preset combines a feeling and a place.";
      return null;
    case "feeling_time":
      if (!c.time && !c.daypart) return "Choose a month or a time of day.";
      if (c.place) return "This preset combines a feeling and a time.";
      return null;
    case "month_place":
      if (c.time?.kind !== "month") return "Choose a month.";
      if (!c.place) return "Choose a saved place.";
      if (c.daypart) return "This preset combines a month and a place.";
      return null;
    default:
      return hasAnyCriterion(c) ? null : "Choose at least one criterion.";
  }
}

/* ---------- Helpers for pickers ---------- */

export function savedPlaceLabels(all: Soundmark[]): { label: string; count: number }[] {
  const map = new Map<string, { label: string; count: number }>();
  for (const m of all) {
    if (!m.placeLabel || !m.placeLabel.trim()) continue;
    const k = normalizeLabel(m.placeLabel);
    const cur = map.get(k);
    if (cur) cur.count += 1;
    else map.set(k, { label: m.placeLabel.trim(), count: 1 });
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function monthsWithMemories(all: Soundmark[]): { key: string; count: number }[] {
  const map = new Map<string, number>();
  for (const m of all) {
    const k = monthKey(m.capturedAt);
    map.set(k, (map.get(k) ?? 0) + 1);
  }
  return [...map.entries()].map(([key, count]) => ({ key, count })).sort((a, b) => b.key.localeCompare(a.key));
}

export function placedPins(all: Soundmark[]): Soundmark[] {
  return all.filter((m) => m.location);
}
