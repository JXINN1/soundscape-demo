"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { CONTEXT_LABELS, memoryTitle } from "@/lib/domain/drops";
import { savedPlaceLabels } from "@/lib/domain/matching";
import { daypartLabel, daypartOf, formatDateTime } from "@/lib/domain/time";
import { MEMORY_TITLE_MAX, NOTE_MAX, type Emotion, type GeoPoint, type Soundmark } from "@/lib/domain/types";
import { PhotoError, preparePhoto } from "@/lib/photos/image";
import { RepoError } from "@/lib/repo/types";
import { useApp } from "./AppProvider";
import { SourceLine } from "./drops/DropParts";
import { PublishSheet } from "./drops/PublishSheet";
import { ListenLinks } from "./ListenLinks";
import { placeText } from "./MemoryCard";
import { PinPickerDialog } from "./PinPickerDialog";
import { PlaceLabelInput } from "./PlaceFields";
import { BackButton, Button, EmotionPicker, EmotionTag, Icon, Notice, Panel, PhotoImg, SongArt, Spinner } from "./ui";
import { memoryDepth } from "@/lib/mood/intensity";

function provenance(m: Soundmark): string {
  if (m.pickup) return m.collection === "sample" ? "Picked up from a fictional sample Drop" : m.pickup.contentSource === "curated" ? "Picked up from Soundscape Picks" : "Picked up from a public Drop";
  if (m.captureSource === "sample") return "Fictional sample memory";
  if (m.captureSource === "recognized") return "Recognized by AudD";
  if (m.captureSource === "later") return "Saved to identify later";
  if (m.identifiedAt) return "Identified later by you";
  return m.correctedFromRecognition ? "Corrected manually after recognition" : "Chosen by you";
}

