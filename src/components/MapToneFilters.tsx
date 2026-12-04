/**
 * SVG versions of the base-map tone tables (src/lib/map/tone.ts). Tiles are normally recoloured in a canvas by
 * tonedTileLayer (works on phones too); these filters only tone a tile whose pixels couldn't be read
 * (`.ss-tone-fallback`, a tile server without CORS). Rendered once in the root layout; used from CSS.
 */
import { toneTables } from "@/lib/map/tone";
import type { ThemeName } from "@/lib/mood/rules";

function Tone({ id, theme }: { id: string; theme: ThemeName }) {
  const [r, g, b] = toneTables(theme);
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
        <Tone id="ss-tone-day" theme="day" />
        <Tone id="ss-tone-night" theme="night" />
      </defs>
    </svg>
  );
}
