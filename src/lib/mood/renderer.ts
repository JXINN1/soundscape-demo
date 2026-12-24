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
  /** share card edition (1080×1920). Without it the card keeps the original layout. */
  template?: CardTemplate;
  /** 3–5 featured songs for the share card */
  tracks?: CardTrack[];
  /** memories in the album (stats line) */
  memories?: number;
  /** Memory Edition only — present ONLY when the person chose to include photos */
  photo?: Drawable | null;
  /** Memory Edition only — a private note, present ONLY when the person chose to include notes */
  quote?: string | null;
  /** Soundscape Wrapped year card (1080×1920) — drawn instead of an edition when present */
  wrapped?: WrappedCardData;
}

export interface WrappedCardData {
  year: number;
  persona: string;
  memories: number;
  songs: number;
  places: number;
  topFeeling: { key: MoodKey; share: number } | null;
  topSong: { title: string; artist: string } | null;
  topPlace: string | null;
  /** 12 months: memories and the month's main feeling */
  months: { count: number; key: MoodKey | null }[];
  community: { drops: number; points: number; rank: number | null } | null;
}

export type CardTemplate = "mood" | "vinyl" | "memory";
export const CARD_TEMPLATES: { id: CardTemplate; label: string; blurb: string }[] = [
  { id: "mood", label: "Mood Edition", blurb: "Expressive emotional gradients" },
  { id: "vinyl", label: "Vinyl Edition", blurb: "Record sleeve and numbered sides" },
  { id: "memory", label: "Memory Edition", blurb: "Editorial photo and memory" },
];

