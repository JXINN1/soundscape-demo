"use client";

/**
 * OSM raster tiles recoloured to the app theme in a canvas (see ./tone.ts for why this replaced the CSS SVG filter:
 * phones ignore that filter on Leaflet's composited tile pane). Same tile URLs, attribution, caching and events
 * (`tileload` / `tileerror` / `tileabort`) as L.tileLayer.
 *
 *  - The theme is read from <html data-theme> and followed live (Day ↔ Night repaints the loaded tiles from the
 *    already-downloaded images; nothing is fetched again).
 *  - If a tile's pixels can't be read (tile server without CORS), it is drawn as-is and marked `ss-tone-fallback`,
 *    so the CSS SVG filter still tones it where the browser supports that.
 */
import L from "leaflet";
import { TILE_CONFIG } from "./tiles";
import { tonePixels } from "./tone";
import type { ThemeName } from "@/lib/mood/rules";

type TonedCanvas = HTMLCanvasElement & { _ssImg?: HTMLImageElement; _ssTheme?: ThemeName };

export function currentMapTheme(): ThemeName {
  if (typeof document === "undefined") return "day";
  return document.documentElement.dataset.theme === "night" ? "night" : "day";
}

function paint(canvas: TonedCanvas, img: HTMLImageElement, theme: ThemeName) {
  const c = canvas.getContext("2d", { willReadFrequently: true });
  if (!c) return;
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.drawImage(img, 0, 0, canvas.width, canvas.height);
  try {
    const data = c.getImageData(0, 0, canvas.width, canvas.height);
    tonePixels(data.data, theme);
    c.putImageData(data, 0, 0);
    canvas.classList.remove("ss-tone-fallback");
  } catch {
    // tainted canvas (no CORS on the tile server): keep the plain tile; CSS fallback filter applies
    canvas.classList.add("ss-tone-fallback");
  }
  canvas._ssTheme = theme;
}

const TonedTileLayer = L.TileLayer.extend({
  createTile(this: L.TileLayer, coords: L.Coords, done: L.DoneCallback) {
    const size = this.getTileSize();
    const canvas = document.createElement("canvas") as TonedCanvas;
    canvas.width = size.x;
    canvas.height = size.y;
    canvas.setAttribute("role", "presentation");
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    canvas._ssImg = img;
    const url = this.getTileUrl(coords);
    img.onload = () => {
      paint(canvas, img, currentMapTheme());
      done(undefined, canvas);
    };
    img.onerror = () => {
      if (img.crossOrigin !== null) {
        // a tile server without CORS refuses a crossOrigin request: load it plainly once (drawn untoned → CSS fallback)
        img.removeAttribute("crossorigin");
        img.src = url;
        return;
      }
      done(new Error("tile failed"), canvas);
    };
    img.src = url;
    return canvas;
  },
});

/**
 * Drop-in replacement for `L.tileLayer(TILE_CONFIG.url, …)`. Returns the layer; call `.addTo(map)` as usual.
 * The theme observer is removed with the layer.
 */
export function tonedTileLayer(options: L.TileLayerOptions = {}): L.TileLayer {
  const layer = new (TonedTileLayer as unknown as new (url: string, o: L.TileLayerOptions) => L.TileLayer)(TILE_CONFIG.url, {
    attribution: TILE_CONFIG.attribution,
    maxZoom: TILE_CONFIG.maxZoom,
    crossOrigin: "anonymous",
    ...options,
  });
  let observer: MutationObserver | null = null;
  layer.on("tileabort", (e: L.TileEvent) => {
    const img = (e.tile as unknown as TonedCanvas)._ssImg;
    if (img) {
      img.onload = null;
      img.onerror = null;
      img.src = "";
    }
  });
  layer.on("add", () => {
    observer?.disconnect();
    observer = new MutationObserver(() => {
      const theme = currentMapTheme();
      const pane = layer.getContainer();
      pane?.querySelectorAll<TonedCanvas>("canvas.leaflet-tile").forEach((cv) => {
        if (cv._ssImg?.complete && cv._ssImg.naturalWidth > 0 && cv._ssTheme !== theme) paint(cv, cv._ssImg, theme);
      });
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  });
  layer.on("remove", () => {
    observer?.disconnect();
    observer = null;
  });
  return layer;
}
