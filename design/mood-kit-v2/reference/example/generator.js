import * as Mood from '../soundscape-mood.js';

const LABEL = { sad: 'Sad', anger: 'Anger', romantic: 'Romantic', happy: 'Happy', nostalgic: 'Nostalgic', excited: 'Excited', unspecified: 'Unspecified' };
let THEME;
const MONO = '"Geist Mono"', SANS = '"Geist"';

let P, grain; const layers = {};
export async function init() {
  await Promise.all([
    new FontFace('Geist', 'url(fonts/Geist-Variable.woff2)', { weight: '100 900' }).load().then(f => document.fonts.add(f)),
    new FontFace('Geist Mono', 'url(fonts/GeistMono-Variable.woff2)', { weight: '100 900' }).load().then(f => document.fonts.add(f)),
  ]);
  P = await (await fetch('../../tokens/palette.json')).json();
  THEME = Object.fromEntries(Object.entries(P.themes).map(([k, t]) => [k, { ...t, halo: t.pinHalo }]));
  grain = await Mood.loadImage('../../grain/grain-512.png');
  await Promise.all(Mood.EMOTIONS.flatMap(e => [1, 2, 3, 4].map(async d => { layers[`${e}-${d}`] = await Mood.loadImage(`../../orbs/${e}-${d}.png`); })));
  return true;
}
const layer = (e, d) => layers[`${e}-${d}`];
const orbCache = {};
function orb(e, d, css, dpr) {
  const k = `${e}-${d}-${css}-${dpr}`;
  return orbCache[k] ||= Mood.renderOrb(layer(e, d), { cssSize: css, dpr, emotion: e, palette: P, grain });
}
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function text(c, s, x, y, { font = SANS, size = 14, weight = 400, color = '#111', align = 'left', ls = 0, base = 'alphabetic' } = {}) {
  c.font = `${weight} ${size}px ${font}`; c.fillStyle = color; c.textAlign = align; c.textBaseline = base;
  if ('letterSpacing' in c) c.letterSpacing = `${ls}px`;
  c.fillText(s, x, y);
  if ('letterSpacing' in c) c.letterSpacing = '0px';
}
function rrect(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }
const out = cv => cv.toDataURL('image/png');

/* ======================= review sheet ======================= */
export function review(theme) {
  const T = THEME[theme], dpr = 2;
  const colW = 256 + 24 + 64 + 40, W = 180 + colW * 4 + 20, H = 110 + 7 * 300;
  const cv = canvas(W * dpr, H * dpr), c = cv.getContext('2d'); c.scale(dpr, dpr);
  c.fillStyle = T.bg; c.fillRect(0, 0, W, H);
  text(c, `ORB REVIEW · ${theme.toUpperCase()} ${T.bg} · 256px + 64px · @2x`, 32, 44, { font: MONO, size: 12, color: T.muted, ls: 1.4 });
  [1, 2, 3, 4].forEach((d, i) => text(c, `DEPTH ${d}${d === 1 ? ' · light' : d === 4 ? ' · deep' : ''}`, 180 + i * colW, 84, { font: MONO, size: 12, weight: 700, color: T.text, ls: 1 }));
  Mood.EMOTIONS.forEach((e, r) => {
    const y = 110 + r * 300;
    text(c, LABEL[e], 32, y + 128, { font: MONO, size: 18, weight: 700, color: T.text });
    [1, 2, 3, 4].forEach((d, i) => {
      const x = 180 + i * colW;
      c.drawImage(orb(e, d, 256, dpr), x, y, 256, 256);
      c.drawImage(orb(e, d, 64, dpr), x + 256 + 24, y + 96, 64, 64);
      text(c, Mood.core(P, e, d), x + 256 + 24, y + 186, { font: MONO, size: 11, color: T.muted });
    });
  });
  return out(cv);
}

