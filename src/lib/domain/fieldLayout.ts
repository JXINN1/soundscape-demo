/**
 * Sound Field layout — deterministic placement of place groups on an abstract, distance-based field.
 *
 * - Radial position encodes REAL straight-line distance from the exploration origin on a square-root scale
 *   (monotonic: nearer is always further in). The rings for 25/50/75/100 % of the radius are drawn on the
 *   same scale and labeled with their real distance, so the field stays honest while close places — where
 *   most Drops are — get room to breathe instead of piling up on the origin.
 * - Angular position is ARBITRARY: seeded from a hash of the place id, then nudged to avoid overlaps.
 *   It never encodes compass direction, and the UI says so.
 * - Same input → same output, so markers do not jump around between renders.
 */

export interface FieldSize {
  w: number;
  h: number;
}

export interface FieldInput {
  key: string;
  distanceM: number;
  label: string;
}

export interface FieldPoint {
  key: string;
  x: number;
  y: number;
  /** 0..1 share of the radius actually used for placement */
  t: number;
  labelW: number;
  /** true when the angle had to move away from its seed to stay readable */
  nudged: boolean;
}

export const FIELD_DESKTOP: FieldSize = { w: 650, h: 485 };
/** Narrower viewBox on phones so labels render at a readable size (≈11–13 px on a 360–430 px screen). */
export const FIELD_MOBILE: FieldSize = { w: 420, h: 600 };
export const MAX_FIELD_MARKERS = 18;

/** Marker geometry (viewBox units): 64 px mood orb in a quiet halo, mono label pill + distance below. */
export const MARKER = { orb: 64, halo: 40, labelTop: 46 } as const;
/** Vertical extent of a marker around its center: halo/selection ring above, label + distance below. */
export const MARKER_TOP = MARKER.halo + 4;
export const MARKER_BOTTOM = MARKER.labelTop + 38;

const MARGIN_X = 78;
const MARGIN_TOP = 70;
const MARGIN_BOTTOM = 104;
const INNER = 64; // keep markers off the origin

export function fieldGeometry(size: FieldSize) {
  const cx = size.w / 2;
  const cy = MARGIN_TOP + (size.h - MARGIN_TOP - MARGIN_BOTTOM) / 2;
  const rx = cx - MARGIN_X;
  const ry = (size.h - MARGIN_TOP - MARGIN_BOTTOM) / 2;
  const innerY = Math.min(INNER, ry * 0.42);
  return {
    cx,
    cy,
    /** ellipse radii for normalized distance t (0..1) */
    radii(t: number) {
      return { rx: INNER + t * (rx - INNER), ry: innerY + t * (ry - innerY) };
    },
  };
}

/** Normalized radial position (0..1) for a real distance; used for markers AND ring placement. */
export function radialT(distanceM: number, radiusM: number): number {
  return Math.sqrt(Math.max(0, Math.min(1, distanceM / radiusM)));
}

/** Field label: the place's own name without a trailing area suffix ("Duck Pond · KAIST" → "Duck Pond"). */
export function shortLabel(name: string): string {
  const head = name.split(" · ")[0].trim();
  return head.length >= 3 ? head : name;
}

export function hashString(s: string): number {
  let n = 2166136261;
  for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 16777619);
  return n >>> 0;
}

/** Label pill width for Geist Mono 12.5 px / 600 (≈ 7.6 px per character). */
export function labelWidth(label: string): number {
  return Math.min(200, Math.max(84, label.length * 7.6 + 24));
}

interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function boxFor(x: number, y: number, lw: number): Box {
  const half = Math.max(MARKER.halo + 4, lw / 2);
  return { x1: x - half, y1: y - MARKER_TOP, x2: x + half, y2: y + MARKER_BOTTOM };
}

function overlaps(a: Box, b: Box, pad = 4): boolean {
  return a.x1 < b.x2 + pad && b.x1 < a.x2 + pad && a.y1 < b.y2 + pad && b.y1 < a.y2 + pad;
}

/** Distance-ring labels sit in a narrow column just above the origin; markers are kept out of it. */
export function ringLabelAnchor(size: FieldSize, ringT: number) {
  const g = fieldGeometry(size);
  const { ry } = g.radii(ringT);
  return { x: g.cx + 6, y: g.cy - ry - 4 };
}

