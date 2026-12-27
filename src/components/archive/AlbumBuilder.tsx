"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { albumChrono, albumStats, buildAlbumHtml, featuredTracks, memoryPlace } from "@/lib/album";
import { monthRangeLabel } from "@/lib/domain/collections";
import { memoryTitle } from "@/lib/domain/drops";
import { formatDate } from "@/lib/domain/time";
import type { Soundmark } from "@/lib/domain/types";
import { albumMix, albumRange, canvasToBlob, renderFrame } from "@/lib/mood/album";
import { shareImage } from "@/lib/share";
import { KeepsakeOffers } from "../business/Keepsakes";
import { memoryDepth, songKey } from "@/lib/mood/intensity";
import { CARD_TEMPLATES, LABELS, type AlbumFrame, type AlbumFrameData, type CardTemplate, type CardTrack, type Drawable } from "@/lib/mood/renderer";
import { core, moodKey, planAlbum, type MoodKey, type ThemeName } from "@/lib/mood/rules";
import { blobToDataUrl } from "@/lib/photos/image";
import { downloadBlob } from "@/lib/shareCard";
import { useApp } from "../AppProvider";
import { BackButton, Button, ButtonLink, cx, Empty, Icon, Notice, PageIntro, Panel, SongArt, Spinner } from "../ui";
import { AlbumView } from "./AlbumView";

type Step = "select" | "design" | "preview";

const FRAMES: { id: AlbumFrame; label: string; size: string; file: string }[] = [
  { id: "cover", label: "Album cover", size: "2048 × 2048", file: "Cover" },
  { id: "card", label: "Share card", size: "1080 × 1920", file: "Share_Card" },
  { id: "banner", label: "Banner", size: "1920 × 1080", file: "Banner" },
];

/**
 * Three to five featured songs for the share card: one song each, taken round-robin across the album's feelings
 * (largest share first), newest memory first within a feeling.
 */

/**
 * Select memories → Title & art → Album & export.
 * Art = mood kit v2 recipe B: the selected memories' feeling mix as colour blobs (each blob is that feeling's
 * orb), blurred and grained. Cover / share card (Mood, Vinyl or Memory Edition) / banner are rendered on this
 * device; nothing is uploaded. Private notes and photos reach an export only when the person ticks them.
 */
