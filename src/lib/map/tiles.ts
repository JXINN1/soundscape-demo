/**
 * Tile source configuration. Defaults to the OpenStreetMap Foundation's standard tiles, which allow
 * light, attributed use such as this small study (no bulk/offline prefetch, normal browser caching).
 * Swap via NEXT_PUBLIC_MAP_TILE_URL / NEXT_PUBLIC_MAP_TILE_ATTRIBUTION for a styled provider later.
 */
export const TILE_CONFIG = {
  url: process.env.NEXT_PUBLIC_MAP_TILE_URL || "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
  attribution:
    process.env.NEXT_PUBLIC_MAP_TILE_ATTRIBUTION ||
    '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
  maxZoom: 19,
  minZoom: 3,
};

/** Where an empty map opens. A view position only — never assigned to anyone's memory. */
export const DEFAULT_VIEW = { lat: 37.5465, lng: 126.99, zoom: 12 };
