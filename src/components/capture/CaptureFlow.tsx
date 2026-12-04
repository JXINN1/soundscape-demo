"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/components/AppProvider";
import { PublishSheet } from "@/components/drops/PublishSheet";
import { PinPickerDialog } from "@/components/PinPickerDialog";
import { locationLine, type LocStatus } from "@/components/PlaceFields";
import { BackButton, Button, ButtonLink, cx, EmotionPicker, Icon, Notice, Panel, PhotoImg, SongArt, Spinner } from "@/components/ui";
import { randomSampleTrack } from "@/fixtures/sampleSoundmarks";
import { fieldKeyFor } from "@/lib/fields/runtime";
import { geoPreviouslyDenied, permissionState, requestPosition } from "@/lib/capture/geolocation";
import { RECORD_MS, useRecognizer } from "@/lib/capture/useRecognizer";
import { blankTrack, memoryTitle } from "@/lib/domain/drops";
import { savedPlaceLabels } from "@/lib/domain/matching";
import { formatDateTime } from "@/lib/domain/time";
import {
  MEMORY_TITLE_MAX, NOTE_MAX, PLACE_LABEL_MAX, type CaptureSource, type Collection, type Emotion, type GeoPoint, type Soundmark,
  type TrackInfo,
} from "@/lib/domain/types";
import { PhotoError, preparePhoto, type PreparedPhoto } from "@/lib/photos/image";
import { suggestPlaces, type PlaceCandidate } from "@/lib/places/provider";
import { uuid } from "@/lib/repo/demoRepo";
import { RepoError } from "@/lib/repo/types";
import { memoryDepth } from "@/lib/mood/intensity";

export { blankTrack };

interface Draft {
  /** null = identify later */
  track: TrackInfo | null;
  captureSource: CaptureSource;
  corrected: boolean;
  collection: Collection;
  capturedAt: string;
  /** the provider match, kept only in memory so a correction can be undone before saving */
  recognized: TrackInfo | null;
}

type Step =
  | { kind: "start" }
  | { kind: "manual"; capturedAt: string }
  | { kind: "save"; draft: Draft }
  | { kind: "saved"; soundmark: Soundmark; photoFailed: PreparedPhoto | null };

const DRAFT_KEY = "soundscape.captureDraft.v1";
interface StoredDraft {
  draft: Draft;
  memoryTitle: string;
  note: string;
  emotion: Emotion | null;
  placeLabel: string;
  location: GeoPoint | null;
  savedAt: number;
}

function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Seoul";
  } catch {
    return "Asia/Seoul";
  }
}

function readStoredDraft(): StoredDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null") as StoredDraft | null;
    if (d && Date.now() - d.savedAt < 24 * 3_600_000) return d;
  } catch {
    /* ignore */
  }
  return null;
}
function clearStoredDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

