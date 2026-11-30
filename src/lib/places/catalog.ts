import { distanceMeters } from "@/lib/domain/geo";

/**
 * Small KAIST beta place catalog (keep in sync with supabase/migrations/0002_field04_shared_world.sql).
 * Coordinates are APPROXIMATE — verify each venue on site before launch and update both files.
 * These are content hubs for the beta, not required recording zones.
 */
export interface CatalogPlace {
  key: string;
  name: string;
  lat: number;
  lng: number;
  approximate: boolean;
}

export const PLACE_CATALOG: CatalogPlace[] = [
  { key: "kaist-duck-pond", name: "Duck Pond · KAIST", lat: 36.3689, lng: 127.3639, approximate: true },
  { key: "kaist-library", name: "Main Library · KAIST", lat: 36.3697, lng: 127.3622, approximate: true },
  { key: "kaist-student-center", name: "Student Center · KAIST", lat: 36.3735, lng: 127.36, approximate: true },
  { key: "kaist-outdoor-theater", name: "Outdoor Theater · KAIST", lat: 36.3709, lng: 127.3655, approximate: true },
  { key: "kaist-cafe-street", name: "Campus cafés · KAIST", lat: 36.3727, lng: 127.3624, approximate: true },
];

/** Exploration presets. A view origin only — never stored as anyone's location. */
export interface OriginPreset {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export const ORIGIN_PRESETS: OriginPreset[] = [
  { id: "kaist", name: "KAIST, Daejeon", lat: 36.3707, lng: 127.3628 },
  { id: "seongsu", name: "Seongsu, Seoul", lat: 37.5446, lng: 127.0557 },
  { id: "hongdae", name: "Hongdae, Seoul", lat: 37.5563, lng: 126.9236 },
];

export function nearbyCatalog(lat: number, lng: number, withinM = 600): (CatalogPlace & { distanceM: number })[] {
  return PLACE_CATALOG.map((p) => ({ ...p, distanceM: distanceMeters({ lat, lng }, p) }))
    .filter((p) => p.distanceM <= withinM)
    .sort((a, b) => a.distanceM - b.distanceM);
}
