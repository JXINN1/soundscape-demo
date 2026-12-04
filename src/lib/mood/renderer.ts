/**
 * Mood kit v2 — Canvas 2D renderer. 1:1 port of design/mood-kit-v2/reference/soundscape-mood.js (every
 * reference image in the kit was produced by that file), plus the album frames from reference/example/generator.js.
 * Browser only. Numbers come from palette.json via ./rules.ts.
 */
import { clamp, core, mixHex, palette as P, planAlbum, rgba, type Depth, type MoodKey, type ThemeName } from "./rules";

export type Drawable = CanvasImageSource & { width: number; height: number };

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
const ctx2d = (c: HTMLCanvasElement) => c.getContext("2d")!;

/* ---------- orb ---------- */

/**
 * Draw `src` (filling a px×px square) with a progressive vertical blur: sigma 0 at y0 growing linearly to
 * sigmaMax at y1. N pre-blurred copies blended with triangular vertical weights (they sum to 1).
 */
function progressiveBlur(src: CanvasImageSource, px: number, y0: number, y1: number, sigmaMax: number, levels = 6) {
  const out = makeCanvas(px, px);
  const o = ctx2d(out);
  if (sigmaMax < 0.35) {
    o.drawImage(src, 0, 0, px, px);
    return out;
  }
  const tY = (k: number) => y0 + (k / (levels - 1)) * (y1 - y0);
  for (let k = 0; k < levels; k++) {
    const t = makeCanvas(px, px);
    const c = ctx2d(t);
    const s = (sigmaMax * k) / (levels - 1);
    if (s > 0.01) c.filter = `blur(${s}px)`;
    c.drawImage(src, 0, 0, px, px);
    c.filter = "none";
    c.globalCompositeOperation = "destination-in";
    const g = c.createLinearGradient(0, 0, 0, px);
    const stop = (y: number, a: number) => g.addColorStop(clamp(y / px, 0, 1), `rgba(0,0,0,${a})`);
    if (k === 0) {
      stop(0, 1);
      stop(tY(0), 1);
      stop(tY(1), 0);
      stop(px, 0);
    } else if (k === levels - 1) {
      stop(0, 0);
      stop(tY(k - 1), 0);
      stop(tY(k), 1);
      stop(px, 1);
    } else {
      stop(0, 0);
      stop(tY(k - 1), 0);
      stop(tY(k), 1);
      stop(tY(k + 1), 0);
      stop(px, 0);
    }
    c.fillStyle = g;
    c.fillRect(0, 0, px, px);
    o.globalCompositeOperation = "lighter";
    o.drawImage(t, 0, 0);
  }
  return out;
}

/** Grain texture: 1 texture px = 1 canvas (device) px. */
export function applyGrain(canvas: HTMLCanvasElement, grain: CanvasImageSource | null, opacity: number, mode: GlobalCompositeOperation = "source-atop") {
  if (!grain || opacity <= 0) return canvas;
  const c = ctx2d(canvas);
  c.save();
  c.globalCompositeOperation = mode;
  c.globalAlpha = opacity;
  c.fillStyle = c.createPattern(grain, "repeat")!;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.restore();
  return canvas;
}

/** One orb at cssSize×dpr device px: colour layer → progressive edge blur → grain (palette.orb). */
export function renderOrb(layer: Drawable, { cssSize, dpr = 1, key, grain }: { cssSize: number; dpr?: number; key: MoodKey; grain: CanvasImageSource | null }) {
  const spec = P.orb;
  const px = Math.round(cssSize * dpr);
  const D = px * spec.bodyRatio;
  const top = (px - D) / 2;
  const pcts = spec.edgeBlur.radiusPctOfDiameter as Record<string, number>;
  const pct = pcts[key] ?? pcts.default;
  const sigma = Math.max(spec.edgeBlur.minSigmaPx * dpr, (pct * D) / 2);
  const base = makeCanvas(px, px);
  const bc = ctx2d(base);
  bc.imageSmoothingQuality = "high";
  bc.drawImage(layer, 0, 0, px, px);
  const out = progressiveBlur(base, px, top, top + D, sigma, spec.edgeBlur.levels);
  const op = spec.grain.opacity * clamp(cssSize / 96, 0.6, 1);
  return applyGrain(out, grain, op);
}

/* ---------- map zones (far zoom) ---------- */

export interface Zone {
  x: number; // CSS px
  y: number;
  songCount: number;
  key: MoodKey;
  depth: Depth;
}

/**
 * Draw the zone layer into a transparent overlay canvas (device px). The reference composites this layer onto
 * the base map with `multiply` (Day) / `source-over` (Night) at maxLayerOpacity × zoom opacity; on a live map
 * the base map is DOM tiles, so the overlay canvas carries that blend as CSS (`zoneBlend()`), which is the same
 * operation. Returns the alpha the caller applies to the canvas element.
 */
