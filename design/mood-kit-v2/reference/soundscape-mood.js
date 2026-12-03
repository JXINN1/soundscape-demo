/**
 * Soundscape mood layer — reference renderer (Canvas 2D, no dependencies).
 *
 * Every PNG in review/, map/ and album/ was produced by this file running in Chrome,
 * so using it as-is (or porting it 1:1) reproduces those images.
 *
 *   import * as Mood from './soundscape-mood.js';
 *   const palette = await (await fetch('/mood/tokens/palette.json')).json();
 *   const grain   = await Mood.loadImage('/mood/grain/grain-512.png');
 *   const layer   = await Mood.loadImage(`/mood/orbs/${emotion}-${depth}.png`);
 *   const canvas  = Mood.renderOrb(layer, { cssSize: 56, dpr: devicePixelRatio, emotion, palette, grain });
 */

export const EMOTIONS = ['sad', 'anger', 'romantic', 'happy', 'nostalgic', 'excited', 'unspecified'];

export function loadImage(src) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.onload = () => res(im);
    im.onerror = rej;
    im.src = src;
  });
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------- colour helpers ---------- */
export function hexToRgb(h) { h = h.replace('#', ''); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); }
export function rgba(hex, a) { const [r, g, b] = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; }
export function mixHex(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('');
}
export const core = (palette, emotion, depth) => palette.emotions[emotion].depths[String(depth)].core;

/* ---------- data rules ---------- */
/** Dominant emotion of a list of {emotion, createdAt}. Unspecified only wins when nothing else exists; ties → most recent. */
export function dominantEmotion(songs) {
  if (!songs.length) return null;
  const count = {}, latest = {};
  for (const s of songs) {
    count[s.emotion] = (count[s.emotion] || 0) + 1;
    latest[s.emotion] = Math.max(latest[s.emotion] || 0, s.createdAt);
  }
  const named = Object.keys(count).filter(e => e !== 'unspecified');
  const pool = named.length ? named : ['unspecified'];
  return pool.sort((a, b) => count[b] - count[a] || latest[b] - latest[a])[0];
}

/** Depth 1–4 from the dominant emotion's song count and share (palette.depthRule). */
export function depthFor(count, share, palette) {
  const r = palette.depthRule;
  let d = 1;
  for (const step of r.byCount) if (count >= step.min) d = step.depth;
  if (share < r.lowShare.below) d = Math.max(r.lowShare.floor, d - r.lowShare.minus);
  return d;
}

/* ---------- orb ---------- */
/**
 * Draw `src` (any image/canvas, drawn to fill a px×px square) with a progressive vertical blur:
 * sigma 0 at `y0` growing linearly to `sigmaMax` at `y1`. Uses N pre-blurred copies blended with
 * triangular vertical weights (they sum to 1, so 'lighter' accumulation is exact).
 */
function progressiveBlur(src, px, y0, y1, sigmaMax, levels = 6) {
  const out = makeCanvas(px, px);
  const o = out.getContext('2d');
  if (sigmaMax < 0.35) { o.drawImage(src, 0, 0, px, px); return out; }
  const tY = k => y0 + (k / (levels - 1)) * (y1 - y0);
  for (let k = 0; k < levels; k++) {
    const t = makeCanvas(px, px), c = t.getContext('2d');
    const s = sigmaMax * k / (levels - 1);
    if (s > 0.01) c.filter = `blur(${s}px)`;
    c.drawImage(src, 0, 0, px, px);
    c.filter = 'none';
    // weight mask
    c.globalCompositeOperation = 'destination-in';
    const g = c.createLinearGradient(0, 0, 0, px);
    const stop = (y, a) => g.addColorStop(clamp(y / px, 0, 1), `rgba(0,0,0,${a})`);
    if (k === 0) { stop(0, 1); stop(tY(0), 1); stop(tY(1), 0); stop(px, 0); }
    else if (k === levels - 1) { stop(0, 0); stop(tY(k - 1), 0); stop(tY(k), 1); stop(px, 1); }
    else { stop(0, 0); stop(tY(k - 1), 0); stop(tY(k), 1); stop(tY(k + 1), 0); stop(px, 0); }
    c.fillStyle = g;
    c.fillRect(0, 0, px, px);
    o.globalCompositeOperation = 'lighter';
    o.drawImage(t, 0, 0);
  }
  return out;
}

