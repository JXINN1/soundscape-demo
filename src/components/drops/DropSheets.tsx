"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { Emotion, PublicDrop, ReportReason } from "@/lib/domain/types";
import { NOTE_MAX } from "@/lib/domain/types";
import { RepoError } from "@/lib/repo/types";
import { copyText, downloadBlob, musicCardPng, musicCardSvg } from "@/lib/shareCard";
import { useApp } from "../AppProvider";
import { usePickup } from "../field/PickupContext";
import { Sheet } from "../Sheet";
import { Button, ButtonLink, EmotionPicker, Icon, Notice, Orb, SongArt } from "../ui";
import { TrackRow } from "./DropParts";
import { dropDepth, dropItemDepth } from "@/lib/mood/intensity";

/* ---------------- Pickup (choose items; playlists) ---------------- */

/**
 * Choose which songs of a Drop to save. Items already in the Archive are shown as saved and can't be duplicated;
 * the rest are preselected. The result reports the ACTUAL number of newly saved songs.
 */
export function PickupSheet({ drop, open, onClose, onDone }: { drop: PublicDrop | null; open: boolean; onClose: () => void; onDone?: () => void }) {
  const pickup = usePickup();
  const [selected, setSelected] = useState<number[]>([]);
  const [emotion, setEmotion] = useState<Emotion | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ created: number; existing: number } | null>(null);

  const saved = drop ? pickup.savedSet(drop) : new Set<number>();
  const savedKey = [...saved].sort().join(",");
  useEffect(() => {
    if (open && drop) {
      const have = pickup.savedSet(drop);
      setSelected(drop.items.map((i) => i.position).filter((p) => !have.has(p)));
      setEmotion(drop.emotion); // starts with the Drop's feeling; tap it again to save without one
      setNote("");
      setDone(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, drop?.id]);

  if (!drop) return null;
  const noSongs = drop.items.length === 0;
  const unsaved = drop.items.filter((i) => !saved.has(i.position));
  const n = selected.filter((p) => !saved.has(p)).length;
  const allSaved = noSongs ? saved.has(-1) : unsaved.length === 0;

  const submit = async () => {
    if (busy || (!noSongs && n === 0)) return;
    setBusy(true);
    const res = await pickup.pickUp(drop, noSongs ? [] : selected.filter((p) => !saved.has(p)), { emotion, reflection: note.trim() || null, quiet: true });
    setBusy(false);
    if (res) {
      setDone({ created: res.created.length + res.restored.length, existing: res.existing.length });
      onDone?.();
    }
  };

  return (
    <Sheet open={open} onClose={onClose} label="Pick up songs">
      {done ? (
        <div className="grid gap-4 text-center fade-in">
          <Orb emotion={drop.emotion} depth={dropDepth(drop)} size={80} className="mx-auto pulse" />
          <h2 className="text-[26px]">{done.created > 0 ? "In your Archive." : "Already in your Archive."}</h2>
          <p className="text-muted">
            {done.created === 0 ? "Nothing new was saved." : `${done.created === 1 ? "1 song" : `${done.created} songs`} saved to your private Archive.`}
            {done.existing > 0 ? ` ${done.existing} ${done.existing === 1 ? "was" : "were"} already there.` : ""} The original Drop stays available to others.
          </p>
          <ButtonLink href="/archive?tab=picked" block>View in my Archive</ButtonLink>
          <Button variant="ghost" block onClick={onClose}>Keep exploring</Button>
        </div>
      ) : (
        <>
          <div className="flex items-start gap-3">
            <SongArt seed={drop.id} emotion={drop.emotion} depth={dropDepth(drop)} size={58} />
            <div className="min-w-0">
              <h2 className="break-words text-[24px]">{drop.title}</h2>
              <p className="meta">{drop.place.name} · {drop.contentSource === "curated" ? "Soundscape Picks" : drop.alias || "Anonymous listener"}</p>
            </div>
          </div>
          {allSaved && <Notice tone="info">Everything here is already in your Archive.</Notice>}
          {!allSaved && saved.size > 0 && <Notice tone="info">{saved.size} of {drop.items.length} already in your Archive — choose from the rest.</Notice>}
          <div>
            {noSongs ? (
              <p className="meta">The song wasn&apos;t identified. You&apos;ll keep the moment and can add the song later.</p>
            ) : (
              <fieldset>
                <legend className="mb-1 text-[13px] font-semibold">Choose songs</legend>
                {drop.items.map((t, i) => {
                  const isSaved = saved.has(t.position);
                  const checked = isSaved || selected.includes(t.position);
                  return (
                    <TrackRow
                      key={t.position}
                      track={t}
                      index={i}
                      emotion={drop.emotion}
                      depth={dropItemDepth(drop, t)}
                      from="pickup_sheet"
                      trailing={
                        isSaved ? (
                          <span className="tag inline-flex items-center gap-1"><Icon name="check" className="h-3.5 w-3.5" /> In Archive</span>
                        ) : (
                          <input
                            type="checkbox"
                            className="h-5 w-5 accent-[var(--accent)]"
                            checked={checked}
                            aria-label={`Pick up ${t.title}`}
                            onChange={() => setSelected((s) => (checked ? s.filter((x) => x !== t.position) : [...s, t.position]))}
                          />
                        )
                      }
                    />
                  );
                })}
              </fieldset>
            )}
          </div>
          {!allSaved && (
            <div className="grid gap-3 rounded-2xl border border-private-line bg-private p-4">
              <div className="flex items-center justify-between gap-2">
                <b className="text-private-ink">Make it yours</b>
                <span className="tag tag-private"><Icon name="lock" className="h-3 w-3" /> Only you</span>
              </div>
              <EmotionPicker value={emotion} onChange={setEmotion} label="Your feeling (optional — starts with the Drop’s)" />
              <label className="grid gap-1.5 text-[13px] font-semibold">
                Your own reflection (optional)
                <textarea className="input font-normal" maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why does this stay with you?" />
              </label>
              <p className="meta">Saved separately from the original story. The person who left this Drop never sees it.</p>
            </div>
          )}
          <Button block onClick={submit} disabled={busy || allSaved || (!noSongs && n === 0)}>
            {busy ? "Saving…" : allSaved ? "Already in your Archive" : noSongs ? "Pick up this moment" : n === 0 ? "Select a song" : `Pick up ${n} ${n === 1 ? "song" : "songs"}`}
          </Button>
          <p className="meta text-center">A collected song is saved as a discovery on Soundscape — not as music you heard at this place.</p>
        </>
      )}
    </Sheet>
  );
}

/* ---------------- Share ---------------- */

export function ShareSheet({ drop, open, onClose }: { drop: PublicDrop | null; open: boolean; onClose: () => void }) {
  const { theme, log, toast } = useApp();
  const [busy, setBusy] = useState(false);
  if (!drop) return null;
  const url = typeof window !== "undefined" ? `${window.location.origin}/drop/${drop.id}` : `/drop/${drop.id}`;
  const canShare = typeof navigator !== "undefined" && "share" in navigator;

  const copy = async () => {
    const ok = await copyText(url);
    toast(ok ? "Link copied" : "Couldn't copy — select the link instead");
    if (ok) log("share_link_copied", { kind: drop.kind, origin: drop.origin });
  };
  const nativeShare = async () => {
    try {
      await navigator.share({ title: `${drop.title} · Soundscape`, text: `${drop.title} — left at ${drop.place.name}`, url });
      log("share_link_copied", { kind: drop.kind, via: "native_share", origin: drop.origin });
    } catch {
      /* cancelled */
    }
  };
  const card = async () => {
    setBusy(true);
    const svg = musicCardSvg(drop, theme, url);
    try {
      downloadBlob(`Soundscape_${drop.title.replace(/[^\w]+/g, "_").slice(0, 40)}.png`, await musicCardPng(svg));
    } catch {
      downloadBlob(`Soundscape_${drop.title.replace(/[^\w]+/g, "_").slice(0, 40)}.svg`, new Blob([svg], { type: "image/svg+xml" }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} label="Share a sound">
      <div className="overflow-hidden rounded-2xl border border-line" aria-label="Public card preview">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img alt="Preview of the public Music Card" className="block w-full" src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(musicCardSvg(drop, theme, url))}`} />
      </div>
      <p className="meta">The card and link show only what was published: title, place, songs, public message, feeling and display name. Private notes, private photos and exact coordinates are never included.</p>
      {drop.origin === "sample" && <Notice tone="warn">Sample Drop: the link opens the fictional sample on any device.</Notice>}
      <div className="flex items-center gap-2 rounded-xl border border-line bg-soft px-3 py-2">
        <span className="min-w-0 flex-1 truncate text-[13px]">{url}</span>
        <Button small variant="secondary" onClick={copy}>
          <Icon name="copy" className="h-4 w-4" /> Copy link
        </Button>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Button onClick={card} disabled={busy}>
          <Icon name="download" className="h-4 w-4" /> {busy ? "Preparing…" : "Download card"}
        </Button>
        {canShare ? (
          <Button variant="secondary" onClick={nativeShare}>
            <Icon name="share" className="h-4 w-4" /> Share…
          </Button>
        ) : (
          <ButtonLink variant="secondary" href={`/drop/${drop.id}`}>Open public page</ButtonLink>
        )}
      </div>
    </Sheet>
  );
}

/* ---------------- Report ---------------- */

const REASONS: { id: ReportReason; label: string }[] = [
  { id: "spam", label: "Spam or advertising" },
  { id: "offensive", label: "Offensive or harmful" },
  { id: "personal_info", label: "Shares someone's personal information" },
  { id: "copyright", label: "Copyright problem" },
  { id: "other", label: "Something else" },
];

export function ReportSheet({ drop, open, onClose }: { drop: PublicDrop | null; open: boolean; onClose: () => void }) {
  const { repo, log, toast, ensureSession } = useApp();
  const [reason, setReason] = useState<ReportReason>("spam");
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!drop) return null;
  const submit = async () => {
    if (!repo) return;
    setBusy(true);
    setError(null);
    try {
      if (!(await ensureSession())) return;
      await repo.reportDrop(drop.id, reason, details.trim() || null);
      log("drop_reported", { reason });
      toast("Thanks — the team will review this Drop.");
      onClose();
    } catch (e) {
      setError(e instanceof RepoError ? e.message : "The report wasn't sent.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} label="Report this Drop">
      <h2 className="text-[22px]">What&apos;s wrong with this Drop?</h2>
      <div role="radiogroup" aria-label="Reason" className="grid gap-2">
        {REASONS.map((r) => (
          <label key={r.id} className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-3">
            <input type="radio" name="reason" checked={reason === r.id} onChange={() => setReason(r.id)} className="h-4 w-4 accent-[var(--accent)]" />
            <span className="text-[14px]">{r.label}</span>
          </label>
        ))}
      </div>
      <label className="grid gap-1.5 text-[13px] font-semibold">
        Details (optional)
        <textarea className="input font-normal" maxLength={300} value={details} onChange={(e) => setDetails(e.target.value)} />
      </label>
      <p className="meta">Drops with several independent reports are hidden automatically until the team reviews them.</p>
      {error && <Notice tone="error">{error}</Notice>}
      <Button block onClick={submit} disabled={busy}>{busy ? "Sending…" : "Send report"}</Button>
      <Link href="/settings#privacy" className="meta text-center underline">How Soundscape handles public content</Link>
    </Sheet>
  );
}
