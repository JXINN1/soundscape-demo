"use client";

import { useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { useApp } from "@/components/AppProvider";
import { Button, Notice, PageIntro, Panel, SectionTitle, Spinner } from "@/components/ui";
import { canvasToBlob, renderFrame } from "@/lib/mood/album";
import { canvasFonts, orbCanvas } from "@/lib/mood/orbs";
import { renderReviewSheet, type AlbumFrame, type AlbumFrameData } from "@/lib/mood/renderer";
import { MOOD_KEYS, type Depth, type MoodKey, type ThemeName } from "@/lib/mood/rules";

/** The kit's three album examples (design/mood-kit-v2/reference/example/generator.js). */
const EXAMPLES: AlbumFrameData[] = [
  { title: "Spring on Campus", range: "2026.03 — 2026.05", songs: 42, places: 11, mix: [{ key: "sad", share: 0.6 }, { key: "happy", share: 0.3 }, { key: "romantic", share: 0.1 }] },
  { title: "Summer Rush", range: "2026.06 — 2026.08", songs: 27, places: 6, mix: [{ key: "excited", share: 1 }] },
  { title: "Late Autumn", range: "2026.09 — 2026.11", songs: 33, places: 9, mix: [{ key: "nostalgic", share: 0.45 }, { key: "anger", share: 0.4 }, { key: "unspecified", share: 0.15 }] },
];

async function reviewCanvas(theme: ThemeName) {
  const sizes = [256, 64];
  const orbs = new Map<string, HTMLCanvasElement>();
  await Promise.all(
    MOOD_KEYS.flatMap((k) => ([1, 2, 3, 4] as Depth[]).flatMap((d) => sizes.map(async (s) => orbs.set(`${k}-${d}-${s}`, await orbCanvas(k, d, s, 2))))),
  );
  const fonts = await canvasFonts();
  return renderReviewSheet(theme, { fonts, orb: (k: MoodKey, d: Depth, css: number) => orbs.get(`${k}-${d}-${css}`)! });
}

declare global {
  interface Window {
    __moodLab?: {
      review: (theme: ThemeName) => Promise<string>;
      album: (frame: AlbumFrame, example: number, theme: ThemeName) => Promise<string>;
    };
  }
}

/**
 * Mood kit review page: the kit's orb review sheet and album examples, drawn by the app's own renderer, for
 * side-by-side checks against design/mood-kit-v2/review and album. Fictional example data only.
 */
export default function MoodLabPage() {
  return (
    <AppShell>
      <MoodLab />
    </AppShell>
  );
}

function MoodLab() {
  const { theme: appTheme } = useApp();
  const [theme, setTheme] = useState<ThemeName>("day");
  const [sheet, setSheet] = useState<string | null>(null);
  const [albums, setAlbums] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const inited = useRef(false);

  useEffect(() => {
    if (!inited.current) {
      inited.current = true;
      setTheme(appTheme);
    }
  }, [appTheme]);

  useEffect(() => {
    window.__moodLab = {
      review: async (t) => (await reviewCanvas(t)).toDataURL("image/png"),
      album: async (f, ex, t) => (await renderFrame(f, EXAMPLES[ex - 1], t)).toDataURL("image/png"),
    };
    return () => {
      delete window.__moodLab;
    };
  }, []);

  useEffect(() => {
    let live = true;
    setSheet(null);
    reviewCanvas(theme)
      .then((cv) => canvasToBlob(cv, "image/png"))
      .then((b) => live && setSheet(URL.createObjectURL(b)))
      .catch(() => live && setErr("The review sheet couldn't be drawn."));
    return () => {
      live = false;
    };
  }, [theme]);

  const drawAlbums = async () => {
    setBusy(true);
    setErr(null);
    try {
      const out: Record<string, string> = {};
      for (const [i, ex] of EXAMPLES.entries()) {
        for (const f of ["cover", "card", "banner"] as AlbumFrame[]) {
          const cv = await renderFrame(f, ex, theme);
          out[`${f}-${i + 1}`] = URL.createObjectURL(await canvasToBlob(cv, "image/jpeg", 0.9));
        }
      }
      setAlbums(out);
    } catch {
      setErr("The album examples couldn't be drawn.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pb-10">
      <PageIntro eyebrow="Design QA · mood kit v2" title="Mood kit review" subtitle="The kit's review sheet and album examples, drawn live by this app. Compare with design/mood-kit-v2/review and album." />
      <div role="radiogroup" aria-label="Theme" className="mb-4 flex w-max gap-1 rounded-[12px] bg-soft p-1">
        {(["day", "night"] as ThemeName[]).map((t) => (
          <button key={t} type="button" role="radio" aria-checked={theme === t} onClick={() => setTheme(t)}
            className={`mono min-h-9 rounded-[10px] px-4 text-[12.5px] ${theme === t ? "bg-surface text-ink" : "text-muted"}`}>
            {t === "day" ? "Day" : "Night"}
          </button>
        ))}
      </div>
      {err && <Notice tone="error" className="mb-3">{err}</Notice>}
      <SectionTitle>Orb review · 256 px + 64 px · @2x</SectionTitle>
      <Panel className="overflow-hidden p-0">
        {sheet ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={sheet} alt={`Orb review sheet, ${theme}`} className="block h-auto w-full" />
        ) : (
          <div className="grid h-60 place-items-center"><Spinner label="Rendering 56 orbs…" /></div>
        )}
      </Panel>
      <SectionTitle>Album examples · recipe B</SectionTitle>
      {Object.keys(albums).length === 0 ? (
        <Button onClick={() => void drawAlbums()} disabled={busy}>{busy ? "Drawing 9 images…" : "Draw the 3 examples"}</Button>
      ) : (
        <div className="grid gap-4">
          {EXAMPLES.map((ex, i) => (
            <Panel key={ex.title} className="grid gap-3 p-4 md:grid-cols-[1fr_0.56fr_1.78fr] md:items-start">
              {(["cover", "card", "banner"] as AlbumFrame[]).map((f) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={f} src={albums[`${f}-${i + 1}`]} alt={`${ex.title} ${f}`} className="block h-auto w-full rounded-[12px]" />
              ))}
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
