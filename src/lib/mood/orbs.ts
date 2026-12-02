"use client";

/**
 * Browser-side orb pipeline: colour layer → renderOrb() (progressive edge blur + grain) → cached blob URL.
 * One render per (emotion, depth, CSS size, device pixel ratio). Colour layers come in size tiers that were
 * downsampled once from the 2048² originals (Lanczos, premultiplied alpha), so a 56 px pin never decodes a
 * 16 MB bitmap.
 */
import { useEffect, useState } from "react";
import { renderOrb, type Drawable } from "./renderer";
import type { Depth, MoodKey } from "./rules";

const TIERS = [256, 512, 1024, 2048] as const;
export const GRAIN_URL = "/mood/grain/grain-512.png";

export function layerUrl(key: MoodKey, depth: Depth, devicePx = 2048) {
  const tier = TIERS.find((t) => t >= devicePx) ?? 2048;
  return `/mood/orbs/${tier}/${key}-${depth}.png`;
}

const images = new Map<string, Promise<HTMLImageElement>>();
export function loadImage(src: string): Promise<HTMLImageElement> {
  let p = images.get(src);
  if (!p) {
    p = new Promise((res, rej) => {
      const im = new Image();
      im.crossOrigin = "anonymous";
      im.decoding = "async";
      im.onload = () => res(im);
      im.onerror = () => {
        images.delete(src);
        rej(new Error(`Couldn't load ${src}`));
      };
      im.src = src;
    });
    images.set(src, p);
  }
  return p;
}

export const loadGrain = () => loadImage(GRAIN_URL);
export const loadLayer = (key: MoodKey, depth: Depth, devicePx = 2048) => loadImage(layerUrl(key, depth, devicePx));

/** Device pixel ratio used for orb rendering (1–3, quarter steps so the cache stays small). */
export function currentDpr() {
  if (typeof window === "undefined") return 2;
  return Math.min(3, Math.max(1, Math.round((window.devicePixelRatio || 1) * 4) / 4));
}

const canvases = new Map<string, Promise<HTMLCanvasElement>>();
const urls = new Map<string, string>();
const pending = new Map<string, Promise<string>>();
const okey = (key: MoodKey, depth: Depth, css: number, dpr: number) => `${key}-${depth}-${css}-${dpr}`;

export function orbCanvas(key: MoodKey, depth: Depth, css: number, dpr = currentDpr()): Promise<HTMLCanvasElement> {
  const k = okey(key, depth, css, dpr);
  let p = canvases.get(k);
  if (!p) {
    p = Promise.all([loadLayer(key, depth, css * dpr), loadGrain()]).then(([layer, grain]) =>
      renderOrb(layer as Drawable, { cssSize: css, dpr, key, grain }),
    );
    p.catch(() => canvases.delete(k));
    canvases.set(k, p);
  }
  return p;
}

/** Blob URL of a rendered orb (cached for the session). */
export function orbUrl(key: MoodKey, depth: Depth, css: number, dpr = currentDpr()): Promise<string> {
  const k = okey(key, depth, css, dpr);
  const done = urls.get(k);
  if (done) return Promise.resolve(done);
  let p = pending.get(k);
  if (!p) {
    p = orbCanvas(key, depth, css, dpr).then(
      (cv) =>
        new Promise<string>((res, rej) =>
          cv.toBlob((b) => {
            if (!b) return rej(new Error("toBlob failed"));
            const u = URL.createObjectURL(b);
            urls.set(k, u);
            pending.delete(k);
            res(u);
          }, "image/png"),
        ),
    );
    p.catch(() => pending.delete(k));
    pending.set(k, p);
  }
  return p;
}

/** Synchronous lookup for code that builds HTML strings (map markers). null until rendered. */
export function peekOrbUrl(key: MoodKey, depth: Depth, css: number, dpr = currentDpr()) {
  return urls.get(okey(key, depth, css, dpr)) ?? null;
}

/** Render a batch of orbs; resolves when all are ready (failures are ignored — callers fall back). */
export async function prepareOrbs(specs: { key: MoodKey; depth: Depth; css: number }[], dpr = currentDpr()) {
  const seen = new Set<string>();
  await Promise.all(
    specs
      .filter((s) => {
        const k = okey(s.key, s.depth, s.css, dpr);
        if (seen.has(k) || urls.has(k)) return false;
        seen.add(k);
        return true;
      })
      .map((s) => orbUrl(s.key, s.depth, s.css, dpr).catch(() => null)),
  );
}

/** React: the orb's URL, or null while it renders. */
export function useOrbUrl(key: MoodKey, depth: Depth, css: number): string | null {
  const [state, setState] = useState<{ k: string; url: string | null }>({ k: "", url: null });
  const [dpr, setDpr] = useState(2);
  useEffect(() => setDpr(currentDpr()), []);
  const k = okey(key, depth, css, dpr);
  useEffect(() => {
    let live = true;
    const ready = urls.get(k);
    if (ready) {
      setState({ k, url: ready });
      return;
    }
    orbUrl(key, depth, css, dpr)
      .then((u) => live && setState({ k, url: u }))
      .catch(() => live && setState({ k, url: null }));
    return () => {
      live = false;
    };
  }, [k, key, depth, css, dpr]);
  return state.k === k ? state.url : (urls.get(k) ?? null);
}

/** Resolve CSS font families for canvas text (next/font gives hashed family names via CSS variables). */
export async function canvasFonts(): Promise<{ mono: string; sans: string }> {
  const css = getComputedStyle(document.documentElement);
  const fallback = '"Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';
  const mono = `${css.getPropertyValue("--font-geist-mono").trim() || '"Geist Mono", ui-monospace'}, ${fallback}`;
  const sans = `${css.getPropertyValue("--font-geist-sans").trim() || '"Geist", system-ui'}, ${fallback}`;
  try {
    await Promise.all([document.fonts.load(`700 40px ${mono}`), document.fonts.load(`500 40px ${mono}`), document.fonts.load(`400 40px ${sans}`)]);
  } catch {
    /* fall back to whatever is available */
  }
  return { mono, sans };
}
