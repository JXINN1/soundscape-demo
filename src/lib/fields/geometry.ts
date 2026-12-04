/**
 * Shared-field geometry. Pure functions with no imports so the same code runs in the browser, in Node seed tooling
 * (type stripping) and in tests. supabase/migrations/0005_kaist_shared_field.sql implements the SAME rules in SQL
 * (public._point_in_ring / public._public_point); tests/unit/fieldGeometry.test.ts runs one fixture set against both.
 *
 * Coordinate order: GeoJSON rings are [longitude, latitude]. Function arguments are (lat, lng) like the rest of the app.
 */

export type LngLat = [number, number];

export interface PolygonGeometry {
  type: "Polygon";
  /** outer ring first; first point repeated at the end (GeoJSON) — holes are not used by service areas */
  coordinates: LngLat[][];
}

/** Absolute tolerance (degrees) for "on the edge" (≈1 cm). Boundary points count as inside. */
export const EDGE_EPS = 1e-9;

function onSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): boolean {
  const cross = (bx - ax) * (py - ay) - (by - ay) * (px - ax);
  const len = Math.hypot(bx - ax, by - ay);
  if (Math.abs(cross) > EDGE_EPS * Math.max(len, 1e-12)) return false;
  return (
    px >= Math.min(ax, bx) - EDGE_EPS && px <= Math.max(ax, bx) + EDGE_EPS &&
    py >= Math.min(ay, by) - EDGE_EPS && py <= Math.max(ay, by) + EDGE_EPS
  );
}

/**
 * Point in a closed ring. Edges and vertices are INSIDE. Even-odd ray casting along +x (longitude), with the
 * half-open rule (ay > py) !== (by > py) so a ray through a vertex is counted once.
 */
export function pointInRing(lat: number, lng: number, ring: LngLat[]): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || ring.length < 4) return false;
  const px = lng;
  const py = lat;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[j];
    const [bx, by] = ring[i];
    if (onSegment(px, py, ax, ay, bx, by)) return true;
    if (ay > py !== by > py) {
      const x = ax + ((py - ay) * (bx - ax)) / (by - ay);
      if (px < x) inside = !inside;
    }
  }
  return inside;
}

/** Service areas are a single outer ring (validated by validateFieldBoundary); holes are not supported. */
export function pointInPolygon(lat: number, lng: number, poly: PolygonGeometry): boolean {
  const outer = poly.coordinates[0];
  return !!outer && pointInRing(lat, lng, outer);
}

export function validateFieldBoundary(poly: PolygonGeometry): string[] {
  const errs: string[] = [];
  if (poly.type !== "Polygon") errs.push("boundary must be a GeoJSON Polygon");
  if (poly.coordinates.length !== 1) errs.push("boundary must have exactly one ring (no holes)");
  const ring = poly.coordinates[0] ?? [];
  if (ring.length < 4) errs.push("ring needs at least 3 distinct points");
  const [f, l] = [ring[0], ring[ring.length - 1]];
  if (!f || !l || f[0] !== l[0] || f[1] !== l[1]) errs.push("ring must be closed (first point repeated last)");
  for (const [x, y] of ring) {
    if (!(x >= -180 && x <= 180 && y >= -90 && y <= 90)) errs.push(`invalid [lng,lat] ${x},${y}`);
    // Korea: a swapped [lat,lng] pair would put longitude ~36 and latitude ~127 (impossible) — catch it explicitly
    if (Math.abs(y) > 90 || (x > 30 && x < 45 && y > 120)) errs.push(`coordinates look like [lat,lng]: ${x},${y}`);
  }
  return errs;
}

export function ringBounds(ring: LngLat[]): { south: number; west: number; north: number; east: number } {
  let south = Infinity, west = Infinity, north = -Infinity, east = -Infinity;
  for (const [x, y] of ring) {
    south = Math.min(south, y);
    north = Math.max(north, y);
    west = Math.min(west, x);
    east = Math.max(east, x);
  }
  return { south, west, north, east };
}

/** Round half away from zero at 3 decimals — identical to Postgres round(numeric, 3). */
export function round3(n: number): number {
  const s = Math.sign(n) || 1;
  return (s * Math.round(Math.abs(n) * 1000 + 1e-9)) / 1000;
}

function metres(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371008.8;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const a =
    Math.sin(toRad(lat2 - lat1) / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export type PublicPointResult =
  | { ok: true; lat: number; lng: number; adjusted: boolean }
  | { ok: false; reason: "outside_field" | "too_close_to_edge" };

/**
 * The public (≈100 m) display point for a user-chosen place inside a field.
 *  1. The INTENDED point is validated first — rounding never turns an outside point into an allowed one.
 *  2. The usual public point is the 3-decimal rounding. If that rounded point would fall outside the field, the nearest
 *     3-decimal grid point (3×3 neighbourhood, ≤ ~160 m) that is inside is used instead (ties: south-west first).
 *  3. If none is inside (a sliver of the field), publication is refused rather than snapping to a distant hub.
 * The rounding never moves a point to a hub and never uses finer precision than 3 decimals.
 */
export function publicPointFor(lat: number, lng: number, poly: PolygonGeometry): PublicPointResult {
  if (!pointInPolygon(lat, lng, poly)) return { ok: false, reason: "outside_field" };
  const rLat = round3(lat);
  const rLng = round3(lng);
  if (pointInPolygon(rLat, rLng, poly)) return { ok: true, lat: rLat, lng: rLng, adjusted: false };
  let best: { lat: number; lng: number; d: number } | null = null;
  for (const dy of [-1, 0, 1]) {
    for (const dx of [-1, 0, 1]) {
      const cLat = Math.round((rLat + dy * 0.001) * 1000) / 1000;
      const cLng = Math.round((rLng + dx * 0.001) * 1000) / 1000;
      if (!pointInPolygon(cLat, cLng, poly)) continue;
      const d = metres(lat, lng, cLat, cLng);
      if (!best || d < best.d - 1e-6) best = { lat: cLat, lng: cLng, d };
    }
  }
  return best ? { ok: true, lat: best.lat, lng: best.lng, adjusted: true } : { ok: false, reason: "too_close_to_edge" };
}
