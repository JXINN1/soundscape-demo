"use client";

/**
 * Memory Album art (mood kit v2, recipe B) in the browser: loads the colour layers the recipe needs, renders the
 * cover / share card / banner frames and caches the blurred art per (mix, theme, size), so typing a title only
 * redraws the text.
 */
import type { Soundmark } from "@/lib/domain/types";
import { canvasFonts, loadGrain, loadLayer } from "./orbs";
import { renderAlbumFrame, type AlbumFrame, type AlbumFrameData, type Drawable } from "./renderer";
import { mixFrom, planAlbum, type Depth, type MoodKey, type ThemeName } from "./rules";

const artCache = new Map<string, HTMLCanvasElement>();

export function albumMix(ms: Soundmark[]) {
  return mixFrom(ms.map((m) => m.emotion));
}

/** "2026.03 — 2026.05" (one month → "2026.03"), local time. */
export function albumRange(ms: Soundmark[]): string {
  if (ms.length === 0) return "";
  const ts = ms.map((m) => Date.parse(m.capturedAt)).filter(Number.isFinite).sort((a, b) => a - b);
  const f = (t: number) => {
    const d = new Date(t);
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}`;
  };
  const a = f(ts[0]);
  const b = f(ts[ts.length - 1]);
  return a === b ? a : `${a} — ${b}`;
}

export async function renderFrame(frame: AlbumFrame, data: AlbumFrameData, theme: ThemeName): Promise<HTMLCanvasElement> {
  const { blobs } = planAlbum(data.mix);
  const need = [...new Set(blobs.map((b) => `${b.key}-${b.depth}`))];
  const [grain, fonts, ...imgs] = await Promise.all([
    loadGrain(),
    canvasFonts(),
    ...need.map((k) => {
      const [key, d] = k.split("-");
      return loadLayer(key as MoodKey, Number(d) as Depth, 2048);
    }),
  ]);
  const layers = new Map(need.map((k, i) => [k, imgs[i] as Drawable]));
  const mixKey = data.mix.map((m) => `${m.key}:${m.share.toFixed(3)}`).join(",");
  return renderAlbumFrame(frame, data, {
    theme,
    grain,
    fonts,
    layers: (k, d) => layers.get(`${k}-${d}`)!,
    artFor: (w, h, render) => {
      const key = `${mixKey}|${theme}|${w}x${h}`;
      let c = artCache.get(key);
      if (!c) {
        c = render();
        if (artCache.size > 12) artCache.clear();
        artCache.set(key, c);
      }
      return c;
    },
  });
}

export function canvasToBlob(cv: HTMLCanvasElement, type = "image/png", quality?: number): Promise<Blob> {
  return new Promise((res, rej) => cv.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't encode the image"))), type, quality));
}