function applyGrain(canvas, grain, opacity, mode = 'source-atop') {
  if (!grain || opacity <= 0) return canvas;
  const c = canvas.getContext('2d');
  c.save();
  c.globalCompositeOperation = mode;
  c.globalAlpha = opacity;
  c.fillStyle = c.createPattern(grain, 'repeat'); // 1 texture px = 1 canvas (device) px
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.restore();
  return canvas;
}

/**
 * Render one orb pin / cover.
 * @param layer   colour layer image (orbs/{emotion}-{depth}.png, 2048², body = 87%)
 * @param opts    { cssSize, dpr=1, emotion, palette, grain }
 * @returns canvas of cssSize*dpr device px (display it at cssSize CSS px)
 */
export function renderOrb(layer, { cssSize, dpr = 1, emotion, palette, grain }) {
  const spec = palette.orb;
  const px = Math.round(cssSize * dpr);
  const D = px * spec.bodyRatio;
  const top = (px - D) / 2;
  const pct = spec.edgeBlur.radiusPctOfDiameter[emotion] ?? spec.edgeBlur.radiusPctOfDiameter.default;
  const sigma = Math.max(spec.edgeBlur.minSigmaPx * dpr, (pct * D) / 2);
  // pre-scale the 2048 layer once (better quality than letting each blur pass resample)
  const base = makeCanvas(px, px);
  const bc = base.getContext('2d');
  bc.imageSmoothingQuality = 'high';
  bc.drawImage(layer, 0, 0, px, px);
  const out = progressiveBlur(base, px, top, top + D, sigma, spec.edgeBlur.levels);
  const op = spec.grain.opacity * clamp(cssSize / 96, 0.6, 1);
  return applyGrain(out, grain, op);
}

/* ---------- map zones (far zoom) ---------- */
/**
 * @param ctx    target 2D context (map overlay canvas, device px)
 * @param zones  [{ x, y (CSS px), songCount, emotion, depth }]
 * @param opts   { theme:'day'|'night', palette, grain, dpr=1, opacity=1 }  opacity = zoom crossfade
 */
export function drawZones(ctx, zones, { theme, palette, grain, dpr = 1, opacity = 1 }) {
  const Z = palette.zones;
  const W = ctx.canvas.width, H = ctx.canvas.height;
  const layer = makeCanvas(W, H), l = layer.getContext('2d');
  const radius = n => clamp(36 + 10 * Math.sqrt(n), 44, 110) * dpr;
  const sorted = [...zones].sort((a, b) => radius(b.songCount) - radius(a.songCount));
  let maxR = 0;
  for (const z of sorted) {
    const r = radius(z.songCount); maxR = Math.max(maxR, r);
    const x = z.x * dpr, y = z.y * dpr;
    const g = l.createRadialGradient(x, y, 0, x, y, r);
    for (const s of Z.gradient) {
      const d = s.color === 'core(depth)' ? z.depth : s.color.startsWith('core(max') ? Math.max(z.depth - 1, 1) : 1;
      g.addColorStop(s.at, rgba(core(palette, z.emotion, d), s.alpha));
    }
    l.fillStyle = g;
    l.beginPath(); l.arc(x, y, r, 0, Math.PI * 2); l.fill();
  }
  // soften the whole layer, then grain only where there is colour
  const soft = makeCanvas(W, H), s = soft.getContext('2d');
  s.filter = `blur(${(maxR || 100 * dpr) * 0.18 / 2}px)`;
  s.drawImage(layer, 0, 0);
  s.filter = 'none';
  applyGrain(soft, grain, Z.layer.grainOpacity);
  ctx.save();
  ctx.globalCompositeOperation = Z.layer.composite[theme];
  ctx.globalAlpha = Z.layer.maxLayerOpacity[theme] * opacity;
  ctx.drawImage(soft, 0, 0);
  ctx.restore();
}