export function CaptureFlow() {
  const { repo, mode, config, collection, log, ensureSession } = useApp();
  const [step, setStep] = useState<Step>({ kind: "start" });
  const [loc, setLoc] = useState<{ status: LocStatus; point: GeoPoint | null }>({ status: "idle", point: null });
  const [restore, setRestore] = useState<StoredDraft | null>(null);
  const [restored, setRestored] = useState<StoredDraft | null>(null);
  const locSeq = useRef(0);
  const capturedAtRef = useRef<string>(new Date().toISOString());

  useEffect(() => setRestore(readStoredDraft()), []);

  // The clip is uploaded ~10 s after recording starts; the guest session is created in parallel so the
  // microphone prompt is not delayed by a network round-trip.
  const getAccessToken = useCallback(async () => {
    if (!repo) return null;
    if (mode === "live") await ensureSession();
    return repo.getAccessToken();
  }, [repo, mode, ensureSession]);
  const rec = useRecognizer({ getAccessToken });

  /** Location lookup is independent from recognition: a slow/denied position never loses the track. */
  const startLocation = useCallback(async (userInitiatedRetry = false) => {
    const seq = ++locSeq.current;
    if (!userInitiatedRetry && geoPreviouslyDenied()) {
      setLoc({ status: "denied", point: null });
      return;
    }
    if (!userInitiatedRetry && (await permissionState()) === "denied") {
      if (seq === locSeq.current) setLoc({ status: "denied", point: null });
      return;
    }
    setLoc({ status: "locating", point: null });
    const r = await requestPosition();
    if (seq !== locSeq.current) return;
    if (r.status === "ok") setLoc({ status: "ok", point: r.point });
    else setLoc({ status: r.status, point: null });
  }, []);

  const resetAll = useCallback(() => {
    rec.reset();
    locSeq.current++;
    setLoc({ status: "idle", point: null });
    setRestored(null);
    setStep({ kind: "start" });
  }, [rec]);

  const detect = () => {
    capturedAtRef.current = new Date().toISOString();
    log("detection_started", {}, "personal");
    if (mode === "live") void ensureSession();
    void startLocation();
    void rec.start();
  };

  const retryDetect = () => {
    capturedAtRef.current = new Date().toISOString();
    log("detection_started", { retry: true }, "personal");
    if (loc.status !== "ok" && loc.status !== "locating") void startLocation();
    void rec.start();
  };

  // Phase transitions → draft / events (once per transition)
  const lastPhase = useRef(rec.state.phase);
  useEffect(() => {
    if (lastPhase.current === rec.state.phase) return;
    lastPhase.current = rec.state.phase;
    if (rec.state.phase === "matched") {
      const t = rec.state.track;
      log("recognition_matched", { hasSpotifyLink: !!t.spotifyUrl, hasAppleLink: !!t.appleMusicUrl, hasArtwork: !!t.artworkUrl }, "personal");
      setStep({
        kind: "save",
        draft: { track: t, captureSource: "recognized", corrected: false, collection: "personal", capturedAt: capturedAtRef.current, recognized: t },
      });
    } else if (rec.state.phase === "no_match") {
      log("recognition_no_match", {}, "personal");
    } else if (rec.state.phase === "error") {
      log("recognition_failed", { code: rec.state.code }, "personal");
    }
  }, [rec.state, log]);

  const openManual = () => {
    rec.reset();
    const at = new Date().toISOString();
    capturedAtRef.current = at;
    if (loc.status === "idle") void startLocation();
    setStep({ kind: "manual", capturedAt: at });
  };

  const identifyLater = () => {
    rec.reset();
    const at = rec.state.phase === "idle" ? new Date().toISOString() : capturedAtRef.current;
    if (loc.status === "idle") void startLocation();
    setStep({ kind: "save", draft: { track: null, captureSource: "later", corrected: false, collection: "personal", capturedAt: at, recognized: null } });
  };

  const useSample = () => {
    rec.reset();
    const at = new Date().toISOString();
    if (loc.status === "idle") void startLocation();
    setStep({ kind: "save", draft: { track: randomSampleTrack(), captureSource: "sample", corrected: false, collection: "sample", capturedAt: at, recognized: null } });
  };

  const doRestore = () => {
    if (!restore) return;
    setLoc({ status: restore.location ? "manual" : "none", point: restore.location });
    setRestored(restore);
    setStep({ kind: "save", draft: restore.draft });
    setRestore(null);
  };

  if (step.kind === "saved") {
    return <SavedPanel soundmark={step.soundmark} photoFailed={step.photoFailed} onAnother={resetAll} />;
  }

  if (step.kind === "save") {
    return (
      <SaveForm
        key={step.draft.capturedAt + (step.draft.track?.title ?? "later")}
        draft={step.draft}
        restored={restored}
        loc={loc}
        setLoc={setLoc}
        onRetryLocation={() => void startLocation(true)}
        onCancel={() => {
          clearStoredDraft();
          resetAll();
        }}
        onSaved={(m, photoFailed) => {
          clearStoredDraft();
          setStep({ kind: "saved", soundmark: m, photoFailed });
        }}
      />
    );
  }

  if (step.kind === "manual") {
    return (
      <ManualEntry
        onBack={resetAll}
        onContinue={(title, artist) =>
          setStep({ kind: "save", draft: { track: blankTrack(title, artist), captureSource: "manual", corrected: false, collection: "personal", capturedAt: step.capturedAt, recognized: null } })
        }
        onLater={identifyLater}
      />
    );
  }

  const s = rec.state;
  const active = s.phase === "permission" || s.phase === "recording" || s.phase === "identifying";
  // the fictional sample song is a research shortcut only (it saves to the legacy sample collection)
  const showSample = config.testTools && collection === "sample";

  return (
    <div className="mx-auto grid max-w-[760px] gap-5">
      <section>
        <div className="eyebrow">Drop · Capture a Soundmark</div>
        <h1 className="mt-2 text-[28px] sm:text-[36px] lg:text-[40px]">Keep this moment.</h1>
        <p className="mt-2 text-[15px] text-muted">One song, one place, one feeling. It&apos;s saved privately anywhere in the world — then, inside the KAIST Shared Field, you can choose to Drop it for others.</p>
      </section>

      {restore && (
        <Notice tone="info" title="You have an unsaved memory">
          {restore.draft.track ? `${restore.draft.track.title} — ${restore.draft.track.artist}` : restore.memoryTitle || "An unidentified moment"} · {formatDateTime(restore.draft.capturedAt)}
          <div className="mt-2 flex gap-2">
            <Button small onClick={doRestore}>Continue it</Button>
            <Button small variant="ghost" onClick={() => { clearStoredDraft(); setRestore(null); }}>Discard</Button>
          </div>
        </Notice>
      )}

      <Panel className="grid justify-items-center gap-3 px-5 pb-8 pt-9 text-center">
        <button type="button" onClick={detect} disabled={active} aria-label={active ? "Listening" : "Detect a song"} className={cx("orb", active && "is-busy")}>
          <span aria-hidden className="wave flex h-16 items-center gap-1.5">
            {[0.5, 0.8, 1, 0.7, 0.45].map((h, i) => (
              <span key={i} style={{ height: `${h * 60}px`, animationPlayState: s.phase === "recording" ? "running" : "paused", animationDelay: `${i * 0.12}s` }} />
            ))}
          </span>
        </button>
        <h2 className="mt-5 text-[26px]">{active ? "Listening…" : "What are you hearing?"}</h2>
        <div className="min-h-[64px] w-full max-w-md" aria-live="polite">
          {s.phase === "idle" && <p className="text-[15px] text-muted">Hold your phone near the speaker. We listen for about {RECORD_MS / 1000} seconds.</p>}
          {s.phase === "permission" && <p className="text-[15px] font-medium">Waiting for microphone permission…</p>}
          {s.phase === "recording" && <RecordingProgress startedAt={s.startedAt} />}
          {s.phase === "identifying" && <Spinner label="Identifying the song…" />}
          {s.phase === "no_match" && (
            <Notice tone="warn" title="No match found">We couldn&apos;t recognise this clip. Try again closer to the speaker, choose the song yourself, or save the moment and identify it later.</Notice>
          )}
          {s.phase === "cancelled" && <p className="text-[15px] text-muted">Cancelled. Nothing was sent or saved.</p>}
          {s.phase === "error" && <Notice tone="error" title="Couldn't identify the song">{s.message}</Notice>}
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          {active ? (
            <Button variant="secondary" onClick={rec.cancel}>Cancel</Button>
          ) : s.phase === "no_match" || s.phase === "error" || s.phase === "cancelled" ? (
            <Button onClick={retryDetect}><Icon name="refresh" className="h-[18px] w-[18px]" /> Try again</Button>
          ) : (
            <Button onClick={detect}><Icon name="wave" className="h-[18px] w-[18px]" /> Detect a song</Button>
          )}
          <Button variant="secondary" onClick={openManual} disabled={active}>Choose a song</Button>
          <Button variant="ghost" onClick={identifyLater} disabled={active}>Identify later</Button>
        </div>
        {showSample && (
          <button type="button" onClick={useSample} disabled={active} className="mt-1 min-h-11 text-[13px] text-muted underline-offset-2 hover:underline disabled:opacity-50">
            Use a sample song <span className="font-normal">(fictional · goes to the Sample collection)</span>
          </button>
        )}
      </Panel>

      <p className="text-center text-[13px] leading-relaxed text-muted">
        When you tap Detect, a short audio clip is sent to our server and the AudD recognition service only to identify the song. Soundscape doesn&apos;t store the recording.
        {mode === "demo" && " Demo mode: real recognition requires the live configuration."}
      </p>
    </div>
  );
}