/* ======================= map data ======================= */
// metres from map centre; five neighbourhoods
function rand(seed) { let s = seed >>> 0; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822507) ^ Math.imul(s ^ (s >>> 13), 3266489909)) >>> 0) / 4294967296; }
const R = rand(7);
const HOODS = [
  { name: 'Main Campus', cx: -350, cy: 120, spread: 420, mix: { nostalgic: 5, sad: 3, happy: 2, unspecified: 1 }, n: 14 },
  { name: 'Riverside', cx: 1500, cy: -900, spread: 380, mix: { romantic: 5, happy: 2, unspecified: 1 }, n: 9 },
  { name: 'Old Town', cx: -1900, cy: -1300, spread: 360, mix: { sad: 4, nostalgic: 2, anger: 1 }, n: 7 },
  { name: 'Stadium', cx: 1700, cy: 1250, spread: 330, mix: { excited: 6, anger: 2, happy: 1 }, n: 8 },
  { name: 'Market', cx: -1600, cy: 1450, spread: 300, mix: { happy: 4, excited: 2, romantic: 1 }, n: 6 },
];
const NAMES = ['Main Library', 'Campus cafés', 'Duck Pond', 'Art Hall', 'Dorm B', 'Bus Stop 12', 'Rooftop', 'Lab 3F', 'Bench by the gate', 'Bookshop', 'Old Bridge', 'Corner Store', 'Night Market', 'Gym', 'Bakery', 'Record Shop', 'Park Swing', 'Station Exit 4'];
function pick(mix) { const t = Object.values(mix).reduce((a, b) => a + b, 0); let r = R() * t; for (const [k, v] of Object.entries(mix)) { if ((r -= v) < 0) return k; } return Object.keys(mix)[0]; }
const PLACES = [];
let ni = 0;
for (const h of HOODS) for (let i = 0; i < h.n; i++) {
  const a = R() * Math.PI * 2, d = Math.sqrt(R()) * h.spread;
  const songs = []; const n = 1 + Math.floor(R() ** 2 * 26);
  for (let k = 0; k < n; k++) songs.push({ emotion: pick(h.mix), createdAt: Math.floor(R() * 1e6) });
  PLACES.push({ id: `p${PLACES.length}`, name: NAMES[ni++ % NAMES.length], x: h.cx + Math.cos(a) * d, y: h.cy + Math.sin(a) * d, songs });
}
// fixed hero places near the centre for the near view
const HERO = [
  { name: 'Main Library', x: -380, y: 90, mix: { nostalgic: 9, sad: 3, happy: 1 } },
  { name: 'Campus cafés', x: -170, y: -60, mix: { happy: 6, romantic: 2 } },
  { name: 'Duck Pond', x: -250, y: 260, mix: { romantic: 4, unspecified: 1 } },
  { name: 'Art Hall', x: -560, y: -90, mix: { nostalgic: 2, unspecified: 2, sad: 1 } },
  { name: 'Dorm B', x: -120, y: 200, mix: { sad: 23, anger: 4 } },
  { name: 'Rooftop', x: -480, y: 300, mix: { excited: 1 } },
];
for (const h of HERO) { const songs = []; for (const [e, n] of Object.entries(h.mix)) for (let k = 0; k < n; k++) songs.push({ emotion: e, createdAt: Math.floor(R() * 1e6) }); PLACES.push({ id: `h-${h.name}`, name: h.name, x: h.x, y: h.y, songs, hero: true }); }

function summarize(songs) {
  const e = Mood.dominantEmotion(songs); const n = songs.filter(s => s.emotion === e).length;
  return { emotion: e, depth: Mood.depthFor(n, n / songs.length, P), count: songs.length };
}

/* ======================= base map ======================= */
function drawBase(c, W, H, view, theme) {
  const B = P.basemap[theme];
  const mpp = view.km * 1000 / W; // metres per CSS px
  const X = mx => W / 2 + (mx - view.cx) / mpp, Y = my => H / 2 + (my - view.cy) / mpp;
  c.fillStyle = B.land; c.fillRect(0, 0, W, H);
  // parks
  c.fillStyle = B.park;
  for (const p of [[-300, 230, 260, 170], [1300, -600, 420, 260], [-2300, 300, 500, 380], [600, 1800, 380, 300]]) { rrect(c, X(p[0] - p[2] / 2), Y(p[1] - p[3] / 2), p[2] / mpp, p[3] / mpp, 40 / mpp); c.fill(); }
  // river
  c.strokeStyle = B.water; c.lineCap = 'round'; c.lineWidth = Math.max(10, 140 / mpp);
  c.beginPath(); for (let i = -60; i <= 60; i++) { const mx = i * 80, my = -400 + Math.sin(i / 7) * 420 + i * 18; i === -60 ? c.moveTo(X(mx), Y(my)) : c.lineTo(X(mx), Y(my)); } c.stroke();
  // buildings (near only)
  if (view.km < 1) {
    c.fillStyle = B.building; const r = rand(3);
    for (let gx = -1400; gx < 600; gx += 70) for (let gy = -700; gy < 900; gy += 70) { if (r() < 0.45) continue; const w = 30 + r() * 28, h = 24 + r() * 30; rrect(c, X(gx), Y(gy), w / mpp, h / mpp, 3); c.fill(); }
  }
  // roads: arterials every 600 m (slightly rotated), locals every 150 m when close
  const roads = (step, width, alpha) => {
    c.save(); c.translate(X(0), Y(0)); c.rotate(-0.12);
    c.globalAlpha = alpha;
    for (const pass of [['casing', width + 2], ['road', width]]) {
      c.strokeStyle = pass[0] === 'casing' ? B.roadCasing : B.road; c.lineWidth = pass[1];
      for (let m = -6000; m <= 6000; m += step) {
        c.beginPath(); c.moveTo(m / mpp, -9000 / mpp); c.lineTo(m / mpp, 9000 / mpp); c.stroke();
        c.beginPath(); c.moveTo(-9000 / mpp, m / mpp); c.lineTo(9000 / mpp, m / mpp); c.stroke();
      }
    }
    c.restore();
  };
  if (view.km < 2.5) roads(150, view.km < 1 ? 5 : 2, view.km < 1 ? 1 : 0.7);
  if (view.km < 2.5) roads(600, view.km < 1 ? 10 : 5, 1); else roads(1200, 3, 1);
  return { X, Y, mpp };
}