/** Zoom crossfade values from the visible map width in km (palette.zoom). */
export function zoomState(visibleKm) {
  const lerp = (a, b, t) => a + (b - a) * clamp(t, 0, 1);
  let zones;
  if (visibleKm >= 3.0) zones = 1;
  else if (visibleKm >= 2.2) zones = lerp(0.35, 1, (visibleKm - 2.2) / 0.8);
  else zones = lerp(0, 0.35, (visibleKm - 0.8) / 1.4);
  const pins = visibleKm >= 2.6 ? 0 : visibleKm <= 2.2 ? 1 : (2.6 - visibleKm) / 0.4;
  const mode = visibleKm > 3.0 ? 'far' : visibleKm >= 0.8 ? 'mid' : 'near';
  return { zones, pins, mode };
}

/* ---------- album art (B: blobs) ---------- */
/**
 * @param mix     [{ emotion, share }]  shares sum to ~1
 * @param opts    { w, h, theme, palette, layers: (emotion, depth) => image, grain }
 * @returns canvas w×h
 */
export function renderAlbumArt(mix, { w, h, theme, palette, layers, grain }) {
  const A = palette.album;
  let m = [...mix].sort((a, b) => b.share - a.share);
  const kept = m.filter(x => x.share >= A.dropBelowShare).slice(0, A.maxEmotions);
  m = kept.length ? kept : m.slice(0, 1);
  const total = m.reduce((s, x) => s + x.share, 0);
  m = m.map(x => ({ ...x, share: x.share / total }));
  const depthOf = share => A.depthByShare.find(r => share >= r.min).depth;

  let blobs;
  if (m.length === 1) {
    const e = m[0].emotion;
    blobs = [{ emotion: e, depth: 4, share: 1, at: A.anchors['2'][0] }, { emotion: e, depth: 2, share: 0.35, at: A.anchors['2'][1] }];
  } else {
    blobs = m.map((x, i) => ({ emotion: x.emotion, depth: depthOf(x.share), share: x.share, at: A.anchors[String(m.length)][i] }));
  }

  const S = Math.min(w, h);
  const art = makeCanvas(w, h), c = art.getContext('2d');
  const dom = m[0].emotion;
  const bg = palette.themes[theme].bg;
  c.fillStyle = theme === 'day' ? mixHex(bg, core(palette, dom, 1), 0.55) : mixHex(bg, core(palette, dom, 4), 0.28);
  c.fillRect(0, 0, w, h);
  const diam = share => (0.25 + 0.75 * Math.sqrt(share)) * S;
  for (const b of [...blobs].sort((p, q) => diam(q.share) - diam(p.share))) {
    const d = diam(b.share) / palette.orb.bodyRatio; // layer image includes its transparent margin
    c.drawImage(layers(b.emotion, b.depth), b.at[0] * w - d / 2, b.at[1] * h - d / 2, d, d);
  }
  const out = makeCanvas(w, h), o = out.getContext('2d');
  // blur with edge clamping: draw a padded copy so edges do not fade to transparent
  const sigma = S * 0.085;
  const pad = Math.ceil(sigma * 3);
  const big = makeCanvas(w + pad * 2, h + pad * 2), bc = big.getContext('2d');
  bc.drawImage(art, pad, pad);
  bc.drawImage(art, 0, 0, w, 1, pad, 0, w, pad);            // top edge
  bc.drawImage(art, 0, h - 1, w, 1, pad, h + pad, w, pad);   // bottom
  bc.drawImage(big, pad, 0, 1, h + pad * 2, 0, 0, pad, h + pad * 2);          // left
  bc.drawImage(big, w + pad - 1, 0, 1, h + pad * 2, w + pad, 0, pad, h + pad * 2); // right
  o.filter = `blur(${sigma}px)`;
  o.drawImage(big, -pad, -pad);
  o.filter = 'none';
  return applyGrain(out, grain, A.grainOpacity, 'source-over');
}

/** Bottom scrim so text over the art stays readable (theme bg colour, 0 → 0.82). */
export function drawScrim(ctx, { x = 0, y, w, h, theme, palette }) {
  const bg = palette.themes[theme].bg;
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, rgba(bg, 0));
  g.addColorStop(0.55, rgba(bg, 0.55));
  g.addColorStop(1, rgba(bg, 0.82));
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}
