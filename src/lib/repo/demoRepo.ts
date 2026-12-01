import { isEmotion, normalizeEmotion } from "@/lib/domain/emotions";
import { applyCreate, usageFor, type PlaylistStore } from "@/lib/domain/allowance";
import { blankTrack, itemToTrack } from "@/lib/domain/drops";
import { distanceMeters } from "@/lib/domain/geo";
import type {
  AppMode, Collection, CreatePlaylistRequest, CreatePlaylistResult, MemoryPlaylist, NearbyQuery, NewSoundmarkInput,
  PickupRequest, PickupResult, PublicDrop, PublishDropRequest, ReportReason, Soundmark, SoundmarkPatch, UsageState,
} from "@/lib/domain/types";
import { buildSampleSoundmarks } from "@/fixtures/sampleSoundmarks";
import { isSampleDropId, sampleDrop, sampleNearby } from "./sampleField";
import { RepoError, type AccountInfo, type Repository, type ResearchEvent } from "./types";

/**
 * Demo repository: everything stays in THIS browser (localStorage + IndexedDB for photos).
 * "Community" Drops in demo mode are only the Drops published in this browser — there is no server, so they are
 * never visible to anyone else. Business rules match the live database functions.
 */

export interface KeyValueStorage {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export interface PhotoStore {
  put(key: string, blob: Blob): Promise<void>;
  delete(key: string): Promise<void>;
  url(key: string): Promise<string | null>;
}

interface StoredDrop extends Omit<PublicDrop, "distanceM" | "isOwn" | "origin"> {
  requestId: string;
  sourceSoundmarkId: string | null;
  reports: number;
}

interface DemoStateV2 extends PlaylistStore {
  version: 2;
  userId: string;
  soundmarks: Soundmark[];
  saveKeys: Record<string, string>;
  drops: StoredDrop[];
  /** pickup requestId → created soundmark ids */
  pickups: Record<string, string[]>;
  reported: string[];
  events: ResearchEvent[];
  sampleSeeded: boolean;
}

const KEY_V1 = "soundscape.demo.v1";
const KEY = "soundscape.demo.v2";
const MAX_EVENTS = 3000;

export function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** Older demo data (v1, before Field 04) is upgraded in place: memories and playlists are kept. */
export function upgradeDemoState(raw: unknown): DemoStateV2 | null {
  const s = upgradeShape(raw);
  return s ? normalizeMoods(s) : null;
}

/** Mood layer: legacy feelings (calm, bittersweet, …) are shown as unspecified; stored text is otherwise kept. */
function normalizeMoods(s: DemoStateV2): DemoStateV2 {
  return {
    ...s,
    soundmarks: s.soundmarks.map((m) => ({ ...m, emotion: normalizeEmotion(m.emotion) })),
    drops: s.drops.map((d) => ({ ...d, emotion: normalizeEmotion(d.emotion) })),
    playlists: s.playlists.map((p) => (p.criteria ? { ...p, criteria: { ...p.criteria, emotions: (p.criteria.emotions ?? []).filter(isEmotion) } } : p)),
  };
}

function upgradeShape(raw: unknown): DemoStateV2 | null {
  const v = raw as Record<string, unknown> | null;
  if (!v || typeof v !== "object") return null;
  if (v.version === 2) return v as unknown as DemoStateV2;
  if (v.version !== 1) return null;
  const sms = (v.soundmarks as Soundmark[] | undefined) ?? [];
  return {
    version: 2,
    userId: String(v.userId ?? `demo-${uuid()}`),
    soundmarks: sms.map((m) => ({ ...m, memoryTitle: m.memoryTitle ?? null, photoPath: m.photoPath ?? null, pickup: m.pickup ?? null, identifiedAt: m.identifiedAt ?? null })),
    playlists: ((v.playlists as MemoryPlaylist[] | undefined) ?? []).map((p) => ({ ...p })),
    usage: (v.usage as Record<string, number> | undefined) ?? {},
    saveKeys: (v.saveKeys as Record<string, string> | undefined) ?? {},
    drops: [],
    pickups: {},
    reported: [],
    events: (v.events as ResearchEvent[] | undefined) ?? [],
    sampleSeeded: Boolean(v.sampleSeeded),
  };
}

export class DemoRepository implements Repository {
  readonly mode: AppMode = "demo";
  private state: DemoStateV2 | null = null;