export function MemoryDetail({ id }: { id: string }) {
  const { repo, collection, refresh, log, resolvePhoto } = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const [m, setM] = useState<Soundmark | null | undefined>(undefined);
  const [siblings, setSiblings] = useState<Soundmark[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [identifying, setIdentifying] = useState(false);
  const [songTitle, setSongTitle] = useState("");
  const [songArtist, setSongArtist] = useState("");
  const [emotion, setEmotion] = useState<Emotion | null>(null);
  const [note, setNote] = useState("");
  const [title, setTitle] = useState("");
  const [placeLabel, setPlaceLabel] = useState("");
  const [location, setLocation] = useState<GeoPoint | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const logged = useRef(false);

  useEffect(() => {
    if (!repo) return;
    let cancelled = false;
    (async () => {
      try {
        const order = collection === "personal" ? (["personal", "sample"] as const) : (["sample", "personal"] as const);
        for (const c of order) {
          const list = await repo.listSoundmarks(c);
          const found = list.find((x) => x.id === id);
          if (found) {
            if (cancelled) return;
            setM(found);
            setSiblings(list);
            if (!logged.current) {
              logged.current = true;
              log("memory_opened", { from: params.get("from") ?? "direct", source: found.captureSource }, found.collection);
            }
            return;
          }
        }
        if (!cancelled) setM(null);
      } catch (e) {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : "Could not load this memory.");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, id]);

  const labels = useMemo(() => savedPlaceLabels(siblings).map((l) => l.label), [siblings]);

  const startEdit = () => {
    if (!m) return;
    setEmotion(m.emotion);
    setNote(m.note ?? "");
    setTitle(m.memoryTitle ?? "");
    setPlaceLabel(m.placeLabel ?? "");
    setLocation(m.location);
    setError(null);
    setEditing(true);
  };

  const run = async (fn: () => Promise<Soundmark>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      setM(await fn());
      after?.();
      await refresh();
    } catch (e) {
      setError(e instanceof RepoError || e instanceof PhotoError ? e.message : "Your changes were not saved. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = () =>
    m && repo && run(
      () => repo.updateSoundmark(m.id, {
        emotion, note: note.trim() || null, memoryTitle: title.trim() || null,
        ...(m.pickup ? {} : { placeLabel: placeLabel.trim() || null, location }),
      }),
      () => setEditing(false),
    );

  const saveSong = () =>
    m && repo && run(() => repo.setSoundmarkTrack(m.id, songTitle, songArtist), () => setIdentifying(false));

  const addPhoto = (f: File | undefined) =>
    f && m && repo && run(async () => {
      const p = await preparePhoto(f);
      const path = await repo.uploadMemoryPhoto(m.id, p.blob);
      if (m.photoPath) await repo.deleteMemoryPhoto(m.photoPath).catch(() => undefined);
      return repo.updateSoundmark(m.id, { photoPath: path });
    });

  const removePhoto = () =>
    m?.photoPath && repo && run(async () => {
      const next = await repo.updateSoundmark(m.id, { photoPath: null });
      await repo.deleteMemoryPhoto(m.photoPath!).catch(() => undefined);
      return next;
    });

  const doDelete = async () => {
    if (!repo || !m) return;
    setBusy(true);
    try {
      await repo.deleteSoundmark(m.id);
      await refresh();
      router.replace("/archive");
    } catch (e) {
      setError(e instanceof RepoError ? e.message : "The memory was not deleted. Try again.");
      setBusy(false);
    }
  };

  if (loadError) return <Notice tone="error" className="mt-6">{loadError}</Notice>;
  if (m === undefined) return <div className="py-16 text-center"><Spinner label="Loading memory…" /></div>;
  if (m === null) {
    return (
      <div className="py-8">
        <Notice tone="info" title="This memory isn't available">It may have been deleted, or it belongs to a different browser&apos;s guest archive.</Notice>
        <Link href="/archive" className="mt-4 inline-block font-semibold text-accent">Back to your archive</Link>
      </div>
    );
  }

  const pinCenter = (() => {
    const pts = siblings.filter((s) => s.location).map((s) => s.location!);
    if (!pts.length) return null;
    return { lat: pts.reduce((a, p) => a + p.lat, 0) / pts.length, lng: pts.reduce((a, p) => a + p.lng, 0) / pts.length, zoom: 12 };
  })();
  const canPublish = m.collection === "personal";

  return (
    <div className="mx-auto grid max-w-[760px] gap-4 pb-10">
      <BackButton onClick={() => router.back()} />
      {m.collection !== collection && <Notice tone="warn">This memory is in {m.collection === "sample" ? "the Sample collection" : "My memories"}, not the collection currently shown.</Notice>}

      <Panel className="grid gap-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="tag tag-private"><Icon name="lock" className="h-3 w-3" /> {m.pickup ? "Picked up · private copy" : "My own moment"}</span>
          <span className="meta">{provenance(m)}</span>
        </div>
        {m.photoPath && <PhotoImg path={m.photoPath} resolve={resolvePhoto} alt="Your memory photo" className="max-h-[360px] w-full rounded-xl object-cover" />}
        <div className="flex items-center gap-4">
          {m.track ? <SongArt track={m.track} seed={m.id} emotion={m.emotion} depth={memoryDepth(m)} size={88} preferArtwork /> : <span className="grid h-[88px] w-[88px] shrink-0 place-items-center rounded-[10px] bg-soft2 text-accent"><Icon name="music" className="h-8 w-8" /></span>}
          <div className="min-w-0">
            <h1 className="break-words text-[30px]">{memoryTitle(m)}</h1>
            {m.track ? (
              <p className="text-[15px] text-muted">{m.track.title} — {m.track.artist}{m.track.album ? ` · ${m.track.album}` : ""}</p>
            ) : (
              <p className="text-[15px] text-muted">Song not identified yet</p>
            )}
          </div>
        </div>
        {m.track ? (
          <ListenLinks track={m.track} fictional={m.captureSource === "sample" && !m.pickup} from="memory_detail" />
        ) : !identifying ? (
          <Button variant="secondary" onClick={() => { setSongTitle(""); setSongArtist(""); setIdentifying(true); }}><Icon name="search" className="h-4 w-4" /> Identify this song</Button>
        ) : null}
        {identifying && (
          <div className="grid gap-2 rounded-2xl bg-soft p-3">
            <input className="input" placeholder="Song title" aria-label="Song title" value={songTitle} onChange={(e) => setSongTitle(e.target.value)} maxLength={200} />
            <input className="input" placeholder="Artist" aria-label="Artist" value={songArtist} onChange={(e) => setSongArtist(e.target.value)} maxLength={200} />
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={() => setIdentifying(false)} disabled={busy}>Cancel</Button>
              <Button onClick={saveSong} disabled={busy || !songTitle.trim() || !songArtist.trim()}>Save song</Button>
            </div>
            <p className="meta">Time, place, feeling and note stay the same.</p>
          </div>
        )}
        {m.pickup && <SourceLine placeName={m.pickup.placeName} alias={m.pickup.alias} droppedAt={m.pickup.droppedAt} curated={m.pickup.contentSource === "curated"} />}
        {m.pickup?.context && <p className="meta">Original context: {CONTEXT_LABELS[m.pickup.context].label}{m.pickup.dropTitle ? ` · “${m.pickup.dropTitle}”` : ""}</p>}
        {m.track && m.captureSource !== "sample" && !m.pickup && (
          <button type="button" className="meta justify-self-start underline-offset-2 hover:underline" onClick={() => { setSongTitle(m.track!.title); setSongArtist(m.track!.artist); setIdentifying(true); }}>
            Wrong song? Correct it
          </button>
        )}
      </Panel>

      {!editing ? (
        <Panel className="grid gap-4 p-5">
          <Row icon="clock" label={m.pickup ? "Picked up" : "When"}>{formatDateTime(m.capturedAt)}{!m.pickup && ` · ${daypartLabel(daypartOf(m.capturedAt))}`}</Row>
          <Row icon="pin" label="Where">
            {m.pickup ? "Not a place you visited — discovered on Soundscape" : placeText(m)}
            {!m.pickup && m.location?.source === "manual_pin" && m.placeLabel && <span className="meta block">Manually placed pin</span>}
            {!m.pickup && !m.location && <span className="meta block">Not on the map yet.</span>}
          </Row>
          <div className="flex items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-soft2 text-accent" aria-hidden>♡</span>
            <div><p className="meta">Feeling</p><EmotionTag emotion={m.emotion} className="mt-1" /></div>
          </div>
          <Row icon="note" label={m.pickup ? "My reflection" : "Note"}>{m.note ? <span className="whitespace-pre-wrap">{m.note}</span> : <span className="text-muted">No note</span>}</Row>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={startEdit}><Icon name="edit" className="h-4 w-4" /> Edit memory</Button>
            <label className="btn cursor-pointer">
              <Icon name="camera" className="h-4 w-4" /> {m.photoPath ? "Replace photo" : "Add photo"}
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => void addPhoto(e.target.files?.[0])} />
            </label>
            {m.photoPath && <Button variant="ghost" onClick={() => void removePhoto()} disabled={busy}>Remove photo</Button>}
            {(m.location || (m.pickup?.placeLat != null)) && <Link href={`/archive/map?focus=${m.id}`} className="btn btn-ghost"><Icon name="map" className="h-4 w-4" /> View on map</Link>}
          </div>
          {error && <Notice tone="error">{error}</Notice>}
          {busy && <Spinner label="Saving…" />}
        </Panel>
      ) : (
        <Panel className="grid gap-5 p-5">
          <label className="grid gap-1.5 text-[13px] font-semibold">
            Memory title <span className="font-normal text-muted">(optional)</span>
            <input className="input font-normal" maxLength={MEMORY_TITLE_MAX} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div>
            <p className="mb-2 text-[13px] font-semibold">Feeling <span className="font-normal text-muted">(optional, one)</span></p>
            <EmotionPicker value={emotion} onChange={setEmotion} />
          </div>
          <label className="grid gap-1.5 text-[13px] font-semibold">
            {m.pickup ? "My reflection" : "Note"} <span className="font-normal text-muted">(optional, private)</span>
            <textarea className="input font-normal" maxLength={NOTE_MAX} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          {!m.pickup && (
            <>
              <PlaceLabelInput id="edit-place" value={placeLabel} onChange={setPlaceLabel} suggestions={labels} />
              <div>
                <p className="text-[13px] font-semibold">Map location</p>
                <p className="text-[14px] text-muted">{location ? (location.source === "manual_pin" ? "Manually placed pin" : "Device location") : "Not placed"}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button small variant="secondary" onClick={() => setPinOpen(true)}>{location ? "Move pin" : "Place on map"}</Button>
                  {location && <Button small variant="ghost" onClick={() => setLocation(null)}>Remove location</Button>}
                </div>
              </div>
            </>
          )}
          {error && <Notice tone="error">{error}</Notice>}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setEditing(false)} disabled={busy}>Cancel</Button>
            <Button onClick={() => void saveEdit()} disabled={busy}>{busy ? "Saving…" : "Save changes"}</Button>
          </div>
        </Panel>
      )}

      {canPublish && !editing && (
        <Panel className="grid gap-2 p-5">
          <h2 className="text-[19px]">Leave this sound for someone else</h2>
          <p className="meta">Publish a Moment or Playlist Drop. You choose every public field; your note and photo stay private unless you select them.</p>
          <Button onClick={() => setPublishOpen(true)}>Drop on the shared field</Button>
        </Panel>
      )}

      {!editing && (
        <div>
          {!confirmDelete ? (
            <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex min-h-11 items-center gap-1.5 text-[14px] font-semibold text-danger">
              <Icon name="trash" className="h-4 w-4" /> Delete this memory
            </button>
          ) : (
            <Panel className="grid gap-2 p-4">
              <p className="text-[15px] font-semibold">Delete this memory?</p>
              <p className="meta">It&apos;s removed from your map, archive and any playlists. Public Drops you made from it stay until you withdraw them.</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="secondary" onClick={() => setConfirmDelete(false)} disabled={busy}>Keep it</Button>
                <Button variant="danger" onClick={doDelete} disabled={busy}>Delete</Button>
              </div>
            </Panel>
          )}
        </div>
      )}

      <PublishSheet source={m} open={publishOpen} onClose={() => setPublishOpen(false)} />
      <PinPickerDialog
        open={pinOpen}
        initial={location ? { lat: location.lat, lng: location.lng } : null}
        center={pinCenter}
        onCancel={() => setPinOpen(false)}
        onConfirm={(p) => {
          setLocation({ lat: p.lat, lng: p.lng, accuracy: null, source: "manual_pin" });
          setPinOpen(false);
        }}
      />
    </div>
  );
}

function Row({ icon, label, children }: { icon: "clock" | "pin" | "note"; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-soft2 text-accent"><Icon name={icon} /></span>
      <div className="min-w-0 text-[15px]">
        <p className="meta">{label}</p>
        <div className="font-medium">{children}</div>
      </div>
    </div>
  );
}
