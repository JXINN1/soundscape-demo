import type { PolygonGeometry } from "./geometry.ts";

/**
 * The KAIST Shared Field — the first and only active public field in this beta.
 *
 * BOUNDARY: an app-defined beta SERVICE AREA (chamfered polygon around the main Daejeon campus), versioned. It is not
 * a claim about official campus property lines. Status is provisional: it was drawn to contain every reviewed hub with
 * a margin and the campus-side approaches, and still needs a visual review against the real basemap before live
 * publication (OSM tiles could not be loaded in the build environment). The broad catalog rectangle (fitBounds) is used
 * ONLY as the initial viewport, never for authorization.
 *
 * The same boundary is stored in public.shared_fields by migration 0005 (keep both in sync; a unit test compares them).
 * Changing it = new boundaryVersion + `select public.set_field_boundary(...)` (admin) — see README.
 */
export interface SharedFieldDef {
  key: string;
  name: string;
  status: "active" | "inactive";
  boundaryVersion: string;
  boundaryStatus: "provisional_app_service_area_pending_basemap_review" | "reviewed";
  boundary: PolygonGeometry;
  /** initial viewport only (Leaflet [lat,lng] south-west, north-east) */
  initialBounds: [[number, number], [number, number]];
  center: { lat: number; lng: number };
}

export const KAIST_FIELD: SharedFieldDef = {
  key: "kaist",
  name: "KAIST Shared Field",
  status: "active",
  boundaryVersion: "kaist-beta-2026-12-v1",
  boundaryStatus: "provisional_app_service_area_pending_basemap_review",
  boundary: {
    type: "Polygon",
    // [lng, lat], clockwise from the south-west chamfer
    coordinates: [[
      [127.3552, 36.3664],
      [127.356, 36.3654],
      [127.366, 36.365],
      [127.3697, 36.366],
      [127.3697, 36.3752],
      [127.368, 36.3768],
      [127.3568, 36.3768],
      [127.3552, 36.3752],
      [127.3552, 36.3664],
    ]],
  },
  initialBounds: [[36.3654, 127.3556], [36.3763, 127.3689]],
  center: { lat: 36.37085, lng: 127.36225 },
};

export const ACTIVE_FIELDS: SharedFieldDef[] = [KAIST_FIELD];

export function fieldByKey(key: string | null | undefined): SharedFieldDef | null {
  return ACTIVE_FIELDS.find((f) => f.key === key) ?? null;
}