/* ======================= map screens ======================= */
function cluster(points, radius) {
  const out = [];
  for (const p of [...points].sort((a, b) => b.songs.length - a.songs.length)) {
    const c = out.find(o => Math.hypot(o.sx - p.sx, o.sy - p.sy) < radius);
    if (c) { c.members.push(p); } else out.push({ sx: p.sx, sy: p.sy, members: [p] });
  }
  for (const c of out) { c.sx = c.members.reduce((s, m) => s + m.sx, 0) / c.members.length; c.sy = c.members.reduce((s, m) => s + m.sy, 0) / c.members.length; c.songs = c.members.flatMap(m => m.songs); }
  return out;
}
function badge(c, cx, cy, n, T) {
  const s = n > 99 ? '99+' : String(n);
  c.font = `700 11px ${MONO}`; const w = Math.max(20, c.measureText(s).width + 12);
  c.fillStyle = T.bg; rrect(c, cx - w / 2 - 2, cy - 12, w + 4, 24, 12); c.fill();
  c.fillStyle = T.text; rrect(c, cx - w / 2, cy - 10, w, 20, 10); c.fill();
  text(c, s, cx, cy + 0.5, { font: MONO, size: 11, weight: 700, color: T.bg, align: 'center', base: 'middle' });
}
function chrome(c, W, H, T, theme, mode, km) {
  // top bar
  const g = c.createLinearGradient(0, 0, 0, 110); g.addColorStop(0, T.bg); g.addColorStop(1, T.bg + '00');
  c.fillStyle = g; c.fillRect(0, 0, W, 110);
  text(c, 'soundscape.', 20, 64, { font: MONO, size: 18, weight: 700, color: T.text, ls: -0.4 });
  c.fillStyle = T.surfaceMuted; rrect(c, W - 128, 44, 108, 30, 15); c.fill();
  c.fillStyle = T.surface; rrect(c, theme === 'day' ? W - 125 : W - 73, 47, 50, 24, 12); c.fill();
  text(c, 'Day', W - 100, 63.5, { font: MONO, size: 11, color: theme === 'day' ? T.text : T.muted, align: 'center', base: 'middle' });
  text(c, 'Night', W - 48, 63.5, { font: MONO, size: 11, color: theme === 'night' ? T.text : T.muted, align: 'center', base: 'middle' });
  text(c, `EXPLORE · ${mode.toUpperCase()} · ${km} KM WIDE`, 20, 92, { font: MONO, size: 10, color: T.muted, ls: 1.2 });
  // scale bar
  const mpp = km * 1000 / W, seg = km > 2 ? 1000 : km > 1 ? 500 : 100, len = seg / mpp;
  c.fillStyle = T.surface; rrect(c, 20, H - 150, len + 64, 26, 13); c.fill();
  c.fillStyle = T.text; c.fillRect(32, H - 137, len, 2); c.fillRect(32, H - 141, 2, 6); c.fillRect(32 + len - 2, H - 141, 2, 6);
  text(c, seg >= 1000 ? `${seg / 1000} km` : `${seg} m`, 40 + len, H - 133, { font: MONO, size: 10, color: T.text, base: 'middle' });
}
function player(c, W, H, T, e, d, title, meta) {
  c.fillStyle = T.pill; rrect(c, 16, H - 98, W - 32, 60, 30); c.fill();
  c.drawImage(orb(e, d, 44, 2), 24, H - 90, 44, 44);
  text(c, title, 78, H - 72, { size: 14, weight: 600, color: T.pillText });
  text(c, meta, 78, H - 54, { size: 12, color: 'rgba(255,255,255,0.6)' });
  text(c, '0:07 / 3:33', W - 34, H - 63, { font: MONO, size: 11, color: 'rgba(255,255,255,0.6)', align: 'right', base: 'middle' });
}

