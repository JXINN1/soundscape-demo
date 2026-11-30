"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { alreadyCollected } from "@/lib/domain/drops";
import type { Emotion, PublicDrop, ReportReason } from "@/lib/domain/types";
import { NOTE_MAX } from "@/lib/domain/types";
import { uuid } from "@/lib/repo/demoRepo";
import { RepoError } from "@/lib/repo/types";
import { copyText, downloadBlob, musicCardPng, musicCardSvg } from "@/lib/shareCard";
import { useApp } from "../AppProvider";
import { Sheet } from "../Sheet";
import { Button, ButtonLink, EmotionPicker, Icon, Notice, SongArt } from "../ui";
import { TrackRow } from "./DropParts";

/* ---------------- Pickup ---------------- */

export function PickupSheet({ drop, open, onClose, onDone }: { drop: PublicDrop | null; open: boolean; onClose: () => void; onDone?: () => void }) {
  const { repo, data, collection, setCollection, refresh, log, toast, ensureSession } = useApp();
  const [selected, setSelected] = useState<number[]>([]);
  const [emotion, setEmotion] = useState<Emotion | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ count: number; collection: "personal" | "sample" } | null>(null);
  const requestId = useRef<string>(uuid());

  useEffect(() => {
    if (open && drop) {
      setSelected(drop.items.map((i) => i.position));
      setEmotion(null);
      setNote("");
      setError(null);
      setDone(null);
      requestId.current = uuid(); // one intentional pickup = one id; retries reuse it
    }
  }, [open, drop]);

  if (!drop) return null;
  const n = selected.length;
  const noSongs = drop.items.length === 0;
  const before = data ? alreadyCollected(drop, data.soundmarks) : false;

  const submit = async () => {
    if (!repo || busy) return;
    if (!noSongs && n === 0) return setError("Choose at least one song.");
    setBusy(true);
    setError(null);
    try {
      if (!(await ensureSession())) return;
      const r = await repo.pickUpDrop({ requestId: requestId.current, drop, positions: selected, emotion, reflection: note.trim() || null });
      log("pickup_completed", { kind: drop.kind, songs: r.soundmarkIds.length, total: drop.items.length, withReflection: !!note.trim(), withFeeling: !!emotion, origin: drop.origin }, r.collection);
      if (r.collection !== collection) setCollection(r.collection);
      else await refresh();
      setDone({ count: r.soundmarkIds.length, collection: r.collection });
      toast("Picked up · saved to your private archive");
      onDone?.();
    } catch (e) {
      setError(e instanceof RepoError ? e.message : "The pickup didn't complete. Nothing was saved — try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} label="A sound left for you">
      {done ? (
        <div className="grid gap-4 text-center fade-in">
          <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[var(--lilac,#A493E7)] text-[#151519] pulse" style={{ background: "#A493E7" }}>
            <Icon name="check" className="h-8 w-8" strokeWidth={2.2} />
          </span>
          <h2 className="text-[26px]">Picked up.</h2>
          <p className="text-muted">
            {done.count === 1 ? "1 memory" : `${done.count} memories`} saved to {done.collection === "sample" ? "your Sample collection" : "your private archive"}. The
            original Drop stays available to others.
          </p>
          <ButtonLink href="/archive?tab=picked" block>View in my archive</ButtonLink>
          <Button variant="ghost" block onClick={onClose}>Keep exploring</Button>
        </div>
      ) : (
        <>
          <div className="flex items-start gap-3">
            <SongArt seed={drop.id} emotion={drop.emotion} size={58} />
            <div className="min-w-0">
              <h2 className="break-words text-[24px]">{drop.title}</h2>
              <p className="meta">{drop.place.name} · {drop.alias || "Anonymous listener"}</p>
            </div>
          </div>
          {drop.origin === "sample" && (
            <Notice tone="warn">This is a fictional sample Drop. Picking it up saves to your Sample collection, not My memories.</Notice>
          )}
          {before && <Notice tone="info">You picked this up before. Picking up again saves a new memory.</Notice>}
          <div>
            {noSongs ? (
              <p className="meta">The song wasn&apos;t identified. You&apos;ll keep the moment and can add the song later.</p>
            ) : (
              <fieldset>
                <legend className="mb-1 text-[13px] font-semibold">Choose songs</legend>
                {drop.items.map((t, i) => {
                  const checked = selected.includes(t.position);
                  return (
                    <TrackRow
                      key={t.position}
                      track={t}
                      index={i}
                      emotion={drop.emotion}
                      from="pickup_sheet"
                      trailing={
                        <input
                          type="checkbox"
                          className="h-5 w-5 accent-[var(--accent)]"
                          checked={checked}
                          aria-label={`Pick up ${t.title}`}
                          onChange={() => setSelected((s) => (checked ? s.filter((x) => x !== t.position) : [...s, t.position]))}
                        />
                      }
                    />
                  );
                })}
              </fieldset>
            )}
          </div>
          <div className="grid gap-3 rounded-2xl border border-private-line bg-private p-4">
            <div className="flex items-center justify-between gap-2">
              <b className="text-private-ink">Make it yours</b>
              <span className="tag tag-private"><Icon name="lock" className="h-3 w-3" /> Only you</span>
            </div>
            <EmotionPicker value={emotion} onChange={setEmotion} label="Your feeling (optional)" />
            <label className="grid gap-1.5 text-[13px] font-semibold">
              Your own reflection (optional)
              <textarea className="input font-normal" maxLength={NOTE_MAX} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why does this stay with you?" />
            </label>
            <p className="meta">Saved separately from the original story. The person who left this Drop never sees it.</p>
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          <Button block onClick={submit} disabled={busy || (!noSongs && n === 0)}>
            {busy ? "Picking up…" : noSongs ? "Pick up this moment" : n === 0 ? "Select a song" : `Pick up ${n} ${n === 1 ? "song" : "songs"}`}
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
