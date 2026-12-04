/**
 * Base-map tone: the canvas LUT (used on every device) equals the SVG filter tables (fallback), and maps OSM's
 * grey levels to the palette's basemap colours. Plus: the app-added Calm feeling flows through the album plan.
 */
import { describe, expect, it } from "vitest";
import P from "@/lib/mood/palette.json";
import { hexToRgb, planAlbum, mixFrom } from "@/lib/mood/rules";
import { toneLut, tonePixels, toneTables, toneTableValues } from "@/lib/map/tone";

const lutAt = (theme: "day" | "night", g: number) => [...toneLut(theme).slice(g * 3, g * 3 + 3)];
const close = (a: number[], b: number[], tol = 3) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

describe("map tone", () => {
  it("LUT endpoints and table entries match the SVG tables exactly", () => {
    for (const theme of ["day", "night"] as const) {
      const tv = toneTableValues(theme);
      expect(tv[0]).toHaveLength(33);
      expect(toneTables(theme)[0].split(" ")).toHaveLength(33);
      for (const k of [0, 8, 16, 30, 32]) {
        const g = Math.round((k / 32) * 255);
        // grey bytes land between table entries; allow the interpolation step
        expect(close(lutAt(theme, g), tv.map((ch) => Math.round(ch[k] * 255)), 4)).toBe(true);
      }
    }
  });

  it("OSM land (≈0.94) → palette land, roads (1.0) → palette road, in both themes", () => {
    expect(close(lutAt("day", 240), hexToRgb(P.basemap.day.land))).toBe(true);
    expect(close(lutAt("night", 240), hexToRgb(P.basemap.night.land))).toBe(true);
    expect(lutAt("day", 255)).toEqual(hexToRgb(P.basemap.day.road));
    expect(lutAt("night", 255)).toEqual(hexToRgb(P.basemap.night.road));
  });

  it("tonePixels greyscales then maps, keeping alpha", () => {
    const px = new Uint8ClampedArray([240, 240, 240, 255, 255, 0, 0, 128]);
    tonePixels(px, "night");
    expect(close([...px.slice(0, 3)], hexToRgb(P.basemap.night.land))).toBe(true);
    expect(px[3]).toBe(255);
    expect(px[7]).toBe(128);
  });
});

describe("Calm in memory cards (album recipe B)", () => {
  it("mixes Calm by share like every other feeling", () => {
    const { blobs, shares, dominant } = planAlbum(mixFrom(["calm", "calm", "calm", "sad", "sad", "nostalgic"]));
    expect(dominant).toBe("calm");
    expect(shares.map((s) => s.key)).toEqual(["calm", "sad", "nostalgic"]);
    expect(blobs.find((b) => b.key === "calm")!.depth).toBe(4); // 50 %
    const only = planAlbum(mixFrom(["calm", "calm"]));
    expect(only.blobs.map((b) => [b.key, b.depth])).toEqual([["calm", 4], ["calm", 2]]);
  });
});
