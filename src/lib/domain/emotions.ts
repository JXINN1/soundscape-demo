import { EMOTIONS, type Emotion } from "./types";

/**
 * Mood layer — the ONE place that defines emotion keys, labels, colors, legacy mapping, the place-level
 * dominant-emotion rule and the orb image used for each key (soundscape-mood-kit/HANDOFF.md §1–3).
 *
 * - Selectable feelings: sad · anger · romantic · happy · nostalgic · excited (`EMOTIONS` in types.ts).
 * - `unspecified` is not selectable: it is what a memory/Drop without a feeling (null) — or with a legacy
 *   value such as `calm` / `bittersweet` from earlier versions — is shown as.
 * - Orb images are designer-baked PNG/WebP (grain + colour). Never redraw them with CSS and never filter them.
 */

export type EmotionKey = Emotion | "unspecified";
export const EMOTION_KEYS: EmotionKey[] = [...EMOTIONS, "unspecified"];

export interface EmotionStyle {
  label: string;
  /** representative colour (--emotion-{key}) */
  dot: string;
  /** short non-colour cue used where colour alone would carry meaning */
  glyph: string;
}

export const EMOTION_STYLES: Record<Emotion, EmotionStyle> = {
  sad: { label: "Sad", dot: "#5C8EB0", glyph: "S" },
  anger: { label: "Anger", dot: "#891211", glyph: "A" },
  romantic: { label: "Romantic", dot: "#D7587D", glyph: "R" },
  happy: { label: "Happy", dot: "#D9C12A", glyph: "H" },
  nostalgic: { label: "Nostalgic", dot: "#9B499D", glyph: "N" },
  excited: { label: "Excited", dot: "#74D837", glyph: "E" },
};

export const NEUTRAL_STYLE: EmotionStyle = { label: "Unspecified", dot: "#B7AB9D", glyph: "·" };

export function isEmotion(v: unknown): v is Emotion {
  return typeof v === "string" && (EMOTIONS as readonly string[]).includes(v);
}

/** Any stored value → a current feeling or null (= unspecified). Legacy `calm`, `bittersweet`, typos → null. */
export function normalizeEmotion(v: unknown): Emotion | null {
  return isEmotion(v) ? v : null;
}

export function emotionKey(e: Emotion | null | undefined): EmotionKey {
  return e ?? "unspecified";
}

export function emotionStyle(e: Emotion | null): EmotionStyle {
  return e ? EMOTION_STYLES[e] : NEUTRAL_STYLE;
}

export function emotionLabel(e: Emotion | null): string {
  return emotionStyle(e).label;
}

export function emotionColor(e: Emotion | null): string {
  return emotionStyle(e).dot;
}

/* ---------- place-level dominant emotion (HANDOFF §2) ---------- */

export interface MoodEntry {
  emotion: Emotion | null;
  /** ISO string or epoch ms — used only to break ties (most recent wins) */
  at: string | number;
  /** number of songs this entry stands for (a Playlist Drop counts each song); default 1 */
  weight?: number;
}

const ms = (t: string | number) => (typeof t === "number" ? t : Date.parse(t) || 0);

/**
 * Most-recorded feeling at a place. Ties → the feeling recorded most recently wins.
 * `unspecified` (null) only wins when no named feeling exists. Empty → undefined (caller keeps a default pin).
 */
export function dominantMood(entries: MoodEntry[]): Emotion | null | undefined {
  if (entries.length === 0) return undefined;
  const count = new Map<EmotionKey, number>();
  const latest = new Map<EmotionKey, number>();
  for (const e of entries) {
    const k = emotionKey(e.emotion);
    count.set(k, (count.get(k) ?? 0) + (e.weight ?? 1));
    latest.set(k, Math.max(latest.get(k) ?? 0, ms(e.at)));
  }
  const named = [...count.keys()].filter((k) => k !== "unspecified");
  const pool: EmotionKey[] = named.length ? named : ["unspecified"];
  pool.sort((a, b) => count.get(b)! - count.get(a)! || latest.get(b)! - latest.get(a)! || a.localeCompare(b));
  return pool[0] === "unspecified" ? null : (pool[0] as Emotion);
}

/** Share of each feeling, largest first (ties: most recent first). For the MOOD MIX bar. */
export function moodMix(entries: MoodEntry[]): { emotion: Emotion | null; count: number }[] {
  const count = new Map<EmotionKey, number>();
  const latest = new Map<EmotionKey, number>();
  for (const e of entries) {
    const k = emotionKey(e.emotion);
    count.set(k, (count.get(k) ?? 0) + (e.weight ?? 1));
    latest.set(k, Math.max(latest.get(k) ?? 0, ms(e.at)));
  }
  return [...count.keys()]
    .sort((a, b) => count.get(b)! - count.get(a)! || latest.get(b)! - latest.get(a)! || a.localeCompare(b))
    .map((k) => ({ emotion: k === "unspecified" ? null : (k as Emotion), count: count.get(k)! }));
}

/* ---------- orb images (HANDOFF §3–4) ---------- */

export type OrbVariant = 1 | 2 | 3 | 4;

/** Stable "random" variant per place (or per song). FNV-1a over `${id}:${emotion}` — never Math.random(). */
export function variantFor(id: string, key: EmotionKey): OrbVariant {
  let h = 2166136261;
  for (const c of `${id}:${key}`) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (((h >>> 0) % 4) + 1) as OrbVariant;
}

const PINS = "/mood/pins";
const MASTER = "/mood/master";

/** 64 px pin with @2x / @3x. The orb body fills the middle 86.7 %; the transparent edge is part of the art. */
export function orbPin(key: EmotionKey, v: OrbVariant) {
  const base = `${PINS}/${key}-${v}`;
  return { src: `${base}.png`, srcSet: `${base}.png 1x, ${base}@2x.png 2x, ${base}@3x.png 3x` };
}

/** 602 px WebP for anything shown larger than 128 px. */
export function orbMaster(key: EmotionKey, v: OrbVariant) {
  return `${MASTER}/${key}-${v}.webp`;
}

/** Best single URL for an SVG <image> (no srcset there): pick by rendered pixels. */
export function orbHref(key: EmotionKey, v: OrbVariant, cssPx: number, dpr: number) {
  const px = cssPx * Math.max(1, dpr);
  if (px > 192) return orbMaster(key, v);
  const base = `${PINS}/${key}-${v}`;
  return px > 128 ? `${base}@3x.png` : px > 64 ? `${base}@2x.png` : `${base}.png`;
}