export function mapScreen(mode, theme) {
  const W = 390, H = 844, dpr = 2, T = THEME[theme];
  const view = { far: { km: 6.0, cx: 0, cy: 0 }, mid: { km: 1.6, cx: -330, cy: 100 }, near: { km: 0.6, cx: -330, cy: 120 } }[mode];
  const cv = canvas(W * dpr, H * dpr), c = cv.getContext('2d'); c.scale(dpr, dpr);
  const { X, Y } = drawBase(c, W, H, view, theme);
  const pts = PLACES.filter(p => mode !== 'near' || p.hero).map(p => ({ ...p, sx: X(p.x), sy: Y(p.y) }));
  const z = Mood.zoomState(view.km);

  if (z.zones > 0) {
    const zones = cluster(pts, P.zones.clusterRadiusPx).map(k => { const s = summarize(k.songs); return { x: k.sx, y: k.sy, songCount: k.songs.length, emotion: s.emotion, depth: s.depth }; });
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
    Mood.drawZones(c, zones, { theme, palette: P, grain, dpr, opacity: z.zones });
    c.restore();
  }
  if (mode === 'far') {
    // area labels only
    for (const h of HOODS) text(c, h.name.toUpperCase(), X(h.cx), Y(h.cy) + 4, { font: MONO, size: 10, weight: 700, color: T.text, align: 'center', ls: 1.2 });
  }
  if (mode === 'mid') {
    for (const k of cluster(pts, P.pins.cluster.mergeRadiusCssPx)) {
      const s = summarize(k.songs);
      if (k.members.length > 1) {
        const others = [...new Set(k.songs.map(x => x.emotion))].filter(e => e !== s.emotion).slice(0, 2);
        const offs = [[-6, -4], [6, -6]];
        others.forEach((e, i) => c.drawImage(orb(e, 2, 34, 2), k.sx - 17 + offs[i][0], k.sy - 17 + offs[i][1], 34, 34));
        c.fillStyle = T.halo; c.beginPath(); c.arc(k.sx, k.sy, 30, 0, 7); c.fill();
        c.drawImage(orb(s.emotion, s.depth, 48, 2), k.sx - 24, k.sy - 24, 48, 48);
        badge(c, k.sx + 17, k.sy - 17, k.members.length, T);
      } else {
        c.fillStyle = T.halo; c.beginPath(); c.arc(k.sx, k.sy, 25, 0, 7); c.fill();
        c.drawImage(orb(s.emotion, s.depth, 40, 2), k.sx - 20, k.sy - 20, 40, 40);
      }
    }
  }
  let sel = null;
  if (mode === 'near') {
    for (const p of pts) {
      const s = summarize(p.songs), isSel = p.name === 'Main Library'; if (isSel) sel = { p, s };
      c.fillStyle = T.halo; c.beginPath(); c.arc(p.sx, p.sy, isSel ? 40 : 38, 0, 7); c.fill();
      if (isSel) { c.strokeStyle = Mood.core(P, s.emotion, s.depth); c.lineWidth = 2; c.beginPath(); c.arc(p.sx, p.sy, 41, 0, 7); c.stroke(); }
      c.drawImage(orb(s.emotion, s.depth, 56, 2), p.sx - 28, p.sy - 28, 56, 56);
      badge(c, p.sx + 20, p.sy - 20, s.count, T);
      c.font = `700 12px ${MONO}`; const tw = c.measureText(p.name).width;
      c.fillStyle = T.surface; rrect(c, p.sx - tw / 2 - 9, p.sy + 44, tw + 18, 24, 10); c.fill();
      text(c, p.name, p.sx, p.sy + 56.5, { font: MONO, size: 12, weight: 700, color: T.text, align: 'center', base: 'middle' });
    }
  }
  chrome(c, W, H, T, theme, mode, view.km.toFixed(1));
  if (mode === 'near' && sel) player(c, W, H, T, sel.s.emotion, sel.s.depth, 'brand new cooler', `ryan · ${sel.p.name}`);
  else player(c, W, H, T, 'romantic', 3, 'Umbrella', 'luke · Riverside');
  return out(cv);
}

