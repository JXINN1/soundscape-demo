import { distanceMeters } from "@/lib/domain/geo";
import { KAIST_HUBS } from "@/lib/fields/kaistSeed.generated";

/**
 * Public catalog venues = the 10 KAIST Shared Field starter hubs (data/kaist-seed/catalog-kaist-beta-v1.json, imported
 * into public.places by public.import_kaist_seed) + one LEGACY venue kept for Drops published before the upgrade.
 * Hub coordinates are approximate anchors (see coordinateVerification in the catalog). Hubs are discovery anchors,
 * not a publication whitelist: any point inside the field can be published.
 */
export interface CatalogPlace {
  key: string;
  name: string;
  lat: number;
  lng: number;
  approximate: boolean;
  /** kept only so older Drops/memories resolve; never suggested for new Drops */
  legacy?: boolean;
}

export const PLACE_CATALOG: CatalogPlace[] = [
  ...KAIST_HUBS.map((h) => ({ key: h.key, name: h.name, lat: h.lat, lng: h.lng, approximate: h.approximate })),
  // "Campus cafés" was a vague pre-upgrade hub. Its existing Drops and memories are NOT moved to the new
  // International Center café hub; the venue simply isn't offered for new Drops.
  { key: "kaist-cafe-street", name: "Campus cafés · KAIST", lat: 36.3727, lng: 127.3624, approximate: true, legacy: true },
];

/** Exploration presets for the personal map. A view origin only — never stored as anyone's location. */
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
  return PLACE_CATALOG.filter((p) => !p.legacy)
    .map((p) => ({ ...p, distanceM: distanceMeters({ lat, lng }, p) }))
    .filter((p) => p.distanceM <= withinM)
    .sort((a, b) => a.distanceM - b.distanceM);
}
