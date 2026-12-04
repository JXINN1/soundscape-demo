/**
 * Mood kit v2 — pure rules (no DOM). Ported 1:1 from design/mood-kit-v2/reference/soundscape-mood.js and
 * driven only by tokens/palette.json, which is the single source for every colour and number here.
 * The canvas side lives in ./renderer.ts.
 */
import KIT from "./palette.json";
import CALM from "./palette.calm.json";
import type { Emotion } from "@/lib/domain/types";

/**
 * The designer's palette (palette.json, kept byte-identical to the kit) + the app-added Calm feeling
 * (palette.calm.json: same structure, colours derived from the kit's Sad layers by scripts/mood-derive-calm.py).
 */
const P = { ...KIT, emotions: { ...KIT.emotions, ...CALM } };

export type MoodKey = Emotion | "unspecified";
export type Depth = 1 | 2 | 3 | 4;
export type ThemeName = "day" | "night";
export type Palette = typeof P;

export const palette: Palette = P;
export const MOOD_KEYS: MoodKey[] = ["sad", "anger", "romantic", "happy", "nostalgic", "excited", "calm", "unspecified"];
/** Orbs for single items (one song, one memory, one Drop) use the designer's base orb. */
export const ITEM_DEPTH: Depth = 3;

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/* ---------- colour helpers ---------- */
export function hexToRgb(h: string): [number, number, number] {
  const s = h.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)) as [number, number, number];
}
export function rgba(hex: string, a: number) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
export function mixHex(a: string, b: string, t: number) {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return "#" + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, "0")).join("");
}
/** Representative colour of an emotion at a depth (OKLab mean of its gradient) — for dots, bars, rings. */
export function core(key: MoodKey, depth: Depth): string {
  return P.emotions[key].depths[String(depth) as "1" | "2" | "3" | "4"].core;
}
export const moodKey = (e: Emotion | null | undefined): MoodKey => e ?? "unspecified";

/* ---------- data rules ---------- */

/** Depth 1–4 from the dominant emotion's song count and its share (palette.depthRule). */
export function depthFor(count: number, share: number): Depth {
  const r = P.depthRule;
  let d = 1;
  for (const step of r.byCount) if (count >= step.min) d = step.depth;
  if (share < r.lowShare.below) d = Math.max(r.lowShare.floor, d - r.lowShare.minus);
  return d as Depth;
}

/**
 * Dominant feeling + depth for any group of songs/memories. Ties → most recent; unspecified only wins when
 * nothing else exists. `weight` = number of songs an entry stands for (a Playlist Drop counts each song).
 */
export function moodOf(entries: { emotion: Emotion | null; at: string | number; weight?: number; depth?: Depth }[]): {
  key: MoodKey;
  depth: Depth;
  count: number;
  total: number;
} | null {
  if (entries.length === 0) return null;
  const count = new Map<MoodKey, number>();
  const latest = new Map<MoodKey, number>();
  let total = 0;
  for (const e of entries) {
    const k = moodKey(e.emotion);
    const w = e.weight ?? 1;
    total += w;
    count.set(k, (count.get(k) ?? 0) + w);
    const t = typeof e.at === "number" ? e.at : Date.parse(e.at) || 0;
    latest.set(k, Math.max(latest.get(k) ?? 0, t));
  }
  const named = [...count.keys()].filter((k) => k !== "unspecified");
  const pool: MoodKey[] = named.length ? named : ["unspecified"];
  pool.sort((a, b) => count.get(b)! - count.get(a)! || latest.get(b)! - latest.get(a)! || a.localeCompare(b));
  const key = pool[0];
  const n = count.get(key)!;
  return { key, depth: groupDepth(key, depthFor(n, n / total), entries), count: n, total };
}

/**
 * Depth of a group whose entries carry their own song depth (src/lib/mood/intensity.ts): the weighted mean depth
 * of the dominant feeling's songs, never lighter than the kit's count rule (a busy place stays deep). Entries
 * without a depth keep the kit rule exactly. No feeling (unspecified) stays depth 1 — the whitish orb.
 */
function groupDepth(key: MoodKey, kit: Depth, entries: { emotion: Emotion | null; weight?: number; depth?: Depth }[]): Depth {
  let sum = 0;
  let w = 0;
  for (const e of entries) {
    if (moodKey(e.emotion) !== key || e.depth == null) continue;
    const ww = e.weight ?? 1;
    sum += e.depth * ww;
    w += ww;
  }
  if (w === 0) return kit; // no song depths given: the kit rule, unchanged
  if (key === "unspecified") return 1;
  return Math.max(kit, Math.min(4, Math.max(1, Math.round(sum / w)))) as Depth;
}

