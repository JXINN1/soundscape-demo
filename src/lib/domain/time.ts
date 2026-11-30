import type { Daypart } from "./types";

/**
 * Study timezone. The monthly allowance and all displayed calendar/daypart logic use this zone.
 * If you change it, also change STUDY_TZ in supabase/migrations/0001_init.sql.
 */
export const STUDY_TIMEZONE = "Asia/Seoul";

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number; // 0-23
  minute: number;
}

const partsFormatterCache = new Map<string, Intl.DateTimeFormat>();

function partsFormatter(tz: string) {
  let f = partsFormatterCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    partsFormatterCache.set(tz, f);
  }
  return f;
}

export function zonedParts(iso: string | Date, tz: string = STUDY_TIMEZONE): ZonedParts {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const out: Record<string, number> = {};
  for (const p of partsFormatter(tz).formatToParts(d)) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return { year: out.year, month: out.month, day: out.day, hour: out.hour % 24, minute: out.minute };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** YYYY-MM in the study timezone */
export function monthKey(iso: string | Date, tz: string = STUDY_TIMEZONE): string {
  const p = zonedParts(iso, tz);
  return `${p.year}-${pad(p.month)}`;
}

/** YYYY-MM-DD in the study timezone */
export function dayKey(iso: string | Date, tz: string = STUDY_TIMEZONE): string {
  const p = zonedParts(iso, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/**
 * Daypart intervals (study timezone, inclusive start, inclusive end minute):
 *   night     00:00–04:59
 *   morning   05:00–11:59
 *   afternoon 12:00–17:59
 *   evening   18:00–23:59
 */
export const DAYPARTS: { id: Daypart; label: string; plural: string; range: string }[] = [
  { id: "morning", label: "Morning", plural: "Mornings", range: "5:00–11:59" },
  { id: "afternoon", label: "Afternoon", plural: "Afternoons", range: "12:00–17:59" },
  { id: "evening", label: "Evening", plural: "Evenings", range: "18:00–23:59" },
  { id: "night", label: "Late night", plural: "Late Nights", range: "0:00–4:59" },
];

export function daypartOf(iso: string, tz: string = STUDY_TIMEZONE): Daypart {
  const h = zonedParts(iso, tz).hour;
  if (h < 5) return "night";
  if (h < 12) return "morning";
  if (h < 18) return "afternoon";
  return "evening";
}

export function daypartLabel(d: Daypart): string {
  return DAYPARTS.find((x) => x.id === d)!.label;
}

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function monthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

export function monthName(key: string): string {
  const [, m] = key.split("-").map(Number);
  return MONTHS[m - 1];
}

export function formatDateTime(iso: string, tz: string = STUDY_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatDate(iso: string, tz: string = STUDY_TIMEZONE): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(iso));
}

export function formatDayKey(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return `${MONTHS[m - 1].slice(0, 3)} ${d}, ${y}`;
}

/** Returns the UTC instant for a wall-clock time in the given zone (DST-safe enough for our zones). */
export function zonedToUtc(
  y: number, m: number, d: number, hh: number, mm: number, tz: string = STUDY_TIMEZONE,
): Date {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const p = zonedParts(new Date(guess), tz);
  const asIfUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return new Date(guess - (asIfUtc - guess));
}