function reservedBoxes(size: FieldSize): Box[] {
  const g = fieldGeometry(size);
  const top = g.cy - g.radii(1).ry - 18;
  const bottom = g.cy - g.radii(Math.sqrt(0.25)).ry + 2;
  return [{ x1: g.cx + 2, y1: top, x2: g.cx + 46, y2: bottom }];
}

export function layoutField(items: FieldInput[], radiusM: number, size: FieldSize): FieldPoint[] {
  const g = fieldGeometry(size);
  const ordered = [...items].sort((a, b) => a.distanceM - b.distanceM || a.key.localeCompare(b.key)).slice(0, MAX_FIELD_MARKERS);
  const placed: { p: FieldPoint | null; box: Box }[] = reservedBoxes(size).map((box) => ({ p: null, box }));
  const offsets = [0];
  for (let k = 1; k <= 12; k++) offsets.push(k * 15, -k * 15);

  for (const it of ordered) {
    const t = radialT(it.distanceM, radiusM);
    const seed = (hashString(it.key) % 360) * (Math.PI / 180);
    const lw = labelWidth(it.label);
    let best: { x: number; y: number; nudged: boolean; tt: number } | null = null;
    // Try angle offsets first (keeps distance exact); then allow growing outward radial steps. A marker
    // is never moved inward, so it never looks closer than it is; its label always states the real distance.
    outer: for (const dt of [0, 0.06, 0.12, 0.2, 0.3, 0.42]) {
      const tt = Math.min(1, t + dt);
      const { rx, ry } = g.radii(tt);
      for (const off of offsets) {
        const a = seed + (off * Math.PI) / 180;
        const x = g.cx + Math.cos(a) * rx;
        const y = g.cy + Math.sin(a) * ry;
        const b = boxFor(x, y, lw);
        if (b.x1 < 4 || b.x2 > size.w - 4 || b.y1 < 30 || b.y2 > size.h - 26) continue;
        if (placed.every((q) => !overlaps(q.box, b))) {
          best = { x, y, nudged: off !== 0 || dt !== 0, tt };
          break outer;
        }
      }
    }
    if (!best) {
      // Crowded: scan every angle further out (still never inward) and take the spot with the least overlap.
      // With very many places a small overlap can remain; the list view always shows every Drop exactly.
      let bestScore = Infinity;
      for (let tt = t; tt <= 1.0001; tt += 0.05) {
        const { rx, ry } = g.radii(Math.min(1, tt));
        for (let deg = 0; deg < 360; deg += 10) {
          const a = seed + (deg * Math.PI) / 180;
          const x = g.cx + Math.cos(a) * rx;
          const y = g.cy + Math.sin(a) * ry;
          const b = boxFor(x, y, lw);
          if (b.x1 < 4 || b.x2 > size.w - 4 || b.y1 < 30 || b.y2 > size.h - 26) continue;
          const score = placed.reduce((acc, q) => acc + overlapArea(q.box, b), 0) + (tt - t) * 40;
          if (score < bestScore) {
            bestScore = score;
            best = { x, y, nudged: true, tt: Math.min(1, tt) };
          }
        }
      }
    }
    if (!best) {
      const { rx, ry } = g.radii(t);
      const x = Math.min(size.w - lw / 2 - 6, Math.max(lw / 2 + 6, g.cx + Math.cos(seed) * rx));
      const y = Math.min(size.h - 26 - MARKER_BOTTOM, Math.max(30 + MARKER_TOP, g.cy + Math.sin(seed) * ry));
      best = { x, y, nudged: true, tt: t };
    }
    const p: FieldPoint = { key: it.key, x: round(best.x), y: round(best.y), t: best.tt, labelW: lw, nudged: best.nudged };
    placed.push({ p, box: boxFor(p.x, p.y, lw) });
  }
  return placed.flatMap((q) => (q.p ? [q.p] : []));
}

function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1);
  const h = Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1);
  return w > 0 && h > 0 ? w * h : 0;
}

const round = (n: number) => Math.round(n * 10) / 10;