/** Zoom crossfade values from the visible map width in km (palette.zoom). */
export function zoomState(visibleKm: number): { zones: number; pins: number; mode: "far" | "mid" | "near" } {
  const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp(t, 0, 1);
  let zones: number;
  if (visibleKm >= 3.0) zones = 1;
  else if (visibleKm >= 2.2) zones = lerp(0.35, 1, (visibleKm - 2.2) / 0.8);
  else zones = lerp(0, 0.35, (visibleKm - 0.8) / 1.4);
  const pins = visibleKm >= 2.6 ? 0 : visibleKm <= 2.2 ? 1 : (2.6 - visibleKm) / 0.4;
  const mode = visibleKm > 3.0 ? "far" : visibleKm >= 0.8 ? "mid" : "near";
  return { zones, pins, mode };
}

/** Zone radius in CSS px: clamp(36 + 10·√songs, 44, 110). */
export const zoneRadius = (songCount: number) => clamp(36 + 10 * Math.sqrt(songCount), 44, 110);

/** Greedy screen-space clustering (largest first), as in the reference. Centre = mean of members. */
export function clusterPoints<T extends { sx: number; sy: number; weight: number }>(points: T[], radius: number) {
  const out: { sx: number; sy: number; members: T[] }[] = [];
  for (const p of [...points].sort((a, b) => b.weight - a.weight)) {
    const c = out.find((o) => Math.hypot(o.sx - p.sx, o.sy - p.sy) < radius);
    if (c) c.members.push(p);
    else out.push({ sx: p.sx, sy: p.sy, members: [p] });
  }
  for (const c of out) {
    c.sx = c.members.reduce((s, m) => s + m.sx, 0) / c.members.length;
    c.sy = c.members.reduce((s, m) => s + m.sy, 0) / c.members.length;
  }
  return out;
}

/** Song-count badge text: 1–99, then 99+. */
export const badgeText = (n: number) => (n > 99 ? "99+" : String(Math.max(0, Math.round(n))));

/* ---------- album (B: colour blobs) ---------- */

export interface AlbumBlob {
  key: MoodKey;
  depth: Depth;
  share: number;
  at: [number, number];
}

/** Shares → blobs: drop < 8 %, keep ≤ 3, renormalise, depth by share; one emotion → depth 4 + depth 2. */
export function planAlbum(mix: { key: MoodKey; share: number }[]): { blobs: AlbumBlob[]; shares: { key: MoodKey; share: number }[]; dominant: MoodKey } {
  const A = P.album;
  let m = [...mix].filter((x) => x.share > 0).sort((a, b) => b.share - a.share);
  if (m.length === 0) m = [{ key: "unspecified", share: 1 }];
  const kept = m.filter((x) => x.share >= A.dropBelowShare).slice(0, A.maxEmotions);
  m = kept.length ? kept : m.slice(0, 1);
  const total = m.reduce((s, x) => s + x.share, 0);
  m = m.map((x) => ({ ...x, share: x.share / total }));
  const depthOf = (share: number) => A.depthByShare.find((r) => share >= r.min)!.depth as Depth;
  const anchors = A.anchors as unknown as Record<string, [number, number][]>;
  let blobs: AlbumBlob[];
  if (m.length === 1) {
    const k = m[0].key;
    blobs = [
      { key: k, depth: 4, share: 1, at: anchors["2"][0] },
      { key: k, depth: 2, share: 0.35, at: anchors["2"][1] },
    ];
  } else {
    blobs = m.map((x, i) => ({ key: x.key, depth: depthOf(x.share), share: x.share, at: anchors[String(m.length)][i] }));
  }
  return { blobs, shares: m, dominant: m[0].key };
}

/** Album art background colour (palette.album.background). */
export function albumBackground(theme: ThemeName, dominant: MoodKey) {
  const bg = P.themes[theme].bg;
  return theme === "day" ? mixHex(bg, core(dominant, 1), 0.55) : mixHex(bg, core(dominant, 4), 0.28);
}

/** Emotion mix (shares) from memories/songs; null emotions count as unspecified. */
export function mixFrom(emotions: (Emotion | null)[]): { key: MoodKey; share: number }[] {
  const n = new Map<MoodKey, number>();
  for (const e of emotions) n.set(moodKey(e), (n.get(moodKey(e)) ?? 0) + 1);
  const total = emotions.length || 1;
  return [...n.entries()].map(([key, c]) => ({ key, share: c / total })).sort((a, b) => b.share - a.share);
}
