import type { Emotion } from "./types";

/**
 * Field 04 emotion palette. The same colors are used in Daylight and Nighttime; tinted backgrounds are
 * mixed with the current surface color at render time (see `.emo-soft` in globals.css) so text stays readable.
 * `glyph` is a short non-color cue used inside small markers so meaning never depends on color alone.
 */
export interface EmotionStyle {
  label: string;
  dot: string;
  glyph: string;
}

export const EMOTION_STYLES: Record<Emotion, EmotionStyle> = {
  calm: { label: "Calm", dot: "#66B6A3", glyph: "C" },
  happy: { label: "Happy", dot: "#E6B94F", glyph: "H" },
  sad: { label: "Sad", dot: "#76A6E5", glyph: "S" },
  excited: { label: "Excited", dot: "#F08D74", glyph: "E" },
  nostalgic: { label: "Nostalgic", dot: "#A493E7", glyph: "N" },
  bittersweet: { label: "Bittersweet", dot: "#DB91B4", glyph: "B" },
};

export const NEUTRAL_STYLE: EmotionStyle = { label: "No feeling added", dot: "#9CA3AF", glyph: "·" };

export function emotionStyle(e: Emotion | null): EmotionStyle {
  return e ? EMOTION_STYLES[e] : NEUTRAL_STYLE;
}

export function emotionLabel(e: Emotion | null): string {
  return e ? EMOTION_STYLES[e].label : "No feeling added";
}

export function emotionColor(e: Emotion | null): string {
  return emotionStyle(e).dot;
}
