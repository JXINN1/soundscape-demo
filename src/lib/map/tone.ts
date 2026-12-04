/**
 * Base-map tone (mood kit v2 basemap colours) — the single source for both ways the app tones OSM raster tiles:
 *
 *  1. `tonedTileLayer` (src/lib/map/tonedTiles.ts) recolours every tile in a canvas with `toneLut()`. This is what
 *     all maps use: it works the same on desktop and on phones (Safari/WebKit ignores CSS `filter: url(#svg)` on
 *     Leaflet's GPU-composited tile pane, which is why phones used to show the default white OSM map).
 *  2. `MapToneFilters` (SVG feComponentTransfer tables) — kept only as a fallback for a tile whose pixels can't be
 *     read (a tile server without CORS); `toneTables()` feeds it, so both paths give the same colours.
 *
 * Pipeline (identical to the SVG filter): greyscale with the feColorMatrix saturate=0 weights, then each grey level
 * goes through a 33-entry per-channel table built from the palette's basemap anchors.
 */
import P from "@/lib/mood/palette.json";
import type { ThemeName } from "@/lib/mood/rules";

type Stop = [number, string];

/** grey level → colour anchors (OSM land ≈ 0.94, buildings ≈ 0.82, roads = 1, label text ≈ 0.2–0.3) */
export const TONE_STOPS: Record<ThemeName, Stop[]> = {
  day: [
    [0, "#5E5650"], [0.3, P.basemap.day.label], [0.6, "#D8CCC1"], [0.75, P.basemap.day.roadCasing],
    [0.82, P.basemap.day.building], [0.94, P.basemap.day.land], [1, P.basemap.day.road],
  ],
  night: [
    [0, "#B4A698"], [0.3, P.basemap.night.label], [0.6, "#3A3029"], [0.75, P.basemap.night.landAlt],
    [0.82, P.basemap.night.building], [0.94, P.basemap.night.land], [1, P.basemap.night.road],
  ],
};

const TABLE_N = 33;
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

/** Per-channel table values (0–1), TABLE_N entries each — exactly what the SVG filter uses. */
export function toneTableValues(theme: ThemeName): [number[], number[], number[]] {
  const stops = TONE_STOPS[theme];
  const out: [number[], number[], number[]] = [[], [], []];
  for (let i = 0; i < TABLE_N; i++) {
    const x = i / (TABLE_N - 1);
    let j = 0;
    while (j < stops.length - 2 && x > stops[j + 1][0]) j++;
    const [x0, c0] = stops[j];
    const [x1, c1] = stops[j + 1];
    const t = Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
    const a = hex(c0);
    const b = hex(c1);
    for (let ch = 0; ch < 3; ch++) out[ch].push(+(a[ch] + (b[ch] - a[ch]) * t).toFixed(4));
  }
  return out;
}

/** The same tables as space-separated strings for `<feFuncX tableValues>`. */
export function toneTables(theme: ThemeName): [string, string, string] {
  return toneTableValues(theme).map((v) => v.join(" ")) as [string, string, string];
}

/** feColorMatrix type="saturate" values="0" → luminance weights (sRGB, as colorInterpolationFilters="sRGB"). */
export const GREY_WEIGHTS = [0.213, 0.715, 0.072] as const;

const lutCache = new Map<ThemeName, Uint8ClampedArray>();

/**
 * 256-level lookup (grey byte → r,g,b bytes), interleaved: lut[g*3 + ch]. Linear interpolation between table
 * entries, the way feComponentTransfer type="table" does it.
 */
export function toneLut(theme: ThemeName): Uint8ClampedArray {
  const hit = lutCache.get(theme);
  if (hit) return hit;
  const tv = toneTableValues(theme);
  const n = TABLE_N - 1;
  const lut = new Uint8ClampedArray(256 * 3);
  for (let g = 0; g < 256; g++) {
    const c = g / 255;
    const k = Math.min(n - 1, Math.floor(c * n));
    const f = c * n - k;
    for (let ch = 0; ch < 3; ch++) {
      const v = tv[ch][k] + (tv[ch][k + 1] - tv[ch][k]) * f;
      lut[g * 3 + ch] = Math.round(v * 255);
    }
  }
  lutCache.set(theme, lut);
  return lut;
}

/** Recolour RGBA pixels in place (alpha kept). */
export function tonePixels(px: Uint8ClampedArray, theme: ThemeName): void {
  const lut = toneLut(theme);
  const [wr, wg, wb] = GREY_WEIGHTS;
  for (let i = 0; i < px.length; i += 4) {
    const g = Math.min(255, Math.round(wr * px[i] + wg * px[i + 1] + wb * px[i + 2])) * 3;
    px[i] = lut[g];
    px[i + 1] = lut[g + 1];
    px[i + 2] = lut[g + 2];
  }
}