/* ======================= album ======================= */
const EXAMPLES = [
  { id: 1, title: 'Spring on Campus', range: '2026.03 — 2026.05', songs: 42, places: 11, mix: [{ emotion: 'sad', share: 0.6 }, { emotion: 'happy', share: 0.3 }, { emotion: 'romantic', share: 0.1 }] },
  { id: 2, title: 'Summer Rush', range: '2026.06 — 2026.08', songs: 27, places: 6, mix: [{ emotion: 'excited', share: 1 }] },
  { id: 3, title: 'Late Autumn', range: '2026.09 — 2026.11', songs: 33, places: 9, mix: [{ emotion: 'nostalgic', share: 0.45 }, { emotion: 'anger', share: 0.4 }, { emotion: 'unspecified', share: 0.15 }] },
];
function legend(c, ex, x, y, size, T, gap) {
  let cx = x;
  for (const m of ex.mix) {
    const s = `${LABEL[m.emotion]} ${Math.round(m.share * 100)}%`;
    c.font = `500 ${size}px ${MONO}`; const w = c.measureText(s).width;
    c.fillStyle = Mood.core(P, m.emotion, 4); c.beginPath(); c.arc(cx + size * 0.45, y - size * 0.33, size * 0.38, 0, 7); c.fill();
    text(c, s, cx + size * 1.2, y, { font: MONO, size, weight: 500, color: T.text });
    cx += w + size * 1.2 + gap;
  }
}
function mixBar(c, ex, x, y, w, h) {
  let cx = x;
  c.save(); rrect(c, x, y, w, h, h / 2); c.clip();
  for (const m of ex.mix) { c.fillStyle = Mood.core(P, m.emotion, 4); c.fillRect(cx, y, w * m.share, h); cx += w * m.share; }
  c.restore();
}
export function album(frame, exId, theme) {
  const ex = EXAMPLES.find(e => e.id === exId), T = THEME[theme];
  const [W, H] = P.album.frames[frame];
  const cv = canvas(W, H), c = cv.getContext('2d');
  const art = (w, h) => Mood.renderAlbumArt(ex.mix, { w, h, theme, palette: P, layers: layer, grain });
  const ink = T.text, inkMuted = theme === 'day' ? 'rgba(17,17,17,0.6)' : 'rgba(255,246,239,0.64)';
  if (frame === 'cover') {
    c.drawImage(art(W, H), 0, 0);
    Mood.drawScrim(c, { y: H * 0.55, w: W, h: H * 0.45, theme, palette: P });
    const m = 120;
    text(c, 'SOUNDSCAPE · MEMORY', m, m + 20, { font: MONO, size: 30, color: inkMuted, ls: 4 });
    text(c, ex.range, W - m, m + 20, { font: MONO, size: 30, color: inkMuted, align: 'right' });
    text(c, ex.title, m, H - m - 96, { font: MONO, size: 120, weight: 700, color: ink, ls: -4 });
    text(c, `${ex.songs} songs · ${ex.places} places`, m, H - m, { size: 44, color: inkMuted });
  } else if (frame === 'card') {
    c.fillStyle = T.bg; c.fillRect(0, 0, W, H);
    const m = 72, A = W - m * 2;
    c.save(); rrect(c, m, 160, A, A, 48); c.clip(); c.drawImage(art(A, A), m, 160); c.restore();
    text(c, 'SOUNDSCAPE · MEMORY', m, 112, { font: MONO, size: 24, color: T.muted, ls: 3 });
    const y0 = 160 + A + 120;
    text(c, ex.title, m, y0, { font: MONO, size: 76, weight: 700, color: T.text, ls: -2.5 });
    text(c, `${ex.range} · ${ex.songs} songs · ${ex.places} places`, m, y0 + 64, { size: 32, color: T.muted });
    mixBar(c, ex, m, y0 + 130, A, 16);
    legend(c, ex, m, y0 + 210, 28, T, 40);
    text(c, 'soundscape.', m, H - 72, { font: MONO, size: 30, weight: 700, color: T.text });
    text(c, 'Every place has a soundtrack.', W - m, H - 72, { size: 26, color: T.muted, align: 'right' });
  } else if (frame === 'banner') {
    c.drawImage(art(W, H), 0, 0);
    Mood.drawScrim(c, { y: H * 0.45, w: W, h: H * 0.55, theme, palette: P });
    const m = 96;
    text(c, 'SOUNDSCAPE · MEMORY ALBUM', m, m + 12, { font: MONO, size: 22, color: inkMuted, ls: 3 });
    text(c, ex.title, m, H - m - 120, { font: MONO, size: 96, weight: 700, color: ink, ls: -3 });
    text(c, `${ex.range} · ${ex.songs} songs · ${ex.places} places`, m, H - m - 54, { size: 32, color: inkMuted });
    legend(c, ex, m, H - m, 24, { text: ink }, 32);
  }
  return out(cv);
}