export function drawZones(ctx: CanvasRenderingContext2D, zones: Zone[], { dpr = 1, grain }: { dpr?: number; grain: CanvasImageSource | null }) {
  const Z = P.zones;
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.clearRect(0, 0, W, H);
  if (zones.length === 0) return;
  const layer = makeCanvas(W, H);
  const l = ctx2d(layer);
  const radius = (n: number) => clamp(36 + 10 * Math.sqrt(n), 44, 110) * dpr;
  const sorted = [...zones].sort((a, b) => radius(b.songCount) - radius(a.songCount));
  let maxR = 0;
  for (const z of sorted) {
    const r = radius(z.songCount);
    maxR = Math.max(maxR, r);
    const x = z.x * dpr;
    const y = z.y * dpr;
    const g = l.createRadialGradient(x, y, 0, x, y, r);
    for (const s of Z.gradient) {
      const d = s.color === "core(depth)" ? z.depth : s.color.startsWith("core(max") ? (Math.max(z.depth - 1, 1) as Depth) : 1;
      g.addColorStop(s.at, rgba(core(z.key, d), s.alpha));
    }
    l.fillStyle = g;
    l.beginPath();
    l.arc(x, y, r, 0, Math.PI * 2);
    l.fill();
  }
  ctx.save();
  ctx.filter = `blur(${((maxR || 100 * dpr) * 0.18) / 2}px)`;
  ctx.drawImage(layer, 0, 0);
  ctx.restore();
  applyGrain(ctx.canvas, grain, Z.layer.grainOpacity);
}

/** CSS blend + opacity for the zone overlay canvas (palette.zones.layer). */
export function zoneBlend(theme: ThemeName, zoomOpacity: number): { mixBlendMode: "multiply" | "normal"; opacity: number } {
  const L = P.zones.layer;
  return { mixBlendMode: L.composite[theme] === "multiply" ? "multiply" : "normal", opacity: L.maxLayerOpacity[theme] * zoomOpacity };
}

/* ---------- album art (B: blobs) ---------- */

export function renderAlbumArt(
  mix: { key: MoodKey; share: number }[],
  { w, h, theme, layers, grain }: { w: number; h: number; theme: ThemeName; layers: (k: MoodKey, d: Depth) => Drawable; grain: CanvasImageSource | null },
) {
  const A = P.album;
  const { blobs, dominant } = planAlbum(mix);
  const S = Math.min(w, h);
  const art = makeCanvas(w, h);
  const c = ctx2d(art);
  const bg = P.themes[theme].bg;
  c.fillStyle = theme === "day" ? mixHex(bg, core(dominant, 1), 0.55) : mixHex(bg, core(dominant, 4), 0.28);
  c.fillRect(0, 0, w, h);
  const diam = (share: number) => (0.25 + 0.75 * Math.sqrt(share)) * S;
  for (const b of [...blobs].sort((p, q) => diam(q.share) - diam(p.share))) {
    const d = diam(b.share) / P.orb.bodyRatio;
    c.drawImage(layers(b.key, b.depth), b.at[0] * w - d / 2, b.at[1] * h - d / 2, d, d);
  }
  const out = makeCanvas(w, h);
  const o = ctx2d(out);
  const sigma = S * 0.085;
  const pad = Math.ceil(sigma * 3);
  const big = makeCanvas(w + pad * 2, h + pad * 2);
  const bc = ctx2d(big);
  bc.drawImage(art, pad, pad);
  bc.drawImage(art, 0, 0, w, 1, pad, 0, w, pad);
  bc.drawImage(art, 0, h - 1, w, 1, pad, h + pad, w, pad);
  bc.drawImage(big, pad, 0, 1, h + pad * 2, 0, 0, pad, h + pad * 2);
  bc.drawImage(big, w + pad - 1, 0, 1, h + pad * 2, w + pad, 0, pad, h + pad * 2);
  o.filter = `blur(${sigma}px)`;
  o.drawImage(big, -pad, -pad);
  o.filter = "none";
  return applyGrain(out, grain, A.grainOpacity, "source-over");
}

/** Bottom scrim so text over the art stays readable (theme bg, alpha 0 → 0.55 → 0.82). */
export function drawScrim(ctx: CanvasRenderingContext2D, { x = 0, y, w, h, theme }: { x?: number; y: number; w: number; h: number; theme: ThemeName }) {
  const bg = P.themes[theme].bg;
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, rgba(bg, 0));
  g.addColorStop(0.55, rgba(bg, 0.55));
  g.addColorStop(1, rgba(bg, 0.82));
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

/* ---------- album frames (reference/example/generator.js → album()) ---------- */