  constructor(
    private storage: KeyValueStorage,
    private photos: PhotoStore,
    private now: () => Date = () => new Date(),
  ) {}

  private load(): DemoStateV2 {
    if (this.state) return this.state;
    let s: DemoStateV2 | null = null;
    try {
      const raw = this.storage.getItem(KEY) ?? this.storage.getItem(KEY_V1);
      if (raw) s = upgradeDemoState(JSON.parse(raw));
    } catch {
      s = null;
    }
    if (!s) {
      s = {
        version: 2, userId: `demo-${uuid()}`, soundmarks: [], playlists: [], usage: {}, saveKeys: {}, drops: [],
        pickups: {}, reported: [], events: [], sampleSeeded: false,
      };
    }
    this.state = s;
    return s;
  }

  private commit(next: DemoStateV2) {
    try {
      this.storage.setItem(KEY, JSON.stringify(next));
    } catch {
      throw new RepoError("storage_failed", "This browser could not save the change (storage may be full or blocked).");
    }
    this.state = next;
  }

  /* ---------- identity ---------- */

  async hasSession() {
    return true;
  }
  async ensureSession() {
    const s = this.load();
    this.commit(s);
    return { userId: s.userId };
  }
  async account(): Promise<AccountInfo> {
    return { userId: this.load().userId, isAnonymous: true, email: null, canLink: false };
  }
  async linkEmail() {
    throw new RepoError("demo_mode", "Account linking needs the live configuration. Demo data stays in this browser.");
  }
  async signInWithEmail() {
    throw new RepoError("demo_mode", "Signing in needs the live configuration.");
  }
  async signOut() {
    /* demo has no account */
  }
  async getAccessToken() {
    return null;
  }

  /* ---------- memories ---------- */

  async ensureSampleSeeded() {
    const s = this.load();
    if (s.sampleSeeded) return;
    this.commit({ ...s, soundmarks: [...s.soundmarks, ...buildSampleSoundmarks(this.now())], sampleSeeded: true });
  }

  async listSoundmarks(c: Collection) {
    return this.load().soundmarks.filter((m) => m.collection === c).sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  }

  async createSoundmark(input: NewSoundmarkInput, _appMode: AppMode) {
    const s = this.load();
    const existingId = s.saveKeys[input.clientRequestId];
    if (existingId) {
      const existing = s.soundmarks.find((m) => m.id === existingId);
      if (existing) return existing;
    }
    if ((input.collection === "sample") !== (input.captureSource === "sample")) {
      throw new RepoError("invalid_collection", "Sample content can only be saved to the Sample collection.");
    }
    if (input.captureSource === "pickup") throw new RepoError("invalid_source", "Pickups are created through pickUpDrop.");
    if (input.captureSource === "later" && input.track) throw new RepoError("invalid_source", "An identify-later moment has no song yet.");
    if (input.pickup && input.collection !== "sample") throw new RepoError("invalid_source", "Only sample pickups are created directly.");
    const ts = this.now().toISOString();
    const m: Soundmark = {
      id: uuid(),
      collection: input.collection,
      captureSource: input.captureSource,
      correctedFromRecognition: input.correctedFromRecognition,
      track: input.track,
      memoryTitle: input.memoryTitle?.trim() || null,
      capturedAt: input.capturedAt,
      timezone: input.timezone,
      location: input.location,
      placeLabel: input.placeLabel,
      emotion: input.emotion,
      note: input.note,
      photoPath: null,
      pickup: input.pickup ?? null,
      identifiedAt: null,
      createdAt: ts,
      updatedAt: ts,
    };
    this.commit({ ...s, soundmarks: [m, ...s.soundmarks], saveKeys: { ...s.saveKeys, [input.clientRequestId]: m.id } });
    return m;
  }

