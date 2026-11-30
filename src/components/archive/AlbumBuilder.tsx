"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { albumChrono, albumStats, buildAlbumHtml } from "@/lib/album";
import { coverDataUrl } from "@/lib/coverArt";
import { dominantEmotion, monthRangeLabel } from "@/lib/domain/collections";
import { memoryTitle } from "@/lib/domain/drops";
import { formatDate } from "@/lib/domain/time";
import { blobToDataUrl } from "@/lib/photos/image";
import { downloadBlob } from "@/lib/shareCard";
import { useApp } from "../AppProvider";
import { BackButton, Button, ButtonLink, cx, Empty, Icon, Notice, PageIntro, Panel, SongArt, Spinner } from "../ui";

type Step = "select" | "design" | "preview";

/** Select Memories → Customize Title → Choose Cover → Preview → Export (HTML / Print → PDF). */
export function AlbumBuilder() {
  const { data, dataLoading, resolvePhoto, log } = useApp();
  const router = useRouter();
  const all = useMemo(() => albumChrono(data?.soundmarks ?? []), [data]);
  const [step, setStep] = useState<Step>("select");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState("A life in music");
  const [subtitle, setSubtitle] = useState("");
  const [variant, setVariant] = useState(1);
  const [withPhotos, setWithPhotos] = useState(true);
  const [html, setHtml] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const inited = useRef(false);

  useEffect(() => {
    if (!inited.current && all.length) {
      inited.current = true;
      setSelected(new Set(all.map((m) => m.id)));
      setSubtitle(monthRangeLabel(all) ?? "");
    }
  }, [all]);

  const chosen = all.filter((m) => selected.has(m.id));
  const stats = albumStats(chosen);
  const emo = dominantEmotion(chosen);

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
      setHtml(buildAlbumHtml({ title: title.trim() || "My Soundscape", subtitle: subtitle.trim(), coverVariant: variant, memories: chosen, photos, generatedAt: new Date() }));
      setStep("preview");
      log("album_previewed", { memories: chosen.length, photos: Object.keys(photos).length });
    } catch {
      setError("Some photos couldn't be included. Try again, or turn photos off.");
    } finally {
      setBuilding(false);
    }
  };

  const exportHtml = () => {
    if (!html) return;
    downloadBlob(`${(title.trim() || "My_Soundscape").replace(/[^\w가-힣]+/g, "_").slice(0, 50)}_Soundscape_Album.html`, new Blob([html], { type: "text/html" }));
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
      <PageIntro eyebrow="Memory Album · personal edition" title="Make memories worth keeping." subtitle="Turn a chapter of your life into a personal music album — built from your real memories, with original cover art." />

      <ol className="mb-5 flex flex-wrap gap-2 text-[12px] font-semibold" aria-label="Steps">
        {(["select", "design", "preview"] as Step[]).map((s, i) => (
          <li key={s} className={cx("tag", step === s && "!bg-primary !text-on-primary")}>{i + 1}. {s === "select" ? "Select memories" : s === "design" ? "Title & cover" : "Preview & export"}</li>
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
                  <SongArt track={m.track} seed={m.id} emotion={m.emotion} size={46} />
                  <span className="min-w-0 flex-1">
                    <b className="block truncate text-[14px]">{memoryTitle(m)}</b>
                    <span className="meta">{m.pickup ? `Picked up · ${m.pickup.placeName}` : m.placeLabel ?? "Unplaced"} · {formatDate(m.capturedAt)}{m.photoPath ? " · photo" : ""}</span>
                  </span>
                </label>
              );
            })}
          </div>
          <Button onClick={() => setStep("design")} disabled={chosen.length === 0}>Next: title & cover <Icon name="arrow" className="h-4 w-4" /></Button>
        </Panel>
      ) : step === "design" ? (
        <div className="grid gap-4 md:grid-cols-[1fr_1fr]">
          <Panel className="grid content-start gap-4 p-5">
            <label className="grid gap-1.5 text-[13px] font-semibold">Album title
              <input className="input font-normal" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="grid gap-1.5 text-[13px] font-semibold">Subtitle (optional)
              <input className="input font-normal" maxLength={80} value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="e.g. Fall semester at KAIST" />
            </label>
            <fieldset>
              <legend className="mb-2 text-[13px] font-semibold">Cover</legend>
              <div role="radiogroup" aria-label="Cover design" className="grid grid-cols-3 gap-2">
                {[0, 1, 2].map((v) => (
                  <button key={v} type="button" role="radio" aria-checked={variant === v} onClick={() => setVariant(v)}
                    className={cx("overflow-hidden rounded-xl border-2", variant === v ? "border-[var(--accent)]" : "border-transparent")}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img alt={`Cover design ${v + 1}`} src={coverDataUrl(title || "My Soundscape", emo, v)} className="block aspect-square w-full" />
                  </button>
                ))}
              </div>
              <p className="meta mt-1.5">Original geometric art in the color of your most-recorded feeling. No licensed artwork or AI image generation.</p>
            </fieldset>
            <label className="flex min-h-11 items-center gap-3 text-[14px]">
              <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={withPhotos} onChange={(e) => setWithPhotos(e.target.checked)} />
              Include my photos ({chosen.filter((m) => m.photoPath).length})
            </label>
            {error && <Notice tone="error">{error}</Notice>}
            <Button onClick={build} disabled={building}>{building ? "Building preview…" : "Preview my album"}</Button>
          </Panel>
          <Panel className="grid content-start gap-3 bg-soft p-6">
            <div className="flex justify-between"><span className="eyebrow">Soundscape Edition</span><span className="meta">Vol. 01</span></div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img alt="" src={coverDataUrl(title || "My Soundscape", emo, variant)} className="mx-auto w-[62%] rounded-xl" />
            <h2 className="break-words text-[32px]">{title || "My Soundscape"}</h2>
            <p className="meta">{stats.songs} songs · {stats.places} places · {stats.feelings} feelings · {stats.memories} memories{subtitle ? ` · ${subtitle}` : ""}</p>
          </Panel>
        </div>
      ) : (
        <div className="grid gap-4">
          <Notice tone="private">This album includes the private notes{withPhotos ? " and photos" : ""} you selected. It&apos;s generated on your device; nothing is uploaded or published.</Notice>
          <div className="flex flex-wrap gap-2">
            <Button onClick={exportHtml}><Icon name="download" className="h-4 w-4" /> Download album (HTML)</Button>
            <Button variant="secondary" onClick={printPdf}>Print / Save as PDF</Button>
          </div>
          <p className="meta">“Save as PDF” uses your browser&apos;s print dialog (choose “Save as PDF” as the destination). The HTML file opens in any browser, offline.</p>
          {html && <iframe ref={frame} title="Memory Album preview" srcDoc={html} className="h-[78vh] w-full rounded-2xl border border-line bg-white" />}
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