export function AlbumBuilder() {
  const { data, dataLoading, resolvePhoto, log, toast, theme: appTheme } = useApp();
  const router = useRouter();
  const all = useMemo(() => albumChrono(data?.soundmarks ?? []), [data]);
  const [step, setStep] = useState<Step>("select");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState("A life in music");
  const [subtitle, setSubtitle] = useState("");
  const [artTheme, setArtTheme] = useState<ThemeName>("day");
  const [withPhotos, setWithPhotos] = useState(false);
  const [withNotes, setWithNotes] = useState(false);
  const [template, setTemplate] = useState<CardTemplate>("mood");
  const [html, setHtml] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [cards, setCards] = useState<Partial<Record<CardTemplate, string>>>({});
  const [busyFrame, setBusyFrame] = useState<AlbumFrame | null>(null);
  const [photo, setPhoto] = useState<Drawable | null>(null);
  const printFrame = useRef<HTMLIFrameElement>(null);
  const inited = useRef(false);

  useEffect(() => {
    if (!inited.current && all.length) {
      inited.current = true;
      setSelected(new Set(all.map((m) => m.id)));
      setSubtitle(monthRangeLabel(all) ?? "");
      setArtTheme(appTheme);
    }
  }, [all, appTheme]);

  const chosen = useMemo(() => all.filter((m) => selected.has(m.id)), [all, selected]);
  const stats = albumStats(chosen);
  const mix = useMemo(() => albumMix(chosen), [chosen]);
  const shown = useMemo(() => planAlbum(mix).shares, [mix]);
  const order = useMemo(() => mix.map((m) => m.key), [mix]);
  const photoMemory = useMemo(() => chosen.find((m) => m.photoPath) ?? null, [chosen]);
  const quote = useMemo(() => {
    if (!withNotes) return null;
    const m = (photoMemory?.note ? photoMemory : null) ?? chosen.find((x) => x.note?.trim());
    const n = m?.note?.trim() ?? "";
    return n ? (n.length > 140 ? `${n.slice(0, 137).trimEnd()}…` : n) : null;
  }, [withNotes, photoMemory, chosen]);

  // the Memory Edition's photo — loaded only when the person chose to include photos
  useEffect(() => {
    let live = true;
    setPhoto(null);
    if (!withPhotos || !photoMemory?.photoPath) return;
    (async () => {
      try {
        const url = await resolvePhoto(photoMemory.photoPath!);
        if (!url) return;
        const bmp = await createImageBitmap(await (await fetch(url)).blob());
        if (live) setPhoto(bmp);
      } catch {
        /* the card falls back to the art */
      }
    })();
    return () => {
      live = false;
    };
  }, [withPhotos, photoMemory, resolvePhoto]);

  const frameData: AlbumFrameData = useMemo(
    () => ({ title: title.trim() || "My Soundscape", range: albumRange(chosen), songs: stats.songs, places: stats.places, mix }),
    [title, chosen, stats.songs, stats.places, mix],
  );
  const cardData = useMemo(
    () => (t: CardTemplate): AlbumFrameData => ({
      ...frameData, template: t, tracks: featuredTracks(chosen, order), memories: chosen.length,
      photo: t === "memory" && withPhotos ? photo : null, quote: t === "memory" ? quote : null,
    }),
    [frameData, chosen, order, withPhotos, photo, quote],
  );

  // live cover + the three share-card editions (debounced; the blurred art is cached per size)
  useEffect(() => {
    if (step === "select" || chosen.length === 0) return;
    let live = true;
    const urls: string[] = [];
    const t = setTimeout(async () => {
      try {
        const cv = await renderFrame("cover", frameData, artTheme);
        const url = URL.createObjectURL(await canvasToBlob(cv, "image/jpeg", 0.9));
        urls.push(url);
        if (!live) return;
        setCoverUrl(url);
        const next: Partial<Record<CardTemplate, string>> = {};
        for (const tpl of CARD_TEMPLATES) {
          const card = await renderFrame("card", cardData(tpl.id), artTheme);
          const u = URL.createObjectURL(await canvasToBlob(card, "image/jpeg", 0.86));
          urls.push(u);
          if (!live) return;
          next[tpl.id] = u;
          setCards({ ...next });
        }
      } catch {
        if (live) setError("The album art couldn't be drawn on this device.");
      }
    }, 260);
    return () => {
      live = false;
      clearTimeout(t);
      // previews are replaced, not accumulated
      setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 30_000);
    };
  }, [step, frameData, cardData, artTheme, chosen.length]);

  const fileBase = (title.trim() || "My_Soundscape").replace(/[^\w가-힣]+/g, "_").slice(0, 50);

  const build = async () => {
    setBuilding(true);
    setError(null);
    try {
      const photos: Record<string, string> = {};
      if (withPhotos) {
        for (const m of chosen) {
          if (!m.photoPath) continue;
          const url = await resolvePhoto(m.photoPath);
          if (url) photos[m.id] = await blobToDataUrl(await (await fetch(url)).blob());
        }
      }
      const cover = await renderFrame("cover", frameData, artTheme);
      const coverData = await blobToDataUrl(await canvasToBlob(cover, "image/jpeg", 0.86));
      setHtml(buildAlbumHtml({
        title: frameData.title, subtitle: subtitle.trim(), memories: chosen, photos, includeNotes: withNotes, generatedAt: new Date(),
        art: { cover: coverData, theme: artTheme },
      }));
      setStep("preview");
      log("album_previewed", { memories: chosen.length, photos: Object.keys(photos).length, theme: artTheme });
    } catch {
      setError("Some photos or the album art couldn't be included. Try again, or turn photos off.");
    } finally {
      setBuilding(false);
    }
  };

  const downloadFrame = async (f: AlbumFrame) => {
    setBusyFrame(f);
    setError(null);
    try {
      const cv = await renderFrame(f, f === "card" ? cardData(template) : frameData, artTheme);
      const blob = await canvasToBlob(cv, "image/png");
      const meta = FRAMES.find((x) => x.id === f)!;
      downloadBlob(`${fileBase}_${meta.file}${f === "card" ? `_${template}` : ""}_${artTheme}.png`, blob);
      log("album_exported", { format: f === "card" ? `png_card_${template}` : `png_${f}`, memories: chosen.length, theme: artTheme });
    } catch {
      setError("That image couldn't be created on this device.");
    } finally {
      setBusyFrame(null);
    }
  };

  /** The share card straight to the phone's share sheet (Instagram Stories, KakaoTalk…); a download elsewhere. */
  const shareCard = async () => {
    setBusyFrame("card");
    setError(null);
    try {
      const cv = await renderFrame("card", cardData(template), artTheme);
      const blob = await canvasToBlob(cv, "image/png");
      const r = await shareImage(blob, `${fileBase}_Share_Card_${template}_${artTheme}.png`, { title: frameData.title, text: `${frameData.title} — made with Soundscape` });
      log("album_exported", { format: `share_card_${template}`, outcome: r, memories: chosen.length, theme: artTheme });
      if (r === "downloaded") toast("Saved the card — post it from your photos.");
    } catch {
      setError("That image couldn't be created on this device.");
    } finally {
      setBusyFrame(null);
    }
  };

  const exportHtml = () => {
    if (!html) return;
    downloadBlob(`${fileBase}_Soundscape_Album.html`, new Blob([html], { type: "text/html" }));
    log("album_exported", { format: "html", memories: chosen.length });
  };
  const printPdf = () => {
    const w = printFrame.current?.contentWindow;
    if (!w) return;
    w.focus();
    w.print();
    log("album_exported", { format: "print_dialog", memories: chosen.length });
  };

  if (!data && dataLoading) return <div className="py-20 text-center"><Spinner /></div>;

  const privacyNote = withNotes || withPhotos
    ? `Exports include the ${[withNotes && "notes", withPhotos && "photos"].filter(Boolean).join(" and ")} you chose. Share them only if you mean to.`
    : "Exports leave out your private notes and photos (you can include them in step 2).";

  return (
    <div className="mx-auto max-w-5xl pb-10">
      <BackButton onClick={() => (step === "select" ? router.push("/archive") : setStep(step === "preview" ? "design" : "select"))} label={step === "select" ? "My archive" : "Back"} />
      <PageIntro eyebrow="Memory Album · personal edition" title="Make memories worth keeping." subtitle="Turn a chapter of your life into a personal music album — its art is drawn from the feelings in the memories you choose." />

      <ol className="mb-5 flex flex-wrap gap-2 text-[12px] font-semibold" aria-label="Steps">
        {(["select", "design", "preview"] as Step[]).map((s, i) => (
          <li key={s} className={cx("tag", step === s && "!bg-primary !text-on-primary")}>{i + 1}. {s === "select" ? "Select memories" : s === "design" ? "Title & art" : "Album & export"}</li>
        ))}
      </ol>

      {all.length === 0 ? (
        <Empty>Save a few memories first — your album is made only from them. <ButtonLink href="/capture" small className="ml-2">Capture a song</ButtonLink></Empty>
      ) : step === "select" ? (
        <Panel className="grid gap-3 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[22px]">Choose memories <span className="text-muted">· {chosen.length} of {all.length}</span></h2>
            <div className="flex gap-2">
              <Button small variant="ghost" onClick={() => setSelected(new Set(all.map((m) => m.id)))}>Select all</Button>
              <Button small variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
            </div>
          </div>
          <div className="max-h-[520px] overflow-auto">
            {all.map((m) => {
              const on = selected.has(m.id);
              return (
                <label key={m.id} className="flex min-h-[64px] items-center gap-3 border-b border-line py-2 last:border-b-0">
                  <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={on}
                    onChange={() => setSelected((s) => { const n = new Set(s); if (on) n.delete(m.id); else n.add(m.id); return n; })} />
                  <SongArt track={m.track} emotion={m.emotion} depth={memoryDepth(m)} size={46} />
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-[14px]">{memoryTitle(m)}</b>
                    <span className="meta">{m.pickup ? `Picked up · ${m.pickup.placeName}` : m.placeLabel ?? "Unplaced"} · {formatDate(m.capturedAt)}{m.photoPath ? " · photo" : ""}</span>
                  </span>
                </label>
              );
            })}
          </div>
          <Button onClick={() => setStep("design")} disabled={chosen.length === 0}>Next: title & art <Icon name="arrow" className="h-4 w-4" /></Button>
        </Panel>
      ) : step === "design" ? (
        <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
          <Panel className="grid content-start gap-4 p-5">
            <label className="grid gap-1.5 text-[13px] font-semibold">Album title
              <input className="input font-normal" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="grid gap-1.5 text-[13px] font-semibold">Subtitle (optional)
              <input className="input font-normal" maxLength={80} value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="e.g. Fall semester at KAIST" />
            </label>
            <fieldset>
              <legend className="mb-2 text-[13px] font-semibold">Art colours</legend>
              <div role="radiogroup" aria-label="Art theme" className="flex w-max gap-1 rounded-[12px] bg-soft p-1">
                {(["day", "night"] as ThemeName[]).map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={artTheme === t} onClick={() => setArtTheme(t)}
                    className={cx("mono min-h-9 rounded-[10px] px-4 text-[12.5px]", artTheme === t ? "bg-surface text-ink" : "text-muted")}>
                    {t === "day" ? "Day" : "Night"}
                  </button>
                ))}
              </div>
            </fieldset>
            <div>
              <div className="mb-2 text-[13px] font-semibold">Feelings in this album</div>
              <div className="mood-mix" role="img" aria-label={`Feelings: ${shown.map((m) => `${LABELS[m.key]} ${Math.round(m.share * 100)}%`).join(", ")}`}>
                {shown.map((m) => <span key={m.key} style={{ flexGrow: m.share, flexBasis: 0, background: core(m.key, 4) }} />)}
              </div>
              <p className="mono mt-2 text-[11.5px] text-muted">{shown.map((m) => `${LABELS[m.key]} ${Math.round(m.share * 100)}%`).join(" · ")}</p>
              <p className="meta mt-1">Each colour is a feeling you recorded; bigger blobs = more memories. Feelings under 8% are left out of the art.</p>
            </div>
            <fieldset className="grid gap-1">
              <legend className="mb-1 text-[13px] font-semibold">Private details in exports</legend>
              <label className="flex min-h-11 items-center gap-3 text-[14px]">
                <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={withNotes} onChange={(e) => setWithNotes(e.target.checked)} />
                Include my notes ({chosen.filter((m) => m.note?.trim()).length})
              </label>
              <label className="flex min-h-11 items-center gap-3 text-[14px]">
                <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={withPhotos} onChange={(e) => setWithPhotos(e.target.checked)} />
                Include my photos ({chosen.filter((m) => m.photoPath).length})
              </label>
              <p className="meta">Off by default. Your album view on this device always shows them; the HTML file and the share card include them only when ticked.</p>
            </fieldset>
            {error && <Notice tone="error">{error}</Notice>}
            <Button onClick={build} disabled={building}>{building ? "Building your album…" : "Preview my album"}</Button>
          </Panel>
          <div className="grid content-start gap-4">
            <Panel className="grid content-start gap-3 p-4">
              <div className="flex justify-between"><span className="eyebrow">Album cover · 2048²</span><span className="meta">{artTheme === "day" ? "Day" : "Night"}</span></div>
              <div className="relative aspect-square overflow-hidden rounded-[16px] bg-soft">
                {coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={coverUrl} alt={`Album cover preview: ${frameData.title}`} className="block h-full w-full" />
                ) : (
                  <div className="grid h-full place-items-center"><Spinner label="Drawing your album art…" /></div>
                )}
              </div>
              <p className="meta">{stats.songs} songs · {stats.places} places · {stats.memories} memories{subtitle ? ` · ${subtitle}` : ""}</p>
            </Panel>
            <Panel className="grid gap-3 p-4">
              <span className="eyebrow">Share card · 1080 × 1920</span>
              <TemplatePicker value={template} onChange={setTemplate} cards={cards} />
            </Panel>
          </div>
        </div>
      ) : (
        <div className="grid gap-4">
          <Notice tone="private">{privacyNote} Everything is generated on your device; nothing is uploaded or published.</Notice>
          <AlbumView
            title={frameData.title} subtitle={subtitle.trim()} range={frameData.range} theme={artTheme} coverUrl={coverUrl}
            memories={chosen} shares={shown} stats={stats}
            actions={
              <div className="grid gap-5">
                <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:items-start">
                  <div className="grid gap-3">
                    <h3 className="album-label">Keep & share</h3>
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => void shareCard()} disabled={busyFrame !== null}><Icon name="share" className="h-4 w-4" /> Share card</Button>
                      <Button variant="secondary" onClick={exportHtml}><Icon name="download" className="h-4 w-4" /> Download album (HTML)</Button>
                      <Button variant="secondary" onClick={printPdf}>Print / Save as PDF</Button>
                    </div>
                    <div className="grid gap-2" role="group" aria-label="Download images">
                      {FRAMES.map((f) => (
                        <Button key={f.id} variant="ghost" onClick={() => void downloadFrame(f.id)} disabled={busyFrame !== null}>
                          <Icon name="download" className="h-4 w-4" />
                          {busyFrame === f.id ? "Drawing…" : `${f.label}${f.id === "card" ? ` · ${CARD_TEMPLATES.find((t) => t.id === template)!.label}` : ""} (PNG)`}
                          <span className="meta ml-1">{f.size}</span>
                        </Button>
                      ))}
                    </div>
                    <p className="meta">“Save as PDF” uses your browser&apos;s print dialog. The HTML file opens in any browser, offline. The share card is sized for stories (9:16).</p>
                  </div>
                  <div className="grid gap-2">
                    <h3 className="album-label">Share card</h3>
                    <TemplatePicker value={template} onChange={setTemplate} cards={cards} />
                  </div>
                </div>
                {error && <Notice tone="error">{error}</Notice>}
              </div>
            }
          />
          {html && <iframe ref={printFrame} title="Memory Album print copy" srcDoc={html} className="pointer-events-none fixed -left-[9999px] top-0 h-[1px] w-[1px] opacity-0" tabIndex={-1} aria-hidden />}
        </div>
      )}

      <KeepsakeOffers
        spec={{ tracks: chosen.length, template, theme: artTheme, notes: withNotes, photos: withPhotos, title: title.slice(0, 60) }}
        album={{
          title: title.trim() || "My Memory Album",
          subtitle: subtitle.trim() || null,
          coverUrl,
          tracks: albumChrono(chosen).filter((m) => m.track).map((m) => ({ title: m.track!.title, artist: m.track!.artist, key: moodKey(m.emotion), place: memoryPlace(m), at: m.capturedAt })),
          range: chosen.length ? albumRange(albumChrono(chosen)) : null,
          stats: { songs: albumStats(chosen).songs, places: albumStats(chosen).places, memories: chosen.length },
        }}
        tone={dominantKey(chosen)}
      />
    </div>
  );
}

function TemplatePicker({ value, onChange, cards }: { value: CardTemplate; onChange: (t: CardTemplate) => void; cards: Partial<Record<CardTemplate, string>> }) {
  return (
    <div className="card-tpls" role="radiogroup" aria-label="Share card design">
      {CARD_TEMPLATES.map((t) => (
        <button key={t.id} type="button" role="radio" aria-checked={value === t.id} className="card-tpl" onClick={() => onChange(t.id)}>
          <span className="card-tpl-img">
            {cards[t.id] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={cards[t.id]} src={cards[t.id]} alt={`${t.label} preview`} />
            ) : (
              <span className="grid h-full place-items-center"><Spinner /></span>
            )}
          </span>
          <b className="text-[12.5px] leading-tight">{t.label}</b>
          <span className="text-[11px] leading-tight opacity-70">{t.blurb}</span>
        </button>
      ))}
    </div>
  );
}

/** The album's main feeling (for keepsake previews). */
function dominantKey(ms: Soundmark[]): MoodKey {
  const n = new Map<MoodKey, number>();
  for (const m of ms) if (m.emotion) n.set(moodKey(m.emotion), (n.get(moodKey(m.emotion)) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "calm";
}
