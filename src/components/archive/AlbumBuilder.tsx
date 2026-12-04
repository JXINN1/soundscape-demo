"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { albumChrono, albumStats, buildAlbumHtml } from "@/lib/album";
import { monthRangeLabel } from "@/lib/domain/collections";
import { memoryTitle } from "@/lib/domain/drops";
import { formatDate } from "@/lib/domain/time";
import { albumMix, albumRange, canvasToBlob, renderFrame } from "@/lib/mood/album";
import { LABELS, type AlbumFrame, type AlbumFrameData } from "@/lib/mood/renderer";
import { core, planAlbum, type ThemeName } from "@/lib/mood/rules";
import { blobToDataUrl } from "@/lib/photos/image";
import { downloadBlob } from "@/lib/shareCard";
import { useApp } from "../AppProvider";
import { BackButton, Button, ButtonLink, cx, Empty, Icon, Notice, PageIntro, Panel, SongArt, Spinner } from "../ui";
import { memoryDepth } from "@/lib/mood/intensity";

type Step = "select" | "design" | "preview";

const FRAMES: { id: AlbumFrame; label: string; size: string; file: string }[] = [
  { id: "cover", label: "Album cover", size: "2048 × 2048", file: "Cover" },
  { id: "card", label: "Share card", size: "1080 × 1920", file: "Share_Card" },
  { id: "banner", label: "Banner", size: "1920 × 1080", file: "Banner" },
];

/**
 * Select Memories → Title & art → Preview → Export.
 * Art = mood kit v2 recipe B: the selected memories' feeling mix as colour blobs (each blob is that feeling's
 * orb), blurred and grained. Cover / share card / banner are rendered on this device; nothing is uploaded.
 */