export interface AlbumFrameData {
  title: string;
  range: string; // e.g. "2026.03 — 2026.05"
  songs: number;
  places: number;
  mix: { key: MoodKey; share: number }[];
  /** eyebrow text; default SOUNDSCAPE · MEMORY */
  eyebrow?: string;
}

export interface FrameFonts {
  mono: string; // CSS font-family list, e.g. '"Geist Mono", "Apple SD Gothic Neo", sans-serif'
  sans: string;
}

export const LABELS: Record<MoodKey, string> = {
  sad: "Sad", anger: "Anger", romantic: "Romantic", happy: "Happy", nostalgic: "Nostalgic", excited: "Excited", calm: "Calm", unspecified: "Unspecified",
};

type TextOpts = { font: string; size?: number; weight?: number; color?: string; align?: CanvasTextAlign; ls?: number; base?: CanvasTextBaseline };
function text(c: CanvasRenderingContext2D, s: string, x: number, y: number, { font, size = 14, weight = 400, color = "#111", align = "left", ls = 0, base = "alphabetic" }: TextOpts) {
  c.font = `${weight} ${size}px ${font}`;
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = base;
  const cl = c as CanvasRenderingContext2D & { letterSpacing?: string };
  if ("letterSpacing" in cl) cl.letterSpacing = `${ls}px`;
  c.fillText(s, x, y);
  if ("letterSpacing" in cl) cl.letterSpacing = "0px";
}
function rrect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}
/** Shrink a title until it fits `maxW` (long titles, Korean titles). */
function fitSize(c: CanvasRenderingContext2D, s: string, font: string, weight: number, size: number, maxW: number, ls: number) {
  let z = size;
  for (; z > size * 0.45; z -= 2) {
    c.font = `${weight} ${z}px ${font}`;
    if (c.measureText(s).width + ls * s.length <= maxW) break;
  }
  return z;
}

function legend(c: CanvasRenderingContext2D, mix: { key: MoodKey; share: number }[], x: number, y: number, size: number, color: string, gap: number, fonts: FrameFonts) {
  let cx = x;
  for (const m of mix) {
    const s = `${LABELS[m.key]} ${Math.round(m.share * 100)}%`;
    c.font = `500 ${size}px ${fonts.mono}`;
    const w = c.measureText(s).width;
    c.fillStyle = core(m.key, 4);
    c.beginPath();
    c.arc(cx + size * 0.45, y - size * 0.33, size * 0.38, 0, 7);
    c.fill();
    text(c, s, cx + size * 1.2, y, { font: fonts.mono, size, weight: 500, color });
    cx += w + size * 1.2 + gap;
  }
}
function mixBar(c: CanvasRenderingContext2D, mix: { key: MoodKey; share: number }[], x: number, y: number, w: number, h: number) {
  let cx = x;
  c.save();
  rrect(c, x, y, w, h, h / 2);
  c.clip();
  for (const m of mix) {
    c.fillStyle = core(m.key, 4);
    c.fillRect(cx, y, w * m.share, h);
    cx += w * m.share;
  }
  c.restore();
}

export type AlbumFrame = "cover" | "card" | "banner";