  async updateSoundmark(id: string, patch: SoundmarkPatch) {
    const s = this.load();
    const cur = s.soundmarks.find((m) => m.id === id);
    if (!cur) throw new RepoError("not_found", "This memory no longer exists.");
    const next: Soundmark = { ...cur, ...patch, updatedAt: this.now().toISOString() };
    this.commit({ ...s, soundmarks: s.soundmarks.map((m) => (m.id === id ? next : m)) });
    return next;
  }

  async setSoundmarkTrack(id: string, title: string, artist: string) {
    const s = this.load();
    const cur = s.soundmarks.find((m) => m.id === id);
    if (!cur) throw new RepoError("not_found", "This memory no longer exists.");
    if (!title.trim() || !artist.trim()) throw new RepoError("invalid", "Enter a song title and artist.");
    if (cur.captureSource === "pickup" && cur.track) throw new RepoError("invalid", "Picked-up songs keep the song from the original Drop.");
    const now = this.now().toISOString();
    const next: Soundmark = {
      ...cur,
      track: blankTrack(title, artist),
      captureSource: cur.captureSource === "later" || cur.captureSource === "recognized" ? "manual" : cur.captureSource,
      correctedFromRecognition: cur.correctedFromRecognition || cur.captureSource === "recognized",
      identifiedAt: now,
      updatedAt: now,
    };
    this.commit({ ...s, soundmarks: s.soundmarks.map((m) => (m.id === id ? next : m)) });
    return next;
  }

  async deleteSoundmark(id: string) {
    const s = this.load();
    const m = s.soundmarks.find((x) => x.id === id);
    if (m?.photoPath) await this.photos.delete(m.photoPath).catch(() => undefined);
    this.commit({ ...s, soundmarks: s.soundmarks.filter((x) => x.id !== id) });
  }

  /* ---------- photos ---------- */

  async uploadMemoryPhoto(soundmarkId: string, photo: Blob) {
    const key = `${this.load().userId}/${soundmarkId}/${uuid()}.jpg`;
    try {
      await this.photos.put(key, photo);
    } catch {
      throw new RepoError("photo_failed", "The photo couldn't be stored in this browser. Your memory is saved; try adding the photo again.");
    }
    return key;
  }
  async deleteMemoryPhoto(path: string) {
    await this.photos.delete(path).catch(() => undefined);
  }
  resolvePhoto(path: string) {
    return this.photos.url(path);
  }
  resolveDropPhoto(path: string) {
    return this.photos.url(path);
  }

  /* ---------- shared Sound Field (this browser only) ---------- */

  private toPublic(d: StoredDrop): PublicDrop {
    const { requestId: _r, sourceSoundmarkId: _s, reports: _n, ...pub } = d;
    return { ...pub, isOwn: true, origin: "community" };
  }

  async nearbyDrops(q: NearbyQuery) {
    if (q.origin === "sample") return sampleNearby(q, this.now());
    return this.load()
      .drops.filter((d) => d.status === "published" && d.reports < 3)
      .map((d) => ({ ...this.toPublic(d), distanceM: Math.round(distanceMeters(q, d.place)) }))
      .filter((d) => d.distanceM <= q.radiusM)
      .filter((d) => !q.since || d.createdAt >= q.since)
      .filter((d) => !q.emotion || d.emotion === q.emotion)
      .filter((d) => !q.kind || d.kind === q.kind)
      .sort((a, b) => a.distanceM - b.distanceM || b.createdAt.localeCompare(a.createdAt));
  }

  async getDrop(id: string) {
    if (isSampleDropId(id)) return sampleDrop(id, this.now());
    const d = this.load().drops.find((x) => x.id === id);
    return d ? this.toPublic(d) : null;
  }