export function AlbumBuilder() {
  const { data, dataLoading, resolvePhoto, log, theme: appTheme } = useApp();
  const router = useRouter();
  const all = useMemo(() => albumChrono(data?.soundmarks ?? []), [data]);
  const [step, setStep] = useState<Step>("select");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState("A life in music");
  const [subtitle, setSubtitle] = useState("");
  const [artTheme, setArtTheme] = useState<ThemeName>("day");
  const [withPhotos, setWithPhotos] = useState(true);
  const [html, setHtml] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Partial<Record<AlbumFrame, string>>>({});
  const [busyFrame, setBusyFrame] = useState<AlbumFrame | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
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
  const frameData: AlbumFrameData = useMemo(
    () => ({ title: title.trim() || "My Soundscape", range: albumRange(chosen), songs: stats.songs, places: stats.places, mix }),
    [title, chosen, stats.songs, stats.places, mix],
  );

  // Live cover preview (debounced; the blurred art is cached, so typing only redraws the text)
  const coverUrl = previews.cover ?? null;
  useEffect(() => {
    if (step !== "design" || chosen.length === 0) return;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const cv = await renderFrame("cover", frameData, artTheme);
        const url = URL.createObjectURL(await canvasToBlob(cv, "image/jpeg", 0.9));
        if (!live) return URL.revokeObjectURL(url);
        setPreviews((p) => {
          if (p.cover) URL.revokeObjectURL(p.cover);
          return { cover: url };
        });
      } catch {
        if (live) setError("The album art couldn't be drawn on this device.");
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [step, frameData, artTheme, chosen.length]);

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
      const banner = await renderFrame("banner", frameData, artTheme);
      const bannerUrl = await blobToDataUrl(await canvasToBlob(banner, "image/jpeg", 0.88));
      setHtml(buildAlbumHtml({ title: frameData.title, subtitle: subtitle.trim(), memories: chosen, photos, generatedAt: new Date(), art: { banner: bannerUrl, theme: artTheme } }));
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
      const cv = await renderFrame(f, frameData, artTheme);
      const blob = await canvasToBlob(cv, "image/png");
      const meta = FRAMES.find((x) => x.id === f)!;
      downloadBlob(`${fileBase}_${meta.file}_${artTheme}.png`, blob);
      log("album_exported", { format: `png_${f}`, memories: chosen.length, theme: artTheme });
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
    const w = frame.current?.contentWindow;
    if (!w) return;
    w.focus();
    w.print();
    log("album_exported", { format: "print_dialog", memories: chosen.length });
  };

  if (!data && dataLoading) return <div className="py-20 text-center"><Spinner /></div>;

  return (
    <div className="mx-auto max-w-4xl pb-10">
      <BackButton onClick={() => (step === "select" ? router.push("/archive") : setStep(step === "preview" ? "design" : "select"))} label={step === "select" ? "My archive" : "Back"} />
      <PageIntro eyebrow="Memory Album · personal edition" title="Make memories worth keeping." subtitle="Turn a chapter of your life into a personal music album — its art is drawn from the feelings in the memories you choose." />

      <ol className="mb-5 flex flex-wrap gap-2 text-[12px] font-semibold" aria-label="Steps">
        {(["select", "design", "preview"] as Step[]).map((s, i) => (
          <li key={s} className={cx("tag", step === s && "!bg-primary !text-on-primary")}>{i + 1}. {s === "select" ? "Select memories" : s === "design" ? "Title & art" : "Preview & export"}</li>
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
            <label className="flex min-h-11 items-center gap-3 text-[14px]">
              <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={withPhotos} onChange={(e) => setWithPhotos(e.target.checked)} />
              Include my photos in the album ({chosen.filter((m) => m.photoPath).length})
            </label>
            {error && <Notice tone="error">{error}</Notice>}
            <Button onClick={build} disabled={building}>{building ? "Building preview…" : "Preview my album"}</Button>
          </Panel>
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
        </div>
      ) : (
        <div className="grid gap-4">
          <Notice tone="private">This album includes the private notes{withPhotos ? " and photos" : ""} you selected. It&apos;s generated on your device; nothing is uploaded or published.</Notice>
          <div className="flex flex-wrap gap-2">
            <Button onClick={exportHtml}><Icon name="download" className="h-4 w-4" /> Download album (HTML)</Button>
            <Button variant="secondary" onClick={printPdf}>Print / Save as PDF</Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Download images">
            {FRAMES.map((f) => (
              <Button key={f.id} variant="ghost" onClick={() => void downloadFrame(f.id)} disabled={busyFrame !== null}>
                <Icon name="download" className="h-4 w-4" /> {busyFrame === f.id ? "Drawing…" : `${f.label} (PNG)`}
                <span className="meta ml-1">{f.size}</span>
              </Button>
            ))}
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <p className="meta">“Save as PDF” uses your browser&apos;s print dialog (choose “Save as PDF” as the destination). The HTML file opens in any browser, offline. The share card is sized for stories (9:16).</p>
          {html && <iframe ref={frame} title="Memory Album preview" srcDoc={html} className={cx("h-[78vh] w-full rounded-2xl border border-line", artTheme === "night" ? "bg-[#241C17]" : "bg-white")} />}
        </div>
      )}

      <ProductInterest />
    </div>
  );
}

const PRODUCTS = [
  { id: "digital_edition", name: "Digital Soundscape Edition", price: "₩4,900", unit: "per edition", body: "A high-resolution designed album from a chapter of your life." },
  { id: "nfc_tag", name: "NFC Memory Tag", price: "₩9,900", unit: "per tag", body: "A physical tag that opens a chosen collection when tapped with a phone." },
  { id: "printed_album", name: "Printed Memory Album", price: "from ₩19,900", unit: "", body: "Songs, places, photos and words, printed and bound." },
  { id: "plus", name: "Soundscape Plus", price: "₩3,900", unit: "/ month · deferred", body: "Advanced personalization — only if recurring demand is shown." },
];

/** Proposed paid products. Interest is recorded; there is no checkout and nothing is charged. */
export function ProductInterest() {
  const { log } = useApp();
  const [noted, setNoted] = useState<Set<string>>(new Set());
  return (
    <section className="mt-10" aria-labelledby="products-h">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <h2 id="products-h" className="text-[24px]">Keep it as something more</h2>
        <span className="meta">Proposed prices for the beta · payments are not enabled</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {PRODUCTS.map((p) => (
          <Panel key={p.id} className="grid content-start gap-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <b className="text-[15px]">{p.name}</b>
              <span className="tag">Proposed</span>
            </div>
            <p className="text-[22px] font-semibold tracking-[-0.03em]">{p.price} <span className="text-[13px] font-normal text-muted">{p.unit}</span></p>
            <p className="meta">{p.body}</p>
            {noted.has(p.id) ? (
              <p className="text-[13px] font-semibold text-ok" role="status">Interest noted — no order was created and nothing was charged.</p>
            ) : (
              <Button small variant="secondary" onClick={() => { log("premium_interest", { product: p.id }); setNoted((s) => new Set(s).add(p.id)); }}>
                I&apos;d be interested (no order)
              </Button>
            )}
          </Panel>
        ))}
      </div>
    </section>
  );
}
