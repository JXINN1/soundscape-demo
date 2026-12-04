"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CONTEXT_LABELS, memoryTitle, parseTrackLines } from "@/lib/domain/drops";
import { emotionLabel } from "@/lib/domain/emotions";
import { ALIAS_MAX, DROP_MESSAGE_MAX, MEMORY_TITLE_MAX, type DropContext, type DropKind, type PublicDrop, type PublishPlace, type Soundmark, type TrackInfo } from "@/lib/domain/types";
import { nearbyCatalog } from "@/lib/places/catalog";
import { fieldKeyFor } from "@/lib/fields/runtime";
import { KAIST_FIELD } from "@/lib/fields/kaist";
import { uuid } from "@/lib/repo/demoRepo";
import { RepoError } from "@/lib/repo/types";
import { useApp } from "../AppProvider";
import { PinPickerDialog } from "../PinPickerDialog";
import { Sheet } from "../Sheet";
import { Button, cx, EmotionTag, Icon, Notice, SongArt } from "../ui";
import { memoryDepth } from "@/lib/mood/intensity";

const ALIAS_KEY = "soundscape.publicAlias";

/**
 * Save Soundmark → Choose Share → Select public fields → Preview → Publish.
 * Nothing private is published unless explicitly selected. Public place coordinates are a catalog venue or
 * rounded to ~100 m — never the precise capture position.
 */