  async myDrops() {
    return this.load().drops.map((d) => this.toPublic(d)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async publishDrop(req: PublishDropRequest) {
    const s = this.load();
    const existing = s.drops.find((d) => d.requestId === req.requestId);
    if (existing) return { status: "existing" as const, drop: this.toPublic(existing) };
    validateDrop(req);
    const recent = s.drops.filter((d) => this.now().getTime() - new Date(d.createdAt).getTime() < 86_400_000).length;
    if (recent >= 20) throw new RepoError("drop_rate_limited", "You've left 20 Drops today. Try again tomorrow.");
    const id = uuid();
    let photoPath: string | null = null;
    if (req.photo) {
      photoPath = `${s.userId}/drop-${id}.jpg`;
      await this.photos.put(photoPath, req.photo).catch(() => {
        throw new RepoError("photo_failed", "The public photo couldn't be stored. Publish without it or try again.");
      });
    }
    const place = req.place.catalogKey
      ? { id: `catalog-${req.place.catalogKey}`, catalogKey: req.place.catalogKey, name: req.place.name, lat: req.place.lat, lng: req.place.lng, kind: "catalog" as const, approximate: true }
      : {
          id: `user-${req.place.name.toLowerCase()}-${req.place.lat.toFixed(3)}-${req.place.lng.toFixed(3)}`,
          catalogKey: null, name: req.place.name.trim(), lat: round3(req.place.lat), lng: round3(req.place.lng), kind: "user" as const, approximate: true,
        };
    const drop: StoredDrop = {
      id, requestId: req.requestId, kind: req.kind, title: req.title.trim().slice(0, 80), context: req.context,
      message: req.message?.trim() || null, emotion: req.emotion, alias: req.alias?.trim() || null, photoPath,
      status: "published", createdAt: this.now().toISOString(), withdrawnAt: null, place,
      items: req.items.map((t, position) => ({ ...itemToTrack(t), position })),
      sourceSoundmarkId: req.sourceSoundmarkId, reports: 0,
    };
    this.commit({ ...this.load(), drops: [drop, ...this.load().drops] });
    return { status: "created" as const, drop: this.toPublic(drop) };
  }

  async withdrawDrop(id: string) {
    const s = this.load();
    const d = s.drops.find((x) => x.id === id);
    if (!d) throw new RepoError("not_found", "This Drop no longer exists.");
    if (d.photoPath) await this.photos.delete(d.photoPath).catch(() => undefined);
    this.commit({
      ...s,
      drops: s.drops.map((x) => (x.id === id ? { ...x, status: "withdrawn", withdrawnAt: this.now().toISOString(), photoPath: null } : x)),
    });
  }

  async reportDrop(id: string, _reason: ReportReason, _details: string | null) {
    const s = this.load();
    if (s.reported.includes(id)) return;
    this.commit({ ...s, reported: [...s.reported, id], drops: s.drops.map((d) => (d.id === id ? { ...d, reports: d.reports + 1 } : d)) });
  }

  async pickUpDrop(req: PickupRequest): Promise<PickupResult> {
    const s = this.load();
    const prior = s.pickups[req.requestId];
    const collection: Collection = req.drop.origin === "sample" ? "sample" : "personal";
    if (prior) return { status: "existing", soundmarkIds: prior, collection };
    const drop = await this.getDrop(req.drop.id);
    if (!drop || drop.status !== "published") throw new RepoError("drop_unavailable", "This Drop is no longer available.");
    const positions = [...new Set(req.positions)].sort((a, b) => a - b);
    if (drop.items.length === 0 && positions.length > 0) throw new RepoError("invalid_positions", "This moment has no songs to choose.");
    if (drop.items.length > 0 && positions.length === 0) throw new RepoError("choose_song", "Choose at least one song.");
    if (!positions.every((p) => drop.items.some((i) => i.position === p))) throw new RepoError("invalid_positions", "Some songs are not part of this Drop.");

    const pickupId = uuid();
    const source = {
      pickupId, dropId: drop.origin === "sample" ? null : drop.id, sampleRef: drop.origin === "sample" ? drop.id : null,
      dropTitle: drop.title, placeName: drop.place.name, placeLat: drop.place.lat, placeLng: drop.place.lng, alias: drop.alias, context: drop.context, droppedAt: drop.createdAt,
    };
    const ts = this.now().toISOString();
    const make = (track: Soundmark["track"]): Soundmark => ({
      id: uuid(), collection, captureSource: collection === "sample" ? "sample" : "pickup", correctedFromRecognition: false,
      track, memoryTitle: track ? null : drop.title, capturedAt: ts, timezone: "Asia/Seoul", location: null, placeLabel: null,
      emotion: req.emotion, note: req.reflection?.trim() || null, photoPath: null, pickup: source, identifiedAt: null,
      createdAt: ts, updatedAt: ts,
    });
    const created = drop.items.length === 0 ? [make(null)] : drop.items.filter((i) => positions.includes(i.position)).map((i) => make(itemToTrack(i)));
    this.commit({
      ...this.load(),
      soundmarks: [...created, ...this.load().soundmarks],
      pickups: { ...this.load().pickups, [req.requestId]: created.map((m) => m.id) },
    });
    return { status: "created", soundmarkIds: created.map((m) => m.id), collection };
  }

  /* ---------- playlists ---------- */

  async listPlaylists(c: Collection) {
    return this.load().playlists.filter((p) => p.collection === c);
  }

  async createPlaylist(req: CreatePlaylistRequest): Promise<CreatePlaylistResult> {
    const s = this.load();
    let out: ReturnType<typeof applyCreate>;
    try {
      out = applyCreate(s, req, s.soundmarks, this.now(), uuid);
    } catch (e) {
      throw new RepoError("invalid_soundmarks", (e as Error).message);
    }
    if (out.result.status === "created") this.commit({ ...s, playlists: out.store.playlists, usage: out.store.usage });
    return out.result;
  }

  async updatePlaylist(id: string, title: string, soundmarkIds: string[]) {
    const s = this.load();
    const p = s.playlists.find((x) => x.id === id);
    if (!p) throw new RepoError("not_found", "This playlist no longer exists.");
    const ids = [...new Set(soundmarkIds)];
    if (!ids.length) throw new RepoError("empty", "A playlist needs at least one memory.");
    const own = new Set(s.soundmarks.filter((m) => m.collection === p.collection).map((m) => m.id));
    if (!ids.every((x) => own.has(x))) throw new RepoError("invalid_soundmarks", "A selected memory is not in this collection.");
    const next = { ...p, title: title.trim().slice(0, 80) || p.title, soundmarkIds: ids };
    this.commit({ ...s, playlists: s.playlists.map((x) => (x.id === id ? next : x)) });
    return next;
  }

  async deletePlaylist(id: string) {
    const s = this.load();
    this.commit({ ...s, playlists: s.playlists.filter((p) => p.id !== id) });
  }

  async getUsage(c: Collection): Promise<UsageState> {
    return usageFor(this.load(), c, this.now());
  }

  async recognitionStatus() {
    return null;
  }

  /* ---------- research ---------- */

  async resetSampleCollection() {
    const s = this.load();
    const usage = Object.fromEntries(Object.entries(s.usage).filter(([k]) => !k.startsWith("sample:")));
    this.commit({
      ...s,
      soundmarks: [...s.soundmarks.filter((m) => m.collection !== "sample"), ...buildSampleSoundmarks(this.now())],
      playlists: s.playlists.filter((p) => p.collection !== "sample"),
      usage,
      sampleSeeded: true,
    });
  }

  async logEvent(e: Omit<ResearchEvent, "id" | "at">) {
    const s = this.load();
    const ev: ResearchEvent = { ...e, id: uuid(), at: this.now().toISOString() };
    this.commit({ ...s, events: [...s.events, ev].slice(-MAX_EVENTS) });
  }

  async listEvents(sessionId: string) {
    return this.load().events.filter((e) => e.sessionId === sessionId);
  }
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function validateDrop(req: PublishDropRequest) {
  if (!req.title.trim()) throw new RepoError("title_required", "Give your Drop a title.");
  if (req.kind === "moment" && req.items.length > 1) throw new RepoError("moment_has_one_song", "A Moment Drop has at most one song.");
  if (req.kind === "playlist" && (req.items.length < 3 || req.items.length > 5)) {
    throw new RepoError("playlist_needs_3_to_5_songs", "A Playlist Drop needs 3–5 songs.");
  }
  if (!req.place.name.trim()) throw new RepoError("place_name_required", "Name the public place for this Drop.");
  if (!Number.isFinite(req.place.lat) || !Number.isFinite(req.place.lng)) {
    throw new RepoError("place_coordinates_required", "Choose where this public place is on the map.");
  }
  if (req.items.some((t) => !t.title.trim() || !t.artist.trim())) throw new RepoError("item_invalid", "Every song needs a title and artist.");
}
