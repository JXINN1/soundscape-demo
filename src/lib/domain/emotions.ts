import { core } from "@/lib/mood/rules";
import { EMOTIONS, type Emotion } from "./types";

/**
 * Mood layer — emotion keys, labels, legacy mapping and the dominant-emotion rule. Colours, depths and every
 * rendering number come from design/mood-kit-v2 → src/lib/mood/palette.json (see src/lib/mood/rules.ts).
 *
 * - Selectable feelings: sad · anger · romantic · happy · nostalgic · excited · calm (`EMOTIONS` in types.ts).
 *   Calm is not in mood kit v2: its colours are app-derived (lavender blue, scripts/mood-derive-calm.py) until the
 *   designer supplies official layers. Memories saved as `calm` in earlier versions show as Calm again.
 * - `unspecified` is not selectable: it is what a memory/Drop without a feeling (null) — or with the retired
 *   value `bittersweet` — is shown as.
 * - Orbs are rendered from the kit's colour layers by src/lib/mood (progressive blur + grain). Never redraw them
 *   with CSS gradients and never filter them.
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

/** Dots, chips, bars and legends use core(depth 4) from the mood kit palette (HANDOFF v2 §3-2). */
export const EMOTION_STYLES: Record<Emotion, EmotionStyle> = {
  sad: { label: "Sad", dot: core("sad", 4), glyph: "S" },
  anger: { label: "Anger", dot: core("anger", 4), glyph: "A" },
  romantic: { label: "Romantic", dot: core("romantic", 4), glyph: "R" },
  happy: { label: "Happy", dot: core("happy", 4), glyph: "H" },
  nostalgic: { label: "Nostalgic", dot: core("nostalgic", 4), glyph: "N" },
  excited: { label: "Excited", dot: core("excited", 4), glyph: "E" },
  calm: { label: "Calm", dot: core("calm", 4), glyph: "C" },
};

export const NEUTRAL_STYLE: EmotionStyle = { label: "Unspecified", dot: core("unspecified", 4), glyph: "·" };

export function isEmotion(v: unknown): v is Emotion {
  return typeof v === "string" && (EMOTIONS as readonly string[]).includes(v);
}

/** Any stored value → a current feeling or null (= unspecified). Legacy `bittersweet` and typos → null. */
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