export function PublishSheet({
  source,
  open,
  onClose,
  onPublished,
}: {
  source: Soundmark | null;
  open: boolean;
  onClose: () => void;
  onPublished?: (d: PublicDrop) => void;
}) {
  const { repo, data, ensureSession, log, toast, resolvePhoto } = useApp();
  const [kind, setKind] = useState<DropKind>("moment");
  const [title, setTitle] = useState("");
  const [context, setContext] = useState<DropContext>("heard_here");
  const [message, setMessage] = useState("");
  const [alias, setAlias] = useState("");
  const [shareFeeling, setShareFeeling] = useState(false);
  const [sharePhoto, setSharePhoto] = useState(false);
  const [placeChoice, setPlaceChoice] = useState<string>("");
  const [placeName, setPlaceName] = useState("");
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [extra, setExtra] = useState("");
  const [step, setStep] = useState<"edit" | "preview">("edit");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(uuid());

  const own = useMemo(() => (data?.collection === "personal" ? data.soundmarks.filter((m) => m.track) : []), [data]);
  const anchor = source?.location ?? null;
  const catalog = useMemo(() => (anchor ? nearbyCatalog(anchor.lat, anchor.lng, 800) : []), [anchor]);

  useEffect(() => {
    if (!open || !source) return;
    requestId.current = uuid();
    setKind("moment");
    setTitle(memoryTitle(source).slice(0, MEMORY_TITLE_MAX));
    setContext(source.captureSource === "pickup" ? "for_this_spot" : "heard_here");
    setMessage("");
    setShareFeeling(false);
    setSharePhoto(false);
    setPicked(source.track ? [source.id] : []);
    setExtra("");
    setStep("edit");
    setError(null);
    setPin(null);
    setPlaceName(source.placeLabel ?? "");
    setPlaceChoice(catalog[0] ? `catalog:${catalog[0].key}` : anchor ? "named" : "pin");
    try {
      setAlias(localStorage.getItem(ALIAS_KEY) ?? "");
    } catch {
      /* ignore */
    }
  }, [open, source, catalog, anchor]);

  if (!source) return null;

  const tracks: TrackInfo[] =
    kind === "moment"
      ? source.track ? [source.track] : []
      : [...picked.map((id) => own.find((m) => m.id === id)?.track).filter(Boolean) as TrackInfo[], ...parseTrackLines(extra)];

  const place: PublishPlace | null = (() => {
    if (placeChoice.startsWith("catalog:")) {
      const c = catalog.find((x) => `catalog:${x.key}` === placeChoice);
      return c ? { catalogKey: c.key, name: c.name, lat: c.lat, lng: c.lng } : null;
    }
    const at = placeChoice === "pin" ? pin : anchor;
    if (!at || !placeName.trim()) return null;
    return { catalogKey: null, name: placeName.trim().slice(0, 80), lat: at.lat, lng: at.lng };
  })();

  // Client-side PREVIEW of the field rule; the server re-validates the intended point (publish_drop).
  const outside = !!place && !place.catalogKey && !fieldKeyFor(place.lat, place.lng);
  const problems: string[] = [];
  if (outside) problems.push(`Public sharing is currently available inside the ${KAIST_FIELD.name}. This memory stays saved privately — or choose a public point inside the field.`);
  if (!title.trim()) problems.push("Add a title.");
  if (kind === "playlist" && (tracks.length < 3 || tracks.length > 5)) problems.push(`A Playlist Drop needs 3–5 songs (now ${tracks.length}).`);
  if (!place) problems.push(placeChoice === "pin" && !pin ? "Choose the public place on the map." : "Name the public place.");

  const publish = async () => {
    if (!repo || !place || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!(await ensureSession())) return;
      let photo: Blob | null = null;
      if (sharePhoto && source.photoPath) {
        const url = await resolvePhoto(source.photoPath);
        if (url) photo = await (await fetch(url)).blob(); // already re-encoded without EXIF at capture time
      }
      const r = await repo.publishDrop({
        requestId: requestId.current, kind, title: title.trim(), context, message: message.trim() || null,
        emotion: shareFeeling ? source.emotion : null, alias: alias.trim() || null, place, items: tracks,
        sourceSoundmarkId: source.id, photo,
      });
      try {
        localStorage.setItem(ALIAS_KEY, alias.trim());
      } catch {
        /* ignore */
      }
      log("drop_published", { kind, songs: tracks.length, withMessage: !!message.trim(), withFeeling: shareFeeling, withPhoto: !!photo, catalogPlace: !!place.catalogKey });
      toast("Drop published · your private note stays private");
      onPublished?.(r.drop);
      onClose();
    } catch (e) {
      setError(e instanceof RepoError ? e.message : "The Drop was not published. Your memory is still saved privately.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} label="Leave a Sound Drop" wide>
      {step === "edit" ? (
        <>
          <div>
            <h2 className="text-[26px]">Share a little of this moment.</h2>
            <p className="meta mt-1">Your private note{source.photoPath ? " and photo stay" : " stays"} private unless you choose otherwise below.</p>
          </div>

          <div role="radiogroup" aria-label="Drop type" className="grid grid-cols-2 gap-2">
            {(["moment", "playlist"] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
                className={cx("rounded-2xl border p-3 text-left", kind === k ? "border-[var(--accent)] bg-soft" : "border-line")}>
                <b className="block text-[14px]">{k === "moment" ? "Moment Drop" : "Playlist Drop"}</b>
                <span className="meta">{k === "moment" ? "This song (or moment) at a place" : "3–5 songs connected to a place"}</span>
              </button>
            ))}
          </div>

          {kind === "moment" && !source.track && <Notice tone="info">This moment has no identified song. It will be shared as a moment; others can still pick it up.</Notice>}
          {kind === "playlist" && (
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-[13px] font-semibold">Songs · {tracks.length} selected (3–5)</legend>
              <div className="max-h-[240px] overflow-auto rounded-xl border border-line px-3">
                {own.length === 0 && <p className="meta py-3">No identified songs in your archive yet — add them below.</p>}
                {own.map((m) => {
                  const on = picked.includes(m.id);
                  const order = picked.indexOf(m.id);
                  return (
                    <label key={m.id} className="flex min-h-[52px] items-center gap-3 border-b border-line py-1.5 last:border-b-0">
                      <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={on}
                        onChange={() => setPicked((p) => (on ? p.filter((x) => x !== m.id) : [...p, m.id]))} />
                      <SongArt track={m.track} emotion={m.emotion} depth={memoryDepth(m)} size={36} rounded="rounded-md" />
                      <span className="min-w-0 flex-1 text-[13.5px]"><b className="block truncate">{m.track!.title}</b><span className="meta">{m.track!.artist}</span></span>
                      {on && <span className="tag">#{order + 1}</span>}
                    </label>
                  );
                })}
              </div>
              <label className="grid gap-1.5 text-[13px] font-semibold">
                Add songs by hand (optional) <span className="meta font-normal">One per line: Song — Artist</span>
                <textarea className="input font-normal" rows={3} value={extra} onChange={(e) => setExtra(e.target.value)} placeholder={"Holocene — Bon Iver"} />
              </label>
              <p className="meta">Order follows the order you tick them, then the typed songs.</p>
            </fieldset>
          )}

          <label className="grid gap-1.5 text-[13px] font-semibold">
            Title
            <input className="input font-normal" maxLength={MEMORY_TITLE_MAX} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>

          <label className="grid gap-1.5 text-[13px] font-semibold">
            Music context
            <select className="input font-normal" value={context} onChange={(e) => setContext(e.target.value as DropContext)}>
              {(Object.keys(CONTEXT_LABELS) as DropContext[]).map((c) => (
                <option key={c} value={c}>{CONTEXT_LABELS[c].label} — {CONTEXT_LABELS[c].hint}</option>
              ))}
            </select>
            <span className="meta font-normal">This describes your experience; Soundscape doesn&apos;t verify it.</span>
          </label>

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-[13px] font-semibold">Public place</legend>
            {catalog.map((c) => (
              <label key={c.key} className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-3">
                <input type="radio" name="place" className="h-4 w-4 accent-[var(--accent)]" checked={placeChoice === `catalog:${c.key}`} onChange={() => setPlaceChoice(`catalog:${c.key}`)} />
                <span className="text-[14px]">{c.name} <span className="meta">· {Math.round(c.distanceM)} m from this memory{c.approximate ? " · approximate" : ""}</span></span>
              </label>
            ))}
            {anchor && (
              <label className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-3">
                <input type="radio" name="place" className="h-4 w-4 accent-[var(--accent)]" checked={placeChoice === "named"} onChange={() => setPlaceChoice("named")} />
                <span className="text-[14px]">Name a public place here <span className="meta">· shown at ~100 m precision</span></span>
              </label>
            )}
            <label className="flex min-h-11 items-center gap-3 rounded-xl border border-line px-3">
              <input type="radio" name="place" className="h-4 w-4 accent-[var(--accent)]" checked={placeChoice === "pin"} onChange={() => setPlaceChoice("pin")} />
              <span className="text-[14px]">Choose a public place on the map {pin && <span className="meta">· chosen</span>}</span>
            </label>
            {(placeChoice === "named" || placeChoice === "pin") && (
              <div className="grid gap-2 rounded-xl bg-soft p-3">
                <input className="input" maxLength={80} value={placeName} onChange={(e) => setPlaceName(e.target.value)} placeholder="Public place name, e.g. Seoul Forest" aria-label="Public place name" />
                {placeChoice === "pin" && <Button small variant="secondary" onClick={() => setPinOpen(true)}><Icon name="pin" className="h-4 w-4" /> {pin ? "Move the point" : "Choose on map"}</Button>}
                <p className="meta">Use a public place (a park, café, venue) — never your home. Coordinates are rounded so your exact position isn&apos;t shown.</p>
              </div>
            )}
          </fieldset>

          <label className="grid gap-1.5 text-[13px] font-semibold">
            Public message (optional) <span className="meta font-normal">Separate from your private note</span>
            <textarea className="input font-normal" maxLength={DROP_MESSAGE_MAX} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Why did you leave this here?" />
          </label>

          <label className="grid gap-1.5 text-[13px] font-semibold">
            Display name (optional)
            <input className="input font-normal" maxLength={ALIAS_MAX} value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="Anonymous listener" />
          </label>

          <div className="grid gap-2">
            {source.emotion && (
              <label className="flex min-h-11 items-center gap-3 text-[14px]">
                <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={shareFeeling} onChange={(e) => setShareFeeling(e.target.checked)} />
                Share my feeling ({emotionLabel(source.emotion)})
              </label>
            )}
            {source.photoPath && (
              <label className="flex min-h-11 items-center gap-3 text-[14px]">
                <input type="checkbox" className="h-5 w-5 accent-[var(--accent)]" checked={sharePhoto} onChange={(e) => setSharePhoto(e.target.checked)} />
                Include my photo in the public Drop
              </label>
            )}
          </div>

          {outside && (
            <Notice tone="info" title="Saved privately · sharing is KAIST-only in this beta">
              Your memory is already in your Archive. Public Drops can be left anywhere inside the {KAIST_FIELD.name}; pick a point on the map there if you want to share it.
            </Notice>
          )}
          {problems.length > 0 && <p className="meta text-warn">{problems.join(" ")}</p>}
          <Button block disabled={problems.length > 0} onClick={() => setStep("preview")}>Preview what becomes public</Button>
        </>
      ) : (
        <>
          <h2 className="text-[24px]">Exactly what will be public</h2>
          <div className="grid gap-2 rounded-2xl border border-line bg-soft p-4 text-[14px]">
            <Row k="Type" v={kind === "moment" ? "Moment Drop" : "Playlist Drop"} />
            <Row k="Title" v={title.trim()} />
            <Row k="Place" v={`${place!.name}${place!.catalogKey ? " (Soundscape beta place)" : " (~100 m precision)"}`} />
            <Row k="Context" v={CONTEXT_LABELS[context].label} />
            <Row k="Songs" v={tracks.length ? tracks.map((t) => `${t.title} — ${t.artist}`).join(" · ") : "Song not identified"} />
            <Row k="Message" v={message.trim() || "—"} />
            <Row k="Feeling" v={shareFeeling && source.emotion ? <EmotionTag emotion={source.emotion} /> : "Not shared"} />
            <Row k="Photo" v={sharePhoto && source.photoPath ? "Your photo (metadata removed)" : "Not shared"} />
            <Row k="Name" v={alias.trim() || "Anonymous listener"} />
          </div>
          <Notice tone="private" title="Stays private">
            Your private note{source.note ? ` (“${source.note.slice(0, 40)}${source.note.length > 40 ? "…" : ""}”)` : ""}, exact coordinates{!sharePhoto && source.photoPath ? ", your photo" : ""} and capture details.
          </Notice>
          {error && <Notice tone="error">{error}</Notice>}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setStep("edit")} disabled={busy}>Edit</Button>
            <Button onClick={publish} disabled={busy}>{busy ? "Publishing…" : "Publish Drop"}</Button>
          </div>
        </>
      )}
      <PinPickerDialog
        open={pinOpen}
        initial={pin}
        center={anchor && fieldKeyFor(anchor.lat, anchor.lng) ? { lat: anchor.lat, lng: anchor.lng, zoom: 15 } : { lat: KAIST_FIELD.center.lat, lng: KAIST_FIELD.center.lng, zoom: 15 }}
        onCancel={() => setPinOpen(false)}
        onConfirm={(p) => {
          setPin(p);
          setPinOpen(false);
        }}
      />
    </Sheet>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[84px_1fr] gap-2">
      <span className="meta">{k}</span>
      <span className="min-w-0 break-words">{v}</span>
    </div>
  );
}
