/**
 * Field boundary: the SAME fixture points classify identically in TypeScript (preview) and SQL (authority),
 * including edges, vertices, [lng,lat] order and the ~100 m public rounding near the edge.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pointInPolygon, publicPointFor, round3, validateFieldBoundary, type PolygonGeometry } from "@/lib/fields/geometry";
import { KAIST_FIELD } from "@/lib/fields/kaist";
import { KAIST_HUBS } from "@/lib/fields/kaistSeed.generated";
import { createDb, type TestDb } from "./helpers/pg";

const F = KAIST_FIELD.boundary;
const ring = F.coordinates[0];

// [label, lat, lng, expected inside]
const POINTS: [string, number, number, boolean][] = [
  ["campus centre", 36.3708, 127.3622, true],
  ["duck pond hub", 36.36806, 127.36222, true],
  ["south-west chamfer vertex", 36.3654, 127.356, true],
  ["on the east edge", 36.37, 127.3697, true],
  ["on the north edge", 36.3768, 127.362, true],
  ["mid-point of the south edge", (36.3654 + 36.365) / 2, (127.356 + 127.366) / 2, true],
  ["just outside the east edge", 36.37, 127.36971, false],
  ["outside the SW chamfer (inside the old rectangle)", 36.36545, 127.35525, false],
  ["Seongsu, Seoul", 37.5446, 127.0557, false],
  ["swapped [lat,lng] of the centre", 127.3622, 36.3708, false],
  ["the old fitBounds NE corner — outside the chamfered service area (the rectangle is not authorization)", 36.3763, 127.3689, false],
  ["far east of the old rectangle", 36.3708, 127.3725, false],
];

describe("field geometry (TypeScript)", () => {
  it("boundary is a valid closed single ring in [lng,lat]", () => {
    expect(validateFieldBoundary(F)).toEqual([]);
    const swapped: PolygonGeometry = { type: "Polygon", coordinates: [ring.map(([x, y]) => [y, x] as [number, number])] };
    expect(validateFieldBoundary(swapped).join(" ")).toMatch(/lat,lng|invalid/);
  });
  it.each(POINTS)("%s", (_l, lat, lng, inside) => {
    expect(pointInPolygon(lat, lng, F)).toBe(inside);
  });
  it("every starter hub is inside", () => {
    for (const h of KAIST_HUBS) expect(pointInPolygon(h.lat, h.lng, F), h.key).toBe(true);
  });
  it("public rounding never moves a point across the boundary and never snaps to a hub", () => {
    // intended point inside, but its 3-decimal rounding (127.370) would be outside the east edge (127.3697)
    const near = publicPointFor(36.3702, 127.36966, F);
    expect(round3(127.36966)).toBe(127.37);
    expect(pointInPolygon(36.37, 127.37, F)).toBe(false);
    expect(near).toEqual({ ok: true, lat: 36.37, lng: 127.369, adjusted: true });
    // intended point outside: refused even though nothing about rounding would help
    expect(publicPointFor(36.37, 127.36975, F)).toEqual({ ok: false, reason: "outside_field" });
    // an ordinary in-field pin keeps its own rounded position (no hub snapping)
    expect(publicPointFor(36.37112, 127.36488, F)).toEqual({ ok: true, lat: 36.371, lng: 127.365, adjusted: false });
  });
});

for (const backend of ["haversine", "postgis"] as const) {
  describe(`field geometry — SQL agrees with TypeScript (${backend})`, () => {
    let t: TestDb;
    beforeAll(async () => {
      t = await createDb({ postgis: backend === "postgis" });
    }, 120_000);
    afterAll(async () => {
      await t?.db.close();
    });

    it("same inside/outside/edge/vertex classification", async () => {
      for (const [label, lat, lng, inside] of POINTS) {
        const r = await t.rpc<boolean>(`select public._in_field('kaist', $1, $2) as r`, [lat, lng]);
        expect(r, label).toBe(inside);
      }
    });

    it("same public point for rounding fixtures (incl. near-edge adjustment)", async () => {
      const cases: [number, number][] = [[36.3702, 127.36966], [36.37, 127.36975], [36.37112, 127.36488], [36.36551, 127.35618], [36.37675, 127.3679]];
      for (const [lat, lng] of cases) {
        const sql = await t.rpc<{ ok: boolean; lat?: number; lng?: number; adjusted?: boolean; reason?: string }>(`select public._public_point('kaist', $1, $2) as r`, [lat, lng]);
        expect(sql, `${lat},${lng}`).toEqual(publicPointFor(lat, lng, F));
      }
    });

    it("internal geometry helpers are not callable by clients", async () => {
      await expect(t.as(null, () => t.rpc(`select public._in_field('kaist', 36.37, 127.36) as r`))).rejects.toThrow(/permission denied/);
      await expect(t.as(null, () => t.rpc(`select public._public_point('kaist', 36.37, 127.36) as r`))).rejects.toThrow(/permission denied/);
    });
  });
}