/** Cover 2048², share card 1080×1920, banner 1920×1080 — layouts from HANDOFF §3-2. */
export function renderAlbumFrame(
  frame: AlbumFrame,
  data: AlbumFrameData,
  {
    theme, layers, grain, fonts, artFor,
  }: {
    theme: ThemeName;
    layers: (k: MoodKey, d: Depth) => Drawable;
    grain: CanvasImageSource | null;
    fonts: FrameFonts;
    /** optional cache: the art depends only on mix, theme and size — not on the title */
    artFor?: (w: number, h: number, render: () => HTMLCanvasElement) => HTMLCanvasElement;
  },
) {
  const T = P.themes[theme];
  const [W, H] = P.album.frames[frame];
  const cv = makeCanvas(W, H);
  const c = ctx2d(cv);
  const { shares } = planAlbum(data.mix);
  const art = (w: number, h: number) => {
    const render = () => renderAlbumArt(data.mix, { w, h, theme, layers, grain });
    return artFor ? artFor(w, h, render) : render();
  };
  const ink = T.text;
  const inkMuted = theme === "day" ? "rgba(17,17,17,0.6)" : "rgba(255,246,239,0.64)";
  const eyebrow = data.eyebrow ?? "SOUNDSCAPE · MEMORY";
  const meta = `${data.songs} ${data.songs === 1 ? "song" : "songs"} · ${data.places} ${data.places === 1 ? "place" : "places"}`;
  if (frame === "cover") {
    c.drawImage(art(W, H), 0, 0);
    drawScrim(c, { y: H * 0.55, w: W, h: H * 0.45, theme });
    const m = 120;
    text(c, eyebrow, m, m + 20, { font: fonts.mono, size: 30, color: inkMuted, ls: 4 });
    text(c, data.range, W - m, m + 20, { font: fonts.mono, size: 30, color: inkMuted, align: "right" });
    const z = fitSize(c, data.title, fonts.mono, 700, 120, W - m * 2, -4);
    text(c, data.title, m, H - m - 96, { font: fonts.mono, size: z, weight: 700, color: ink, ls: -4 * (z / 120) });
    text(c, meta, m, H - m, { font: fonts.sans, size: 44, color: inkMuted });
  } else if (frame === "card") {
    c.fillStyle = T.bg;
    c.fillRect(0, 0, W, H);
    const m = 72;
    const A = W - m * 2;
    c.save();
    rrect(c, m, 160, A, A, 48);
    c.clip();
    c.drawImage(art(A, A), m, 160);
    c.restore();
    text(c, eyebrow, m, 112, { font: fonts.mono, size: 24, color: T.muted, ls: 3 });
    const y0 = 160 + A + 120;
    const z = fitSize(c, data.title, fonts.mono, 700, 76, A, -2.5);
    text(c, data.title, m, y0, { font: fonts.mono, size: z, weight: 700, color: T.text, ls: -2.5 * (z / 76) });
    text(c, `${data.range} · ${meta}`, m, y0 + 64, { font: fonts.sans, size: 32, color: T.muted });
    mixBar(c, shares, m, y0 + 130, A, 16);
    legend(c, shares, m, y0 + 210, 28, T.text, 40, fonts);
    text(c, "soundscape.", m, H - 72, { font: fonts.mono, size: 30, weight: 700, color: T.text });
    text(c, "Every place has a soundtrack.", W - m, H - 72, { font: fonts.sans, size: 26, color: T.muted, align: "right" });
  } else {
    c.drawImage(art(W, H), 0, 0);
    drawScrim(c, { y: H * 0.45, w: W, h: H * 0.55, theme });
    const m = 96;
    text(c, eyebrow === "SOUNDSCAPE · MEMORY" ? "SOUNDSCAPE · MEMORY ALBUM" : eyebrow, m, m + 12, { font: fonts.mono, size: 22, color: inkMuted, ls: 3 });
    const z = fitSize(c, data.title, fonts.mono, 700, 96, W - m * 2, -3);
    text(c, data.title, m, H - m - 120, { font: fonts.mono, size: z, weight: 700, color: ink, ls: -3 * (z / 96) });
    text(c, `${data.range} · ${meta}`, m, H - m - 54, { font: fonts.sans, size: 32, color: inkMuted });
    legend(c, shares, m, H - m, 24, ink, 32, fonts);
  }
  return cv;
}

/* ---------- review sheet (reference/example/generator.js → review()) ---------- */

export function renderReviewSheet(
  theme: ThemeName,
  { orb, fonts }: { orb: (k: MoodKey, d: Depth, css: number, dpr: number) => CanvasImageSource; fonts: FrameFonts },
) {
  const T = P.themes[theme];
  const dpr = 2;
  const colW = 256 + 24 + 64 + 40;
  const W = 180 + colW * 4 + 20;
  const H = 110 + 7 * 300;
  const cv = makeCanvas(W * dpr, H * dpr);
  const c = ctx2d(cv);
  c.scale(dpr, dpr);
  c.fillStyle = T.bg;
  c.fillRect(0, 0, W, H);
  text(c, `ORB REVIEW · ${theme.toUpperCase()} ${T.bg} · 256px + 64px · @2x`, 32, 44, { font: fonts.mono, size: 12, color: T.muted, ls: 1.4 });
  ([1, 2, 3, 4] as Depth[]).forEach((d, i) =>
    text(c, `DEPTH ${d}${d === 1 ? " · light" : d === 4 ? " · deep" : ""}`, 180 + i * colW, 84, { font: fonts.mono, size: 12, weight: 700, color: T.text, ls: 1 }),
  );
  (["sad", "anger", "romantic", "happy", "nostalgic", "excited", "unspecified"] as MoodKey[]).forEach((e, r) => {
    const y = 110 + r * 300;
    text(c, LABELS[e], 32, y + 128, { font: fonts.mono, size: 18, weight: 700, color: T.text });
    ([1, 2, 3, 4] as Depth[]).forEach((d, i) => {
      const x = 180 + i * colW;
      c.drawImage(orb(e, d, 256, dpr), x, y, 256, 256);
      c.drawImage(orb(e, d, 64, dpr), x + 256 + 24, y + 96, 64, 64);
      text(c, core(e, d), x + 256 + 24, y + 186, { font: fonts.mono, size: 11, color: T.muted });
    });
  });
  return cv;
}
