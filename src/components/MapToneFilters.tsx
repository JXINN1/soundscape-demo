/**
 * SVG filters that tone the OpenStreetMap raster tiles to the mood palette (no restyled vector map yet —
 * HANDOFF v2 §2-3 leaves that decision open). Tiles are greyscaled, then each grey level is mapped through a
 * per-channel table to the basemap colours in palette.json (land, buildings, roads, labels), so the map sits on
 * the same cream (Day) or cocoa (Night) as the page. Rendered once in the root layout; used from CSS.
 */
import P from "@/lib/mood/palette.json";

type Stop = [number, string];

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

/** grey level → colour anchors (OSM land ≈ 0.94, buildings ≈ 0.82, roads = 1, label text ≈ 0.2–0.3) */
const DAY: Stop[] = [
  [0, "#5E5650"], [0.3, P.basemap.day.label], [0.6, "#D8CCC1"], [0.75, P.basemap.day.roadCasing],
  [0.82, P.basemap.day.building], [0.94, P.basemap.day.land], [1, P.basemap.day.road],
];
const NIGHT: Stop[] = [
  [0, "#B4A698"], [0.3, P.basemap.night.label], [0.6, "#3A3029"], [0.75, P.basemap.night.landAlt],
  [0.82, P.basemap.night.building], [0.94, P.basemap.night.land], [1, P.basemap.night.road],
];

function tables(stops: Stop[], n = 33): [string, string, string] {
  const out: number[][] = [[], [], []];
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1);
    let j = 0;
    while (j < stops.length - 2 && x > stops[j + 1][0]) j++;
    const [x0, c0] = stops[j];
    const [x1, c1] = stops[j + 1];
    const t = Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
    const a = hex(c0);
    const b = hex(c1);
    for (let ch = 0; ch < 3; ch++) out[ch].push(+(a[ch] + (b[ch] - a[ch]) * t).toFixed(4));
  }
  return out.map((v) => v.join(" ")) as [string, string, string];
}

function Tone({ id, stops }: { id: string; stops: Stop[] }) {
  const [r, g, b] = tables(stops);
  return (
    <filter id={id} colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
      <feColorMatrix type="saturate" values="0" />
      <feComponentTransfer>
        <feFuncR type="table" tableValues={r} />
        <feFuncG type="table" tableValues={g} />
        <feFuncB type="table" tableValues={b} />
      </feComponentTransfer>
    </filter>
  );
}

export function MapToneFilters() {
  return (
    <svg width="0" height="0" aria-hidden="true" focusable="false" style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}>
      <defs>
        <Tone id="ss-tone-day" stops={DAY} />
        <Tone id="ss-tone-night" stops={NIGHT} />
      </defs>
    </svg>
  );
}