function RecordingProgress({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, []);
  const pct = Math.min(100, ((now - startedAt) / RECORD_MS) * 100);
  const left = Math.max(0, Math.ceil((RECORD_MS - (now - startedAt)) / 1000));
  return (
    <div className="mx-auto max-w-xs">
      <p className="text-[15px] font-medium">Listening… {left}s</p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-soft2" role="progressbar" aria-label="Recording progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
        <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

function ManualEntry({ onBack, onContinue, onLater }: { onBack: () => void; onContinue: (title: string, artist: string) => void; onLater: () => void }) {
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const valid = title.trim().length > 0 && artist.trim().length > 0;
  return (
    <form className="mx-auto grid max-w-[640px] gap-4" onSubmit={(e) => { e.preventDefault(); if (valid) onContinue(title, artist); }}>
      <BackButton onClick={onBack} />
      <div>
        <div className="eyebrow">Choose a song</div>
        <h1 className="mt-2 text-[38px]">Which song was it?</h1>
        <p className="mt-1 text-muted">Saved privately to My memories. You&apos;ll add the place and feeling next.</p>
      </div>
      <Panel className="grid gap-4 p-5">
        <TextField id="m-title" label="Song title" value={title} onChange={setTitle} required />
        <TextField id="m-artist" label="Artist" value={artist} onChange={setArtist} required />
      </Panel>
      <Button type="submit" block disabled={!valid}>Continue <Icon name="arrow" className="h-4 w-4" /></Button>
      <Button variant="ghost" block onClick={onLater}>I don&apos;t know it — identify later</Button>
    </form>
  );
}

export function TextField({ id, label, value, onChange, required, maxLength = 200, placeholder }: {
  id: string; label: string; value: string; onChange: (v: string) => void; required?: boolean; maxLength?: number; placeholder?: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[13px] font-semibold">{label}</label>
      <input id={id} value={value} required={required} maxLength={maxLength} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className="input" autoComplete="off" />
    </div>
  );
}

function SaveForm({
  draft: initialDraft, restored, loc, setLoc, onRetryLocation, onCancel, onSaved,
}: {
  draft: Draft;
  restored: StoredDraft | null;
  loc: { status: LocStatus; point: GeoPoint | null };
  setLoc: (l: { status: LocStatus; point: GeoPoint | null }) => void;
  onRetryLocation: () => void;
  onCancel: () => void;
  onSaved: (m: Soundmark, photoFailed: PreparedPhoto | null) => void;
}) {
  const { repo, mode, collection, setCollection, refresh, log, ensureSession } = useApp();
  const [draft, setDraft] = useState(initialDraft);
  const [emotion, setEmotion] = useState<Emotion | null>(restored?.emotion ?? null);
  const [note, setNote] = useState(restored?.note ?? "");
  const [title, setTitle] = useState(restored?.memoryTitle ?? "");
  const [placeLabel, setPlaceLabel] = useState(restored?.placeLabel ?? "");
  const [labels, setLabels] = useState<string[]>([]);
  const [knownPins, setKnownPins] = useState<GeoPoint[]>([]);
  const [candidates, setCandidates] = useState<PlaceCandidate[]>([]);
  const [placeLookup, setPlaceLookup] = useState<"idle" | "loading" | "done">("idle");
  const [providerError, setProviderError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(draft.track?.title ?? "");
  const [editArtist, setEditArtist] = useState(draft.track?.artist ?? "");
  const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(uuid()); // one save operation = one id, so double taps/retries can't duplicate it
  const isSample = draft.collection === "sample";

  useEffect(() => {
    if (!repo) return;
    repo.listSoundmarks(draft.collection).then((all) => {
      setLabels(savedPlaceLabels(all).map((l) => l.label));
      setKnownPins(all.filter((m) => m.location).map((m) => m.location!));
    }).catch(() => undefined);
  }, [repo, draft.collection]);

  // Place suggestions follow the location (catalog + optional provider). Never auto-filled as certain.
  useEffect(() => {
    if (!loc.point) {
      setCandidates([]);
      setPlaceLookup("idle");
      return;
    }
    const ctrl = new AbortController();
    setPlaceLookup("loading");
    suggestPlaces(loc.point.lat, loc.point.lng, ctrl.signal).then((r) => {
      setCandidates(r.candidates);
      setProviderError(r.providerError);
      setPlaceLookup("done");
    });
    return () => ctrl.abort();
  }, [loc.point]);

  // Recover an unsaved form after a reload or a failed network save (text fields only; photos are not kept).
  useEffect(() => {
    const t = window.setTimeout(() => {
      try {
        const d: StoredDraft = { draft, memoryTitle: title, note, emotion, placeLabel, location: loc.point, savedAt: Date.now() };
        localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
      } catch {
        /* ignore */
      }
    }, 400);
    return () => window.clearTimeout(t);
  }, [draft, title, note, emotion, placeLabel, loc.point]);

  const pinCenter = useMemo(() => {
    if (loc.point) return { lat: loc.point.lat, lng: loc.point.lng, zoom: 15 };
    if (knownPins.length) return { lat: knownPins.reduce((a, p) => a + p.lat, 0) / knownPins.length, lng: knownPins.reduce((a, p) => a + p.lng, 0) / knownPins.length, zoom: 12 };
    return null;
  }, [loc.point, knownPins]);

  const applyCorrection = () => {
    const t = editTitle.trim();
    const a = editArtist.trim();
    if (!t || !a) return;
    if (!draft.track || t !== draft.track.title || a !== draft.track.artist) {
      // Identity replaced: drop the old song's provider IDs, artwork and links; keep the occasion.
      setDraft((d) => ({
        ...d,
        track: blankTrack(t, a),
        captureSource: d.captureSource === "recognized" || d.captureSource === "later" ? "manual" : d.captureSource,
        corrected: d.captureSource === "recognized" || d.corrected,
      }));
    }
    setEditing(false);
  };

  const undoCorrection = () => {
    if (!draft.recognized) return;
    setDraft((d) => ({ ...d, track: d.recognized, captureSource: "recognized", corrected: false }));
    setEditTitle(draft.recognized.title);
    setEditArtist(draft.recognized.artist);
  };

  const onPhoto = async (f: File | undefined) => {
    setPhotoError(null);
    if (!f) return;
    try {
      if (photo) URL.revokeObjectURL(photo.previewUrl);
      setPhoto(await preparePhoto(f));
    } catch (e) {
      setPhotoError(e instanceof PhotoError ? e.message : "This photo couldn't be used.");
    }
  };

  const save = async () => {
    if (!repo || saving) return;
    setSaving(true);
    setError(null);
    try {
      if (!(await ensureSession())) throw new RepoError("auth", "Couldn't start a guest session. Check your connection and try again.");
      const m = await repo.createSoundmark(
        {
          clientRequestId: requestId.current,
          collection: draft.collection,
          captureSource: draft.track ? draft.captureSource : draft.collection === "sample" ? "sample" : "later",
          correctedFromRecognition: draft.corrected,
          track: draft.track,
          memoryTitle: title.trim() || null,
          capturedAt: draft.capturedAt,
          timezone: deviceTimezone(),
          location: loc.point,
          placeLabel: placeLabel.trim() || null,
          emotion,
          note: note.trim() || null,
        },
        mode,
      );
      let saved = m;
      let photoFailed: PreparedPhoto | null = null;
      if (photo) {
        try {
          const path = await repo.uploadMemoryPhoto(m.id, photo.blob);
          saved = await repo.updateSoundmark(m.id, { photoPath: path });
        } catch {
          photoFailed = photo; // the memory is saved; offer a retry on the confirmation card
        }
      }
      log("soundmark_saved", {
        captureSource: saved.captureSource, identified: !!saved.track, corrected: saved.correctedFromRecognition, hasEmotion: !!saved.emotion,
        hasNote: !!saved.note, hasTitle: !!saved.memoryTitle, hasPhoto: !!saved.photoPath, hasLocation: !!saved.location,
        locationSource: saved.location?.source ?? null, hasPlaceLabel: !!saved.placeLabel,
      }, saved.collection);
      // Real and manual captures always land in My memories; sample saves stay in the Sample collection.
      if (collection !== saved.collection) setCollection(saved.collection);
      else await refresh();
      onSaved(saved, photoFailed);
    } catch (e) {
      setError(e instanceof RepoError ? e.message : "The Soundmark was not saved. Check your connection and try again — your form is kept.");
    } finally {
      setSaving(false);
    }
  };

  const line = locationLine(loc.status, loc.point);
  const shownLabels = labels.filter((l) => l.toLowerCase() !== placeLabel.trim().toLowerCase()).slice(0, 5);

  return (
    <div className="mx-auto grid max-w-[760px] gap-4 pb-6">
      <BackButton onClick={onCancel} label="Discard" />
      {restored && <Notice tone="info">Restored your unsaved memory. Photos aren&apos;t kept in drafts — add it again if you like.</Notice>}
      {isSample && <Notice tone="warn" title="Sample song">This is fictional sample content. It will be saved to the Sample collection, not My memories.</Notice>}

      <Panel className="flex items-center gap-4 p-4">
        {draft.track ? (
          <SongArt track={draft.track} size={84} />
        ) : (
          <span className="grid h-[84px] w-[84px] shrink-0 place-items-center rounded-[10px] bg-soft2 text-accent"><Icon name="music" className="h-8 w-8" /></span>
        )}
        <div className="min-w-0 flex-1">
          {draft.track ? (
            <>
              <p className="truncate text-[21px] font-semibold tracking-[-0.03em]">{draft.track.title}</p>
              <p className="truncate text-[15px] text-muted">{draft.track.artist}</p>
            </>
          ) : (
            <>
              <p className="text-[21px] font-semibold tracking-[-0.03em]">An unidentified moment</p>
              <p className="text-[14px] text-muted">Save it now and add the song whenever you find it.</p>
            </>
          )}
          <p className="mt-1 text-[12px] font-semibold text-muted">
            {draft.captureSource === "recognized" && "Recognized by AudD — is this right?"}
            {draft.captureSource === "manual" && (draft.corrected ? "Corrected manually" : "Chosen by you")}
            {draft.captureSource === "sample" && "Fictional sample track"}
            {draft.captureSource === "later" && "Identify later"}
          </p>
        </div>
      </Panel>

      {!editing ? (
        <div className="-mt-1 flex flex-wrap gap-x-4 px-1">
          {!isSample && (
            <button type="button" className="min-h-11 text-[14px] font-semibold text-accent" onClick={() => setEditing(true)}>
              {draft.captureSource === "recognized" ? "Not this song? Correct it" : draft.track ? "Edit song details" : "Add the song now"}
            </button>
          )}
          {draft.corrected && draft.recognized && (
            <button type="button" className="min-h-11 text-[14px] font-medium text-muted" onClick={undoCorrection}>Use recognized match</button>
          )}
        </div>
      ) : (
        <Panel className="grid gap-3 p-4">
          <TextField id="c-title" label="Song title" value={editTitle} onChange={setEditTitle} required />
          <TextField id="c-artist" label="Artist" value={editArtist} onChange={setEditArtist} required />
          <p className="meta">Changing the song removes recognized artwork and listening links. Time, place, feeling and note stay.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
            <Button onClick={applyCorrection} disabled={!editTitle.trim() || !editArtist.trim()}>Apply</Button>
          </div>
        </Panel>
      )}

      <Panel className="grid gap-4 p-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[19px]">Your Soundmark</h3>
          <span className="tag tag-private"><Icon name="lock" className="h-3 w-3" /> Private by default</span>
        </div>
        <InfoRow icon="clock" label="Captured">{formatDateTime(draft.capturedAt)}</InfoRow>
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-soft2 text-accent"><Icon name="pin" /></span>
          <div className="min-w-0 flex-1">
            <p className="meta">Location</p>
            <p className={cx("text-[15px] font-medium", line.tone === "warn" && "text-warn")} aria-live="polite">{line.text}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button small variant="secondary" onClick={() => setPinOpen(true)}>{loc.point ? "Adjust on map" : "Choose on map"}</Button>
              {!loc.point && loc.status !== "locating" && <Button small variant="secondary" onClick={onRetryLocation}>Use my current location</Button>}
              {loc.point && <Button small variant="ghost" onClick={() => setLoc({ status: "none", point: null })}>Remove location</Button>}
            </div>
          </div>
        </div>

        <div>
          <label htmlFor="place-label" className="mb-1.5 block text-[13px] font-semibold">Place name <span className="font-normal text-muted">(optional — confirm or type your own)</span></label>
          <input id="place-label" className="input" value={placeLabel} maxLength={PLACE_LABEL_MAX} onChange={(e) => setPlaceLabel(e.target.value)} placeholder="e.g. KI Café, Seoul Forest, my desk" autoComplete="off" />
          {(candidates.length > 0 || shownLabels.length > 0 || placeLookup === "loading") && (
            <div className="mt-2 grid gap-1.5">
              {placeLookup === "loading" && <span className="meta">Looking for nearby places…</span>}
              {candidates.length > 0 && (
                <div aria-label="Suggested places near you" className="flex flex-wrap gap-2">
                  {candidates.slice(0, 6).map((c) => (
                    <button key={`${c.source}-${c.name}`} type="button" className="chip max-w-full !whitespace-normal text-left" onClick={() => setPlaceLabel(c.name.slice(0, PLACE_LABEL_MAX))}
                      title={c.detail ?? undefined}>
                      {/* long venue names wrap instead of widening the form past the screen */}
                      {c.name}{c.distanceM != null ? ` · ${c.distanceM} m` : ""}
                    </button>
                  ))}
                </div>
              )}
              {shownLabels.length > 0 && (
                <div aria-label="Your saved place names" className="flex flex-wrap gap-2">
                  {shownLabels.map((s) => <button key={s} type="button" className="chip max-w-full !whitespace-normal text-left" onClick={() => setPlaceLabel(s)}>{s}</button>)}
                </div>
              )}
            </div>
          )}
          <p className="meta mt-1.5">
            Suggestions are nearby candidates, not a certain match — GPS can&apos;t tell which café you&apos;re in. Coordinates are stored separately from this name.
            {providerError && ` ${providerError}`}
          </p>
        </div>

        <TextField id="mem-title" label="Memory title (optional)" value={title} onChange={setTitle} maxLength={MEMORY_TITLE_MAX} placeholder={draft.track ? "A quiet afternoon" : "What was happening?"} />

        <div>
          <p className="mb-2 text-[13px] font-semibold">How did it feel? <span className="font-normal text-muted">Optional — one</span></p>
          <EmotionPicker value={emotion} onChange={setEmotion} label="How did this moment feel?" />
        </div>

        <div>
          <label htmlFor="note" className="text-[13px] font-semibold">A note for yourself <span className="font-normal text-muted">(optional)</span></label>
          <div className="relative mt-1.5">
            <textarea id="note" className="input pb-7" value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="What made this moment worth keeping?" />
            <span className="pointer-events-none absolute bottom-2.5 right-3 text-xs text-muted">{note.length}/{NOTE_MAX}</span>
          </div>
        </div>

        <div className="rounded-2xl border border-dashed border-line bg-soft p-3">
          <p className="text-[13px] font-semibold">Add a photo <span className="font-normal text-muted">(optional)</span></p>
          {photo ? (
            <div className="mt-2 grid gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photo.previewUrl} alt="Your attached memory photo" className="max-h-[260px] w-full rounded-xl object-cover" />
              <div className="flex gap-2">
                <label className="btn btn-sm cursor-pointer">Replace<input type="file" accept="image/*" className="sr-only" onChange={(e) => void onPhoto(e.target.files?.[0])} /></label>
                <Button small variant="ghost" onClick={() => { URL.revokeObjectURL(photo.previewUrl); setPhoto(null); }}>Remove photo</Button>
              </div>
            </div>
          ) : (
            <label className="btn btn-sm mt-2 cursor-pointer">
              <Icon name="camera" className="h-4 w-4" /> Choose a photo
              <input type="file" accept="image/*" className="sr-only" aria-label="Add a photo" onChange={(e) => void onPhoto(e.target.files?.[0])} />
            </label>
          )}
          {photoError && <p className="mt-2 text-[13px] text-danger">{photoError}</p>}
          <p className="meta mt-1.5">Compressed on your device; location data inside the photo is removed. {mode === "live" ? "Stored privately — only you can see it." : "Stored only in this browser."}</p>
        </div>
      </Panel>

      {error && <Notice tone="error">{error}</Notice>}
      <Button block onClick={save} disabled={saving}>
        {saving ? "Saving…" : "Save Soundmark"} {!saving && <Icon name="arrow" className="h-4 w-4" />}
      </Button>
      {loc.status === "locating" && !loc.point && <p className="meta text-center">You can save now — the memory will be unplaced if no location is found yet.</p>}

      <PinPickerDialog
        open={pinOpen}
        initial={loc.point ? { lat: loc.point.lat, lng: loc.point.lng } : null}
        center={pinCenter}
        onCancel={() => setPinOpen(false)}
        onConfirm={(p) => {
          setLoc({ status: "manual", point: { lat: p.lat, lng: p.lng, accuracy: null, source: "manual_pin" } });
          setPinOpen(false);
        }}
      />
    </div>
  );
}

function InfoRow({ icon, label, children }: { icon: "clock" | "pin"; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-soft2 text-accent"><Icon name={icon} /></span>
      <div>
        <p className="meta">{label}</p>
        <p className="text-[15px] font-medium">{children}</p>
      </div>
    </div>
  );
}

function SavedPanel({ soundmark: initial, photoFailed, onAnother }: { soundmark: Soundmark; photoFailed: PreparedPhoto | null; onAnother: () => void }) {
  const { repo, resolvePhoto, refresh } = useApp();
  const [m, setM] = useState(initial);
  const [publishOpen, setPublishOpen] = useState(false);
  const [pending, setPending] = useState<PreparedPhoto | null>(photoFailed);
  const [retrying, setRetrying] = useState(false);
  const [published, setPublished] = useState<string | null>(null);
  const sample = m.collection === "sample";

  const retryPhoto = async () => {
    if (!repo || !pending) return;
    setRetrying(true);
    try {
      const path = await repo.uploadMemoryPhoto(m.id, pending.blob);
      setM(await repo.updateSoundmark(m.id, { photoPath: path }));
      setPending(null);
      await refresh();
    } catch {
      /* keep the retry button */
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="mx-auto grid max-w-[620px] gap-4 pt-2">
      <Panel className="grid gap-4 p-5 fade-in">
        <div className="grid gap-3 rounded-2xl border border-line bg-soft p-4">
          {m.photoPath ? (
            <PhotoImg path={m.photoPath} resolve={resolvePhoto} alt="Your memory photo" className="max-h-[260px] w-full rounded-xl object-cover" />
          ) : (
            <div className="aspect-[2.4/1] overflow-hidden rounded-xl"><SongArt track={m.track} seed={m.id} emotion={m.emotion} depth={memoryDepth(m)} size="fill" rounded="" /></div>
          )}
          <div>
            <div className="eyebrow">{m.placeLabel ?? (m.location ? "Saved location" : "Unplaced")} · {formatDateTime(m.capturedAt)}</div>
            <h1 className="mt-1.5 text-[30px]">{memoryTitle(m)}</h1>
            {m.track && m.memoryTitle && <p className="text-muted">{m.track.title} — {m.track.artist}</p>}
          </div>
          {m.note && <p>{m.note}</p>}
          <span className="tag tag-private justify-self-start"><Icon name="lock" className="h-3 w-3" /> Saved to {sample ? "the Sample collection" : "My Archive"}</span>
        </div>
        {pending && (
          <Notice tone="warn" title="The photo didn't upload">
            Your memory is saved. <button type="button" className="font-semibold underline" onClick={retryPhoto} disabled={retrying}>{retrying ? "Retrying…" : "Retry photo upload"}</button>
          </Notice>
        )}
        {published ? (
          <Notice tone="ok" title="Dropped on the KAIST Shared Field">
            Your private note stays private. <Link className="font-semibold underline" href={`/drop/${published}`}>Open the public Drop</Link>
          </Notice>
        ) : sample ? (
          <p className="meta">Sample memories can&apos;t be published to the shared field.</p>
        ) : (
          <>
            <div>
              <h2 className="text-[20px]">Leave this sound for someone else?</h2>
              <p className="meta mt-1">You choose exactly what appears on the KAIST Shared Field. Nothing private is published automatically.</p>
              {(!m.location || !fieldKeyFor(m.location.lat, m.location.lng)) && (
                <p className="meta mt-1">{m.location ? "This memory was saved outside the KAIST beta field, so it stays private here." : "This memory has no place yet."} You can still share it at any point inside the field.</p>
              )}
            </div>
            <Button block onClick={() => setPublishOpen(true)}>Drop on the shared field</Button>
          </>
        )}
        <div className="grid gap-2 sm:grid-cols-2">
          <ButtonLink variant="secondary" href={`/memory/${m.id}`}>{published ? "View memory" : "Keep it just for me"}</ButtonLink>
          <ButtonLink variant="secondary" href="/archive">View my archive</ButtonLink>
        </div>
        <Button variant="ghost" block onClick={onAnother}>Capture another moment</Button>
      </Panel>
      <PublishSheet source={m} open={publishOpen} onClose={() => setPublishOpen(false)} onPublished={(d) => setPublished(d.id)} />
    </div>
  );
}