export interface CardTrack {
  title: string;
  artist: string;
  key: MoodKey;
  place: string | null;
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
/** One-line legend that stops before the edge and notes how many feelings are left ("+2"). */
function legendFit(c: CanvasRenderingContext2D, mix: { key: MoodKey; share: number }[], x: number, y: number, size: number, color: string, gap: number, fonts: FrameFonts, maxW: number) {
  c.font = `500 ${size}px ${fonts.mono}`;
  const widths = mix.map((m) => c.measureText(`${LABELS[m.key]} ${Math.round(m.share * 100)}%`).width + size * 1.2 + gap);
  const more = (n: number) => c.measureText(`+${n}`).width;
  let used = 0;
  let k = 0;
  while (k < mix.length && used + widths[k] - (k === mix.length - 1 ? gap : 0) + (k < mix.length - 1 ? more(mix.length - k - 1) : 0) <= maxW) used += widths[k++];
  legend(c, mix.slice(0, k), x, y, size, color, gap, fonts);
  if (k < mix.length) text(c, `+${mix.length - k}`, x + used, y, { font: fonts.mono, size, weight: 500, color });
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
  } else if (frame === "card" && data.wrapped) {
    drawWrappedCard(c, W, H, data.wrapped, { theme, fonts, art });
  } else if (frame === "card" && data.template) {
    drawCardEdition(c, W, H, data, { theme, fonts, art, shares });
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

/* ---------- Soundscape Wrapped year card, 1080 × 1920 ---------- */

function drawWrappedCard(
  c: CanvasRenderingContext2D, W: number, H: number, w: WrappedCardData,
  { theme, fonts, art }: { theme: ThemeName; fonts: FrameFonts; art: (w: number, h: number) => HTMLCanvasElement },
) {
  const T = P.themes[theme];
  const day = theme === "day";
  const ink = T.text;
  const muted = day ? "rgba(17,17,17,0.6)" : "rgba(255,246,239,0.64)";
  const hair = day ? "rgba(17,17,17,0.14)" : "rgba(255,246,239,0.16)";
  const m = 72;
  const A = W - m * 2;
  c.drawImage(art(W, H), 0, 0);
  const g = c.createLinearGradient(0, H * 0.22, 0, H);
  g.addColorStop(0, rgba(T.bg, 0));
  g.addColorStop(0.3, rgba(T.bg, day ? 0.58 : 0.64));
  g.addColorStop(0.6, rgba(T.bg, day ? 0.9 : 0.92));
  g.addColorStop(1, rgba(T.bg, 0.97));
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);

  text(c, "SOUNDSCAPE · WRAPPED", m, 112, { font: fonts.mono, size: 24, weight: 500, color: muted, ls: 4 });
  text(c, String(w.year), W - m, 112, { font: fonts.mono, size: 24, weight: 600, color: muted, align: "right" });
  text(c, "My", m, 420, { font: fonts.mono, size: 120, weight: 700, color: ink, ls: -4 });
  text(c, String(w.year), m, 620, { font: fonts.mono, size: 200, weight: 700, color: ink, ls: -8 });
  const p = wrapFit(c, w.persona, fonts.sans, 700, 58, A, 2, -1);
  p.lines.forEach((l, i) => text(c, l, m, 730 + i * p.size * 1.12, { font: fonts.sans, size: p.size, weight: 700, color: ink, ls: -1 }));

  const y0 = 730 + p.lines.length * p.size * 1.12 + 40;
  statBlock(c, [[w.memories, w.memories === 1 ? "memory" : "memories"], [w.songs, w.songs === 1 ? "song" : "songs"], [w.places, w.places === 1 ? "place" : "places"]], m, y0 + 70, A, fonts, ink, muted);

  // three "top" rows
  const rows: [string, string, string | null, MoodKey | null][] = [
    ["TOP FEELING", w.topFeeling ? `${LABELS[w.topFeeling.key]} · ${Math.round(w.topFeeling.share * 100)}%` : "—", null, w.topFeeling?.key ?? null],
    ["TOP SONG", w.topSong?.title ?? "—", w.topSong?.artist ?? null, null],
    ["TOP PLACE", w.topPlace ?? "—", null, null],
  ];
  let y = y0 + 240;
  for (const [label, value, sub, key] of rows) {
    c.fillStyle = hair;
    c.fillRect(m, y - 46, A, 2);
    text(c, label, m, y, { font: fonts.mono, size: 22, weight: 600, color: muted, ls: 3 });
    if (key) dot(c, m + 300, y - 9, 12, core(key, 4));
    text(c, clip1(c, value, fonts.sans, 700, 40, A - 330), m + (key ? 326 : 300), y + 4, { font: fonts.sans, size: 40, weight: 700, color: ink });
    if (sub) text(c, clip1(c, sub, fonts.sans, 400, 28, A - 300), m + 300, y + 46, { font: fonts.sans, size: 28, color: muted });
    y += sub ? 132 : 104;
  }

  // the year by month
  const cy = y + 30;
  text(c, "THE YEAR, MONTH BY MONTH", m, cy, { font: fonts.mono, size: 22, weight: 600, color: muted, ls: 3 });
  const max = Math.max(1, ...w.months.map((x) => x.count));
  const bw = A / 12;
  const bh = 150;
  w.months.forEach((x, i) => {
    const h = x.count ? Math.max(12, (x.count / max) * bh) : 4;
    const bx = m + i * bw + bw * 0.18;
    c.fillStyle = x.count ? core(x.key ?? "unspecified", 4) : hair;
    rrect(c, bx, cy + 40 + bh - h, bw * 0.64, h, Math.min(10, bw * 0.3));
    c.fill();
    text(c, "JFMAMJJASOND"[i], bx + bw * 0.32, cy + 40 + bh + 38, { font: fonts.mono, size: 22, weight: 500, color: muted, align: "center" });
  });

  if (w.community && (w.community.drops > 0 || w.community.points > 0)) {
    const bits = [`${w.community.drops} ${w.community.drops === 1 ? "Drop" : "Drops"} left`, `${w.community.points} ${w.community.points === 1 ? "listener" : "listeners"} kept my songs`];
    if (w.community.rank) bits.push(`#${w.community.rank} contributor`);
    text(c, clip1(c, bits.join(" · "), fonts.sans, 600, 30, A), m, H - 150, { font: fonts.sans, size: 30, weight: 600, color: ink });
  }
  text(c, "soundscape.", m, H - 72, { font: fonts.mono, size: 32, weight: 700, color: ink });
  text(c, "Every place has a soundtrack.", W - m, H - 72, { font: fonts.sans, size: 26, color: muted, align: "right" });
}

/* ---------- share card editions (Mood / Vinyl / Memory), 1080 × 1920 ---------- */

/** Wrap `s` into at most `maxLines` lines at `size`, shrinking until it fits `maxW`. */
function wrapFit(c: CanvasRenderingContext2D, s: string, font: string, weight: number, size: number, maxW: number, maxLines: number, ls = 0) {
  const words = s.split(/\s+/).filter(Boolean);
  for (let z = size; z >= size * 0.4; z -= 2) {
    c.font = `${weight} ${z}px ${font}`;
    const width = (t: string) => c.measureText(t).width + Math.abs(ls * (z / size)) * t.length;
    const lines: string[] = [];
    let cur = "";
    let ok = true;
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (width(t) <= maxW) cur = t;
      else {
        if (!cur || width(w) > maxW) { ok = false; break; }
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    if (ok && lines.length <= maxLines) return { lines, size: z };
  }
  // last resort: hard-truncate one line
  return { lines: [s.slice(0, 28) + (s.length > 28 ? "…" : "")], size: size * 0.4 };
}

function clip1(c: CanvasRenderingContext2D, s: string, font: string, weight: number, size: number, maxW: number) {
  c.font = `${weight} ${size}px ${font}`;
  if (c.measureText(s).width <= maxW) return s;
  let t = s;
  while (t.length > 1 && c.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

function dot(c: CanvasRenderingContext2D, x: number, y: number, r: number, color: string) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}

/** cover-fit a photo into a rect */
function drawCover(c: CanvasRenderingContext2D, img: Drawable, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / img.width, h / img.height);
  const iw = img.width * s;
  const ih = img.height * s;
  c.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
}

function statBlock(c: CanvasRenderingContext2D, items: [number, string][], x: number, y: number, w: number, fonts: FrameFonts, ink: string, muted: string, big = 76) {
  const col = w / items.length;
  items.forEach(([n, label], i) => {
    text(c, String(n), x + i * col, y, { font: fonts.mono, size: big, weight: 700, color: ink, ls: -2 });
    text(c, label.toUpperCase(), x + i * col, y + 44, { font: fonts.mono, size: 22, weight: 500, color: muted, ls: 3 });
  });
}

function drawCardEdition(
  c: CanvasRenderingContext2D, W: number, H: number, data: AlbumFrameData,
  { theme, fonts, art, shares }: { theme: ThemeName; fonts: FrameFonts; art: (w: number, h: number) => HTMLCanvasElement; shares: { key: MoodKey; share: number }[] },
) {
  const T = P.themes[theme];
  const day = theme === "day";
  const dominant = shares[0]?.key ?? "unspecified";
  const accent = core(dominant, day ? 4 : 3);
  const ink = T.text;
  const muted = day ? "rgba(17,17,17,0.58)" : "rgba(255,246,239,0.62)";
  const hair = day ? "rgba(17,17,17,0.12)" : "rgba(255,246,239,0.14)";
  const tracks = (data.tracks ?? []).slice(0, 5);
  // the art uses the top three feelings; the stats, bar and legend show the album's real distribution
  const dist = data.mix.filter((s) => s.share > 0);
  const feelings = dist.filter((s) => s.key !== "unspecified").length;
  const m = 72;
  const A = W - m * 2;
  const stats: [number, string][] = [[data.songs, data.songs === 1 ? "song" : "songs"], [data.places, data.places === 1 ? "place" : "places"], [feelings || dist.length, (feelings || dist.length) === 1 ? "feeling" : "feelings"]];

  if (data.template === "mood") {
    // full-bleed feeling gradient, readable lower half
    c.drawImage(art(W, H), 0, 0);
    const g = c.createLinearGradient(0, H * 0.34, 0, H);
    g.addColorStop(0, rgba(T.bg, 0));
    g.addColorStop(0.28, rgba(T.bg, day ? 0.62 : 0.66));
    g.addColorStop(0.55, rgba(T.bg, day ? 0.9 : 0.92));
    g.addColorStop(1, rgba(T.bg, 0.96));
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    text(c, "SOUNDSCAPE · MEMORY", m, 112, { font: fonts.mono, size: 24, weight: 500, color: muted, ls: 4 });
    text(c, data.range, W - m, 112, { font: fonts.mono, size: 24, weight: 500, color: muted, align: "right" });
    const t = wrapFit(c, data.title, fonts.mono, 700, 128, A, 2, -4);
    const ty = 700 - (t.lines.length - 1) * t.size * 0.98;
    t.lines.forEach((l, i) => text(c, l, m, ty + i * t.size * 0.98, { font: fonts.mono, size: t.size, weight: 700, color: ink, ls: -4 * (t.size / 128) }));
    statBlock(c, stats, m, 860, A, fonts, ink, muted);
    mixBar(c, dist, m, 960, A, 22);
    legendFit(c, dist, m, 1036, 26, ink, 32, fonts, A);
    if (tracks.length) {
      text(c, "FEATURED TRACKS", m, 1146, { font: fonts.mono, size: 22, weight: 600, color: muted, ls: 4 });
      const rowH = Math.min(118, 560 / tracks.length);
      tracks.forEach((tr, i) => {
        const y = 1196 + i * rowH;
        c.fillStyle = hair;
        c.fillRect(m, y - 22, A, 2);
        text(c, String(i + 1).padStart(2, "0"), m, y + 30, { font: fonts.mono, size: 30, weight: 600, color: core(tr.key, 4) });
        text(c, clip1(c, tr.title, fonts.sans, 700, 36, A - 330), m + 76, y + 22, { font: fonts.sans, size: 36, weight: 700, color: ink });
        text(c, clip1(c, tr.artist, fonts.sans, 400, 27, A - 330), m + 76, y + 62, { font: fonts.sans, size: 27, color: muted });
        dot(c, W - m - 206, y + 13, 10, core(tr.key, 4));
        text(c, clip1(c, LABELS[tr.key], fonts.mono, 500, 24, 180), W - m - 186, y + 22, { font: fonts.mono, size: 24, weight: 500, color: ink });
        if (tr.place) text(c, clip1(c, tr.place, fonts.sans, 400, 22, 206), W - m, y + 60, { font: fonts.sans, size: 22, color: muted, align: "right" });
      });
    }
    text(c, "soundscape.", m, H - 72, { font: fonts.mono, size: 32, weight: 700, color: ink });
    text(c, "Every place has a soundtrack.", W - m, H - 72, { font: fonts.sans, size: 26, color: muted, align: "right" });
    return;
  }

  if (data.template === "vinyl") {
    c.fillStyle = day ? mixHex(T.bg, core(dominant, 1), 0.32) : mixHex(T.bg, core(dominant, 4), 0.14);
    c.fillRect(0, 0, W, H);
    const S = 760;
    const sx = m;
    const sy = 168;
    // the record, sliding out of the sleeve to the right
    const rx = sx + S * 0.72;
    const ry = sy + S / 2;
    const R = S * 0.47;
    c.save();
    c.shadowColor = "rgba(0,0,0,0.35)";
    c.shadowBlur = 40;
    dot(c, rx, ry, R, "#121212");
    c.restore();
    c.strokeStyle = "rgba(255,255,255,0.07)";
    c.lineWidth = 2;
    for (let r = R * 0.38; r < R * 0.98; r += 9) {
      c.beginPath();
      c.arc(rx, ry, r, 0, Math.PI * 2);
      c.stroke();
    }
    const sheen = c.createLinearGradient(rx - R, ry - R, rx + R, ry + R);
    sheen.addColorStop(0.35, "rgba(255,255,255,0)");
    sheen.addColorStop(0.5, "rgba(255,255,255,0.09)");
    sheen.addColorStop(0.65, "rgba(255,255,255,0)");
    c.fillStyle = sheen;
    c.beginPath();
    c.arc(rx, ry, R, 0, Math.PI * 2);
    c.fill();
    // centre label in the album's colours
    c.save();
    c.beginPath();
    c.arc(rx, ry, R * 0.33, 0, Math.PI * 2);
    c.clip();
    c.drawImage(art(Math.round(R * 0.66), Math.round(R * 0.66)), rx - R * 0.33, ry - R * 0.33);
    c.restore();
    dot(c, rx, ry, 9, "#121212");
    // the sleeve
    c.save();
    c.shadowColor = "rgba(0,0,0,0.28)";
    c.shadowBlur = 36;
    c.shadowOffsetY = 14;
    c.fillStyle = T.bg;
    c.fillRect(sx, sy, S, S);
    c.restore();
    c.drawImage(art(S, S), sx, sy);
    c.fillStyle = "rgba(255,255,255,0.06)";
    c.fillRect(sx, sy, 6, S);
    text(c, "SOUNDSCAPE RECORDS", sx + 40, sy + 64, { font: fonts.mono, size: 22, weight: 600, color: rgba(T.text, day ? 0.62 : 0.7), ls: 4 });
    text(c, `SSC-${data.range.replace(/[^0-9]/g, "").slice(0, 6) || "0000"}`, sx + S - 40, sy + 64, { font: fonts.mono, size: 22, weight: 600, color: rgba(T.text, day ? 0.62 : 0.7), align: "right" });
    // title block
    const t = wrapFit(c, data.title, fonts.mono, 700, 96, A, 2, -3);
    const y0 = sy + S + 140;
    t.lines.forEach((l, i) => text(c, l, m, y0 + i * t.size, { font: fonts.mono, size: t.size, weight: 700, color: ink, ls: -3 * (t.size / 96) }));
    const yMeta = y0 + (t.lines.length - 1) * t.size + 58;
    text(c, `${data.range} · ${stats.map(([n, l]) => `${n} ${l}`).join(" · ")}`, m, yMeta, { font: fonts.mono, size: 26, weight: 500, color: muted });
    mixBar(c, dist, m, yMeta + 36, A, 10);
    // back-of-sleeve tracklist: side A / side B
    let y = yMeta + 116;
    const sides = [tracks.slice(0, Math.ceil(tracks.length / 2)), tracks.slice(Math.ceil(tracks.length / 2))];
    sides.forEach((side, si) => {
      if (!side.length) return;
      text(c, `SIDE ${si ? "B" : "A"}`, m, y, { font: fonts.mono, size: 22, weight: 700, color: accent, ls: 4 });
      y += 22;
      side.forEach((tr, i) => {
        y += 58;
        text(c, `${si ? "B" : "A"}${i + 1}`, m, y, { font: fonts.mono, size: 28, weight: 700, color: muted });
        text(c, clip1(c, `${tr.title} — ${tr.artist}`, fonts.sans, 600, 32, A - 270), m + 84, y, { font: fonts.sans, size: 32, weight: 600, color: ink });
        dot(c, W - m - 160, y - 10, 9, core(tr.key, 4));
        text(c, LABELS[tr.key], W - m - 140, y, { font: fonts.mono, size: 22, weight: 500, color: muted });
      });
      y += 54;
    });
    c.fillStyle = hair;
    c.fillRect(m, H - 132, A, 2);
    text(c, "soundscape.", m, H - 72, { font: fonts.mono, size: 32, weight: 700, color: ink });
    text(c, `MEMORY PRESSING · ${data.songs} ${data.songs === 1 ? "SONG" : "SONGS"}`, W - m, H - 74, { font: fonts.mono, size: 22, weight: 500, color: muted, align: "right", ls: 2 });
    return;
  }

  // memory: editorial photo / art frame, a quote, captions
  c.fillStyle = T.bg;
  c.fillRect(0, 0, W, H);
  text(c, "SOUNDSCAPE · MEMORY", m, 112, { font: fonts.mono, size: 24, weight: 500, color: muted, ls: 4 });
  text(c, data.range, W - m, 112, { font: fonts.mono, size: 24, weight: 500, color: muted, align: "right" });
  const fx = m;
  const fy = 160;
  const fw = A;
  const fh = 860;
  c.save();
  rrect(c, fx, fy, fw, fh, 28);
  c.clip();
  if (data.photo) {
    drawCover(c, data.photo, fx, fy, fw, fh);
    const g = c.createLinearGradient(0, fy + fh * 0.55, 0, fy + fh);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0.45)");
    c.fillStyle = g;
    c.fillRect(fx, fy, fw, fh);
  } else {
    c.drawImage(art(fw, fh), fx, fy);
  }
  c.restore();
  // a small mood "stamp" overlapping the frame
  const st = 196;
  c.save();
  c.beginPath();
  c.arc(fx + fw - st / 2 - 36, fy + fh, st / 2, 0, Math.PI * 2);
  c.fillStyle = T.bg;
  c.fill();
  c.beginPath();
  c.arc(fx + fw - st / 2 - 36, fy + fh, st / 2 - 10, 0, Math.PI * 2);
  c.clip();
  c.drawImage(art(st, st), fx + fw - st - 36, fy + fh - st / 2);
  c.restore();
  // quote: the person's own note only when they chose to include notes; otherwise the song itself
  const lead = tracks[0];
  const quote = data.quote?.trim() ? `“${data.quote.trim()}”` : lead ? `“${lead.title}”${lead.place ? ` at ${lead.place}` : ""}` : "";
  let y = fy + fh + 150;
  if (quote) {
    const q = wrapFit(c, quote, fonts.sans, 600, 52, A - 40, 3);
    q.lines.forEach((l, i) => text(c, l, m, y + i * q.size * 1.18, { font: fonts.sans, size: q.size, weight: 600, color: ink }));
    y += (q.lines.length - 1) * q.size * 1.18 + 96;
  }
  const t = wrapFit(c, data.title, fonts.mono, 700, 64, A, 1, -2);
  text(c, t.lines[0], m, y, { font: fonts.mono, size: t.size, weight: 700, color: ink, ls: -2 });
  text(c, stats.map(([n, l]) => `${n} ${l}`).join(" · "), m, y + 50, { font: fonts.mono, size: 24, weight: 500, color: muted });
  mixBar(c, dist, m, y + 82, A, 10);
  y += 160;
  tracks.slice(0, 3).forEach((tr, i) => {
    text(c, String(i + 1).padStart(2, "0"), m, y + i * 62, { font: fonts.mono, size: 24, weight: 600, color: core(tr.key, 4) });
    text(c, clip1(c, `${tr.title} — ${tr.artist}${tr.place ? ` · ${tr.place}` : ""}`, fonts.sans, 400, 28, A - 70), m + 62, y + i * 62, { font: fonts.sans, size: 28, color: ink });
  });
  text(c, "soundscape.", m, H - 72, { font: fonts.mono, size: 32, weight: 700, color: ink });
  text(c, "Every place has a soundtrack.", W - m, H - 72, { font: fonts.sans, size: 26, color: muted, align: "right" });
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
