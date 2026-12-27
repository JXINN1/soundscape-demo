import { isEmotion, normalizeEmotion } from "@/lib/domain/emotions";
import { applyCreate, usageFor, type PlaylistStore } from "@/lib/domain/allowance";
import { blankTrack, itemToTrack } from "@/lib/domain/drops";
import { distanceMeters } from "@/lib/domain/geo";
import type {
  AppMode, Collection, ContentSource, CreatePlaylistRequest, CreatePlaylistResult, FieldQuery, MemoryPlaylist, NearbyQuery,
  NewSoundmarkInput, PickupRequest, PickupResult, PublicDrop, PublicPlace, PublishDropRequest, ReportReason, Soundmark,
  SoundmarkPatch, UsageState,
} from "@/lib/domain/types";
import { computeCharts, seoulDay, type ChartsQuery, type FieldCharts, type RankDrop } from "@/lib/discovery/rankings";
import {
  INVITE_REWARD, boardNameProblem, milestoneProgress, periodBounds, previewBoard, previewWalletStart,
  type BoardPeriod, type ContributorBoard, type CreditWallet, type DropPerformance, type InviteAcceptStatus, type InviteInfo,
} from "@/lib/discovery/contributors";
import { withOffline, type WaitlistProduct, type WaitlistState } from "@/lib/business/catalog";
import { TrackIdentity } from "@/lib/discovery/trackIdentity";
import { publicPointFor } from "@/lib/fields/geometry";
import { fieldByKey, KAIST_FIELD } from "@/lib/fields/kaist";
import { KAIST_HUBS } from "@/lib/fields/kaistSeed.generated";
import { catalogPlaceId, fieldKeyFor, hubPlace, seedPublicDrops } from "@/lib/fields/runtime";
import { buildSampleSoundmarks } from "@/fixtures/sampleSoundmarks";
import { PLACE_CATALOG } from "@/lib/places/catalog";
import { sampleNearby } from "./sampleField";
import { credentialProblem, normalizeUsername, RepoError, type AccountInfo, type ActivityEvent, type Repository, type ResearchEvent } from "./types";

/**
 * Demo repository: everything stays in THIS browser (localStorage + IndexedDB for photos). The field shows the 50
 * curated starter picks (from the checked-in manifest, fixed ids and dates) plus Drops published in this browser.
 * Pickups, plays and opens are this browser's own activity — never presented as cross-user statistics.
 * Business rules mirror the live database functions (migration 0005).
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

interface StoredDrop extends Omit<PublicDrop, "distanceM" | "isOwn" | "origin" | "contentSource" | "seedKey" | "editorialOrder" | "tags" | "contributorId" | "fieldKey" | "inField"> {
  requestId: string;
  sourceSoundmarkId: string | null;
  reports: number;
  /** always this browser's user for stored Drops */
  ownerId?: string;
}

/** Durable (source Drop, position) registry — kept when the saved memory is removed (mirrors public.pickup_facts). */
interface DemoFact {
  soundmarkId: string | null;
  firstAt: string;
  trackKey: string | null;
  placeId: string;
  fieldKey: string | null;
  dropOwner: string | null;
  contentSource: ContentSource;
}

interface DemoActivity {
  kind: ActivityEvent["kind"];
  dropId: string;
  position: number;
  trackKey: string;
  placeId: string;
  fieldKey: string;
  day: string;
  at: string;
}

interface DemoStateV3 extends PlaylistStore {
  version: 3;
  userId: string;
  /** 32 hex — this browser's local activity actor */
  visitorId: string;
  soundmarks: Soundmark[];
  saveKeys: Record<string, string>;
  drops: StoredDrop[];
  /** pickup requestId → saved memory ids */
  pickups: Record<string, string[]>;
  /** `${dropId}:${position}` → fact */
  pickupFacts: Record<string, DemoFact>;
  activity: DemoActivity[];
  trackAliases: Record<string, string>;
  reported: string[];
  events: ResearchEvent[];
  sampleSeeded: boolean;
}

const KEY_V1 = "soundscape.demo.v1";
const KEY_V2 = "soundscape.demo.v2";
const KEY = "soundscape.demo.v3";
/** demo study accounts (this browser only): { [username]: { userId, salt, hash, createdAt } } */
export const DEMO_ACCOUNTS_KEY = "soundscape.demo.accounts";
/** the signed-in demo account's username */
export const DEMO_CURRENT_KEY = "soundscape.demo.account";
/** set once the first account on this browser took over pre-account demo data */
const DEMO_LEGACY_ADOPTED_KEY = "soundscape.demo.legacyAdopted";
/** Preview invites and waitlist are shared by the study accounts of this browser. */
const DEMO_INVITES_KEY = "soundscape.demo.invites";
const DEMO_WAITLIST_KEY = "soundscape.demo.waitlist";
/** Each demo account's data lives under its own key; with no account (unit tests, legacy) the old key is used. */
export const demoDataKey = (username: string | null) => (username ? `${KEY}:${username}` : KEY);

interface DemoAccountRecord {
  userId: string;
  salt: string;
  hash: string;
  createdAt: string;
}

const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
async function hashPassword(password: string, saltB64: string): Promise<string> {
  const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 120_000, hash: "SHA-256" }, key, 256);
  return b64(new Uint8Array(bits));
}
const MAX_EVENTS = 3000;
const MAX_ACTIVITY = 5000;
const ACTOR_DAILY_CAP = 400;

export function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

const hex32 = () => uuid().replace(/-/g, "");

function emptyState(): DemoStateV3 {
  return {
    version: 3, userId: `demo-${uuid()}`, visitorId: hex32(), soundmarks: [], playlists: [], usage: {}, saveKeys: {}, drops: [],
    pickups: {}, pickupFacts: {}, activity: [], trackAliases: {}, reported: [], events: [], sampleSeeded: false,
  };
}

/**
 * Older demo data is upgraded in place (v1 → v2 → v3). Memories, playlists, photos, Drops and the legacy sample
 * collection are kept exactly; nothing is cleared and no fictional history is promoted to personal visits.
 */
export function upgradeDemoState(raw: unknown): DemoStateV3 | null {
  const v2 = upgradeToV2(raw);
  if (!v2) return null;
  const s = normalizeMoods(v2);
  if ((s as unknown as { version: number }).version === 3) return s as unknown as DemoStateV3;
  return toV3(s);
}

interface DemoStateV2 extends PlaylistStore {
  version: 2;
  userId: string;
  soundmarks: Soundmark[];
  saveKeys: Record<string, string>;
  drops: StoredDrop[];
  pickups: Record<string, string[]>;
  reported: string[];
  events: ResearchEvent[];
  sampleSeeded: boolean;
}

/** Mood layer: legacy feelings (calm, bittersweet, …) are shown as unspecified; stored text is otherwise kept. */
function normalizeMoods<T extends { soundmarks: Soundmark[]; drops: StoredDrop[]; playlists: MemoryPlaylist[] }>(s: T): T {
  return {
    ...s,
    soundmarks: s.soundmarks.map((m) => ({ ...m, emotion: normalizeEmotion(m.emotion) })),
    drops: s.drops.map((d) => ({ ...d, emotion: normalizeEmotion(d.emotion) })),
    playlists: s.playlists.map((p) => (p.criteria ? { ...p, criteria: { ...p.criteria, emotions: (p.criteria.emotions ?? []).filter(isEmotion) } } : p)),
  };
}

function upgradeToV2(raw: unknown): DemoStateV2 | null {
  const v = raw as Record<string, unknown> | null;
  if (!v || typeof v !== "object") return null;
  if (v.version === 2 || v.version === 3) return v as unknown as DemoStateV2;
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

function toV3(s: DemoStateV2): DemoStateV3 {
  const identity = new TrackIdentity({});
  seedPublicDrops(identity); // starter picks register their identities first (as the live import does)
  const drops: StoredDrop[] = [...s.drops]
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((d) => ({ ...d, ownerId: d.ownerId ?? s.userId, items: d.items.map((i) => ({ ...i, trackKey: i.trackKey ?? identity.resolve(i) })) }));
  const byId = new Map(drops.map((d) => [d.id, d]));
  // Backfill per-item facts from existing personal pickups (earliest wins). Duplicated memories are kept as they are.
  const facts: Record<string, DemoFact> = {};
  for (const m of [...s.soundmarks].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (m.collection !== "personal" || m.captureSource !== "pickup" || !m.pickup?.dropId) continue;
    const d = byId.get(m.pickup.dropId);
    if (!d) continue;
    const item = m.track ? d.items.find((i) => i.title === m.track!.title && i.artist === m.track!.artist) : null;
    const pos = item ? item.position : d.items.length === 0 ? -1 : null;
    if (pos == null) continue;
    const k = `${d.id}:${pos}`;
    if (facts[k]) continue;
    facts[k] = {
      soundmarkId: m.id, firstAt: m.createdAt, trackKey: item?.trackKey ?? null, placeId: d.place.id,
      fieldKey: fieldKeyFor(d.place.lat, d.place.lng), dropOwner: d.ownerId ?? s.userId, contentSource: "community",
    };
  }
  return {
    ...s,
    version: 3,
    visitorId: hex32(),
    drops,
    pickupFacts: facts,
    activity: [],
    trackAliases: identity.aliases,
  };
}

/** Catalog presentation: a hub's current name/coordinates (like the live places row); other places as stored. */
function presentPlace(p: PublicPlace): PublicPlace {
  if (p.catalogKey) {
    const hub = hubPlace(p.catalogKey);
    if (hub) return { ...p, name: hub.name, lat: hub.lat, lng: hub.lng, fieldKey: hub.fieldKey };
  }
  return { ...p, fieldKey: fieldKeyFor(p.lat, p.lng) };
}

export class DemoRepository implements Repository {
  readonly mode: AppMode = "demo";
  private state: DemoStateV3 | null = null;
  private seedCache: { aliases: string; drops: PublicDrop[] } | null = null;

  constructor(
    private storage: KeyValueStorage,
    private photos: PhotoStore,
    private now: () => Date = () => new Date(),
  ) {}

  private load(): DemoStateV3 {
    if (this.state) return this.state;
    let s: DemoStateV3 | null = null;
    try {
      const user = this.currentUsername();
      const raw = user ? this.storage.getItem(demoDataKey(user)) : this.storage.getItem(KEY) ?? this.storage.getItem(KEY_V2) ?? this.storage.getItem(KEY_V1);
      if (raw) s = upgradeDemoState(JSON.parse(raw));
    } catch {
      s = null;
    }
    if (!s) {
      s = emptyState();
      const identity = new TrackIdentity({});
      seedPublicDrops(identity);
      s.trackAliases = identity.aliases;
    }
    this.state = s;
    return s;
  }

  private commit(next: DemoStateV3) {
    try {
      this.storage.setItem(demoDataKey(this.currentUsername()), JSON.stringify(next));
    } catch {
      throw new RepoError("storage_failed", "This browser could not save the change (storage may be full or blocked).");
    }
    this.state = next;
  }

  private identity() {
    return new TrackIdentity({ ...this.load().trackAliases });
  }

  /** Curated starter picks with this browser's canonical track keys. */
  private seeds(): PublicDrop[] {
    const aliases = JSON.stringify(this.load().trackAliases);
    if (this.seedCache?.aliases === aliases) return this.seedCache.drops;
    const drops = seedPublicDrops(this.identity());
    this.seedCache = { aliases, drops };
    return drops;
  }

  /* ---------- identity ---------- */

  private currentUsername(): string | null {
    try {
      const u = this.storage.getItem(DEMO_CURRENT_KEY);
      return u && this.accounts()[u] ? u : null;
    } catch {
      return null;
    }
  }
  private accounts(): Record<string, DemoAccountRecord> {
    try {
      return JSON.parse(this.storage.getItem(DEMO_ACCOUNTS_KEY) ?? "{}") as Record<string, DemoAccountRecord>;
    } catch {
      return {};
    }
  }
  private switchTo(username: string | null) {
    this.storage.setItem(DEMO_CURRENT_KEY, username ?? "");
    this.state = null; // next load() reads that account's own data
  }

  async hasSession() {
    return true;
  }
  async ensureSession() {
    const s = this.load();
    this.commit(s);
    return { userId: s.userId };
  }
  async currentAccount() {
    const u = this.currentUsername();
    if (!u) return null;
    return { userId: this.accounts()[u].userId, username: u };
  }
  async signUpWithUsername(rawUsername: string, password: string) {
    const username = normalizeUsername(rawUsername);
    const problem = credentialProblem(username, password);
    if (problem) throw new RepoError("invalid_credentials_format", problem);
    const all = this.accounts();
    if (all[username]) throw new RepoError("username_taken", "That ID is already taken. Choose another one.");
    const salt = b64(crypto.getRandomValues(new Uint8Array(16)));
    const rec: DemoAccountRecord = { userId: uuid(), salt, hash: await hashPassword(password, salt), createdAt: this.now().toISOString() };
    // The first account on this browser takes over memories saved here before accounts existed (nothing is lost).
    if (!this.storage.getItem(DEMO_LEGACY_ADOPTED_KEY)) {
      const legacy = this.storage.getItem(KEY) ?? this.storage.getItem(KEY_V2) ?? this.storage.getItem(KEY_V1);
      if (legacy) {
        try {
          const st = upgradeDemoState(JSON.parse(legacy));
          if (st) this.storage.setItem(demoDataKey(username), JSON.stringify({ ...st, userId: rec.userId }));
        } catch {
          /* unreadable legacy data: start fresh */
        }
      }
      this.storage.setItem(DEMO_LEGACY_ADOPTED_KEY, "1");
    }
    this.storage.setItem(DEMO_ACCOUNTS_KEY, JSON.stringify({ ...all, [username]: rec }));
    this.switchTo(username);
    const st = this.load();
    if (st.userId !== rec.userId) this.commit({ ...st, userId: rec.userId });
    return { userId: rec.userId, username };
  }
  async signInWithUsername(rawUsername: string, password: string) {
    const username = normalizeUsername(rawUsername);
    const rec = this.accounts()[username];
    if (!rec || (await hashPassword(password, rec.salt)) !== rec.hash) throw new RepoError("wrong_credentials", "ID or password is incorrect.");
    this.switchTo(username);
    return { userId: rec.userId, username };
  }
  async account(): Promise<AccountInfo> {
    const u = this.currentUsername();
    return { userId: this.load().userId, isAnonymous: !u, email: null, canLink: false, username: u };
  }
  async linkEmail() {
    throw new RepoError("demo_mode", "Account linking needs the live configuration. Demo data stays in this browser.");
  }
  async signInWithEmail() {
    throw new RepoError("demo_mode", "Signing in needs the live configuration.");
  }
  async signOut() {
    this.switchTo(null);
  }
  async getAccessToken() {
    return null;
  }

  /* ---------- memories ---------- */

  /** Legacy research path only (Settings → research tools). Never called on first use. */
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
    if (m.collection === "personal") this.claimDemoInvites();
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
    // the pickup fact stays (history); only the link to the removed memory is cleared — like ON DELETE SET NULL
    const facts = Object.fromEntries(Object.entries(s.pickupFacts).map(([k, f]) => [k, f.soundmarkId === id ? { ...f, soundmarkId: null } : f]));
    this.commit({ ...s, soundmarks: s.soundmarks.filter((x) => x.id !== id), pickupFacts: facts });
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

  /* ---------- shared field ---------- */

  private toPublic(d: StoredDrop): PublicDrop {
    const { requestId: _r, sourceSoundmarkId: _s, reports: _n, ownerId, ...pub } = d;
    const place = presentPlace(pub.place);
    const fk = place.fieldKey ?? null;
    return {
      ...pub, place, isOwn: (ownerId ?? this.load().userId) === this.load().userId, origin: "community", contentSource: "community",
      seedKey: null, editorialOrder: null, tags: [], contributorId: "c-this-browser", fieldKey: fk, inField: !!fieldByKey(fk),
    };
  }

  private visible(d: StoredDrop): boolean {
    const p = presentPlace(d.place);
    return d.status === "published" && d.reports < 3 && !!fieldByKey(p.fieldKey);
  }

  /** Every publicly visible Drop in the field: curated + this browser's, all time. */
  private allVisible(fieldKey: string): PublicDrop[] {
    const local = this.load().drops.filter((d) => this.visible(d)).map((d) => this.toPublic(d));
    return [...this.seeds(), ...local].filter((d) => d.fieldKey === fieldKey);
  }

  async fieldDrops(q: FieldQuery) {
    if (!fieldByKey(q.fieldKey)) throw new RepoError("unknown_field", "This shared field isn't available.");
    return this.allVisible(q.fieldKey)
      .filter((d) => !q.emotion || d.emotion === q.emotion)
      .filter((d) => !q.kind || d.kind === q.kind)
      .sort((a, b) =>
        a.place.id.localeCompare(b.place.id) ||
        (a.contentSource === "curated" ? 0 : 1) - (b.contentSource === "curated" ? 0 : 1) ||
        (a.editorialOrder ?? 99) - (b.editorialOrder ?? 99) ||
        b.createdAt.localeCompare(a.createdAt) ||
        a.id.localeCompare(b.id));
  }

  async nearbyDrops(q: NearbyQuery) {
    if (q.origin === "sample") return sampleNearby(q, this.now());
    return this.allVisible(KAIST_FIELD.key)
      .map((d) => ({ ...d, distanceM: Math.round(distanceMeters(q, d.place)) }))
      .filter((d) => d.distanceM <= q.radiusM)
      .filter((d) => !q.since || d.createdAt >= q.since)
      .filter((d) => !q.emotion || d.emotion === q.emotion)
      .filter((d) => !q.kind || d.kind === q.kind)
      .sort((a, b) => a.distanceM - b.distanceM || b.createdAt.localeCompare(a.createdAt));
  }

  async getDrop(id: string) {
    const seed = this.seeds().find((d) => d.id === id);
    if (seed) return seed;
    // Owner branch (like get_drop): this browser's own Drops, including withdrawn / outside-field legacy ones.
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

    let place: PublicPlace;
    if (req.place.catalogKey) {
      // server-owned coordinates for catalog venues
      const hub = hubPlace(req.place.catalogKey);
      const legacy = PLACE_CATALOG.find((p) => p.key === req.place.catalogKey);
      if (!hub && !legacy) throw new RepoError("unknown_catalog_place", "Choose a public place for this Drop.");
      place = hub ?? { id: catalogPlaceId(legacy!.key), catalogKey: legacy!.key, name: legacy!.name, lat: legacy!.lat, lng: legacy!.lng, kind: "catalog", approximate: true };
      if (!fieldKeyFor(place.lat, place.lng)) throw outsideField();
    } else {
      const fk = fieldKeyFor(req.place.lat, req.place.lng);
      if (!fk) throw outsideField();
      const pt = publicPointFor(req.place.lat, req.place.lng, fieldByKey(fk)!.boundary);
      if (!pt.ok) throw pt.reason === "outside_field" ? outsideField() : tooCloseToEdge();
      const name = req.place.name.trim();
      place = { id: `user-${name.toLowerCase()}-${pt.lat.toFixed(3)}-${pt.lng.toFixed(3)}`, catalogKey: null, name, lat: pt.lat, lng: pt.lng, kind: "user", approximate: true };
    }

    const id = uuid();
    let photoPath: string | null = null;
    if (req.photo) {
      photoPath = `${s.userId}/drop-${id}.jpg`;
      await this.photos.put(photoPath, req.photo).catch(() => {
        throw new RepoError("photo_failed", "The public photo couldn't be stored. Publish without it or try again.");
      });
    }
    const identity = this.identity();
    const drop: StoredDrop = {
      id, requestId: req.requestId, kind: req.kind, title: req.title.trim().slice(0, 80), context: req.context,
      message: req.message?.trim() || null, emotion: req.emotion, alias: req.alias?.trim() || null, photoPath,
      status: "published", createdAt: this.now().toISOString(), withdrawnAt: null, place,
      items: req.items.map((t, position) => ({ ...itemToTrack(t), position, trackKey: identity.resolve(t) })),
      sourceSoundmarkId: req.sourceSoundmarkId, reports: 0, ownerId: s.userId,
    };
    const cur = this.load();
    this.commit({ ...cur, drops: [drop, ...cur.drops], trackAliases: identity.aliases });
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
    if (prior) {
      const existing = Object.entries(s.pickupFacts).filter(([, f]) => f.soundmarkId && prior.includes(f.soundmarkId)).map(([k]) => Number(k.split(":")[1]));
      return { status: "existing", soundmarkIds: prior, collection: "personal", created: [], existing, restored: [] };
    }
    const drop = await this.getDrop(req.drop.id);
    const stored = s.drops.find((d) => d.id === req.drop.id);
    if (!drop || drop.status !== "published" || !drop.inField || (stored && !this.visible(stored))) {
      throw new RepoError("drop_unavailable", "This Drop is no longer available.");
    }
    const positions = [...new Set(req.positions)].sort((a, b) => a - b);
    if (drop.items.length === 0 && positions.length > 0) throw new RepoError("invalid_positions", "This moment has no songs to choose.");
    if (drop.items.length > 0 && positions.length === 0) throw new RepoError("choose_song", "Choose at least one song.");
    if (!positions.every((p) => drop.items.some((i) => i.position === p))) throw new RepoError("invalid_positions", "Some songs are not part of this Drop.");
    const wanted = drop.items.length === 0 ? [-1] : positions;

    const live = new Set(s.soundmarks.map((m) => m.id));
    const existing: number[] = [];
    const toCreate: number[] = [];
    for (const p of wanted) {
      const f = s.pickupFacts[`${drop.id}:${p}`];
      if (f?.soundmarkId && live.has(f.soundmarkId)) existing.push(p);
      else toCreate.push(p);
    }

    const created: number[] = [];
    const restored: number[] = [];
    const facts = { ...s.pickupFacts };
    const newMemories: Soundmark[] = [];
    if (toCreate.length) {
      const pickupId = uuid();
      const ts = this.now().toISOString();
      const ownerId = drop.contentSource === "curated" ? null : stored?.ownerId ?? s.userId;
      for (const p of toCreate) {
        const item = p >= 0 ? drop.items.find((i) => i.position === p)! : null;
        const m: Soundmark = {
          id: uuid(), collection: "personal", captureSource: "pickup", correctedFromRecognition: false,
          track: item ? itemToTrack(item) : null, memoryTitle: item ? null : drop.title, capturedAt: ts, timezone: "Asia/Seoul",
          location: null, placeLabel: null, emotion: req.emotion, note: req.reflection?.trim() || null, photoPath: null,
          pickup: {
            pickupId, dropId: drop.id, sampleRef: null, dropTitle: drop.title, placeName: drop.place.name, placeLat: drop.place.lat,
            placeLng: drop.place.lng, alias: drop.alias, context: drop.context, droppedAt: drop.createdAt, position: p,
            contentSource: drop.contentSource, fieldKey: drop.fieldKey,
          },
          identifiedAt: null, createdAt: ts, updatedAt: ts,
        };
        newMemories.push(m);
        const k = `${drop.id}:${p}`;
        if (facts[k]) {
          facts[k] = { ...facts[k], soundmarkId: m.id };
          restored.push(p);
        } else {
          facts[k] = {
            soundmarkId: m.id, firstAt: ts, trackKey: item?.trackKey ?? null, placeId: drop.place.id, fieldKey: drop.fieldKey,
            dropOwner: ownerId, contentSource: drop.contentSource,
          };
          created.push(p);
        }
      }
    }
    const ids = wanted.map((p) => facts[`${drop.id}:${p}`]!.soundmarkId!);
    const cur = this.load();
    this.commit({
      ...cur,
      soundmarks: [...newMemories, ...cur.soundmarks],
      pickupFacts: facts,
      pickups: toCreate.length ? { ...cur.pickups, [req.requestId]: newMemories.map((m) => m.id) } : cur.pickups,
    });
    return { status: toCreate.length ? "created" : "existing", soundmarkIds: ids, collection: "personal", created, existing, restored };
  }

  /* ---------- charts & activity (this browser only) ---------- */

  private rankDrops(): RankDrop[] {
    const s = this.load();
    const mk = (d: PublicDrop, ownerId: string | null, visible: boolean): RankDrop => ({
      id: d.id, ownerId, contentSource: d.contentSource, status: d.status, visible, placeId: d.place.id, placeKey: d.place.catalogKey,
      placeName: d.place.name, fieldKey: d.fieldKey, createdAt: d.createdAt, emotion: d.emotion, alias: d.alias, editorialOrder: d.editorialOrder,
      items: d.items.map((i) => ({ position: i.position, title: i.title, artist: i.artist, artworkUrl: i.artworkUrl, spotifyId: i.spotifyId, spotifyUrl: i.spotifyUrl, trackKey: i.trackKey ?? null })),
    });
    return [
      ...this.seeds().map((d) => mk(d, null, true)),
      ...s.drops.map((d) => mk(this.toPublic(d), d.ownerId ?? s.userId, this.visible(d))),
    ];
  }

  /* contributor ranking: the Preview's preset board (fictional contributors, labelled in the UI) plus simulated
     sample listeners who pick up the listener's own Drops, so the Drop → points → rank → credits loop can be tried */
  private walletKey(user = this.currentUsername()) {
    return `soundscape.demo.credits:${user ?? "guest"}`;
  }
  private wallet(user = this.currentUsername()): CreditWallet {
    try {
      const raw = this.storage.getItem(this.walletKey(user));
      if (raw) {
        const w = JSON.parse(raw) as CreditWallet;
        return { ...w, settlement: "preview", bonusRemaining: w.bonusRemaining ?? 0, pending: 0 };
      }
    } catch {
      /* unreadable: start again */
    }
    return previewWalletStart(this.now());
  }
  private saveWallet(w: CreditWallet, user = this.currentUsername()) {
    this.storage.setItem(this.walletKey(user), JSON.stringify(w));
  }

  /** When each simulated sample listener picks up one of my published Drops (2–5 listeners per Drop). */
  private simulatedPickupTimes(d: StoredDrop): number[] {
    if (d.status !== "published" || !this.visible(d) || !fieldKeyFor(d.place.lat, d.place.lng)) return [];
    let h = 0;
    for (const ch of d.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const listeners = 2 + (h % 4);
    const t0 = Date.parse(d.createdAt);
    return [0.5, 2, 5, 12, 30].slice(0, listeners).map((m) => t0 + m * 60_000).filter((t) => t <= this.now().getTime());
  }
  private boost(period: BoardPeriod) {
    const { start, end } = periodBounds(period, this.now());
    const [a, b] = [Date.parse(start), Date.parse(end)];
    // same points as live (0009): Drop +2 · song picked up +1 · each listener who picks up your Drop +3
    let received = 0;
    let drops = 0;
    for (const d of this.load().drops) {
      const created = Date.parse(d.createdAt);
      if (created >= a && created < b && d.status === "published") drops++;
      received += this.simulatedPickupTimes(d).filter((t) => t >= a && t < b).length;
    }
    const picked = this.load().soundmarks.filter((m) => m.pickup && Date.parse(m.createdAt) >= a && Date.parse(m.createdAt) < b).length;
    return { points: drops * 2 + picked + received * 3, drops, pickupsReceived: received, collectors: received, picked };
  }

  async contributorBoard(_fieldKey: string, period: BoardPeriod): Promise<ContributorBoard> {
    this.claimDemoInvites();
    const boost = this.boost(period);
    const board = previewBoard(period, this.boardName(), this.wallet(), this.now(), boost);
    const week = period === "week" ? board.me?.points ?? 0 : previewBoard("week", "you", this.wallet(), this.now(), this.boost("week")).me?.points ?? 0;
    return { ...board, simulated: boost.points > 0, wallet: { ...board.wallet, pending: milestoneProgress(week).earned } };
  }

  private boardNameKey(user = this.currentUsername()) {
    return `soundscape.demo.boardName:${user ?? "guest"}`;
  }
  private boardName(): string {
    try {
      return this.storage.getItem(this.boardNameKey()) || this.currentUsername() || "you";
    } catch {
      return this.currentUsername() || "you";
    }
  }
  async setContributorName(name: string | null): Promise<string | null> {
    if (!this.currentUsername()) throw new RepoError("account_required", "Sign in to your study account to choose a board name.");
    const clean = (name ?? "").trim().replace(/\s+/g, " ");
    const problem = boardNameProblem(clean);
    if (problem) throw new RepoError(problem.startsWith("Up to") ? "name_too_long" : "name_taken", problem);
    this.storage.setItem(this.boardNameKey(), clean); // empty → back to the account name
    return clean || null;
  }

  /** Simulated: credits become bonus recognitions in this browser's preview wallet — no real limit changes. */
  async redeemCredits(credits: number, label: string): Promise<CreditWallet> {
    const w = this.wallet();
    if (!Number.isInteger(credits) || credits <= 0) throw new RepoError("invalid_amount", "Choose a reward first.");
    if (credits > w.balance) throw new RepoError("insufficient_credits", "Not enough credits for this reward.");
    const next: CreditWallet = {
      ...w,
      balance: w.balance - credits,
      bonusRemaining: w.bonusRemaining + credits,
      history: [{ id: uuid(), at: this.now().toISOString(), kind: "redeemed", source: "redeem", credits: -credits, label: `${label} · preview, not applied` }, ...w.history],
    };
    this.saveWallet(next);
    return next;
  }

  async myContributorDrops(_fieldKey: string, period: BoardPeriod): Promise<DropPerformance[]> {
    const { start, end } = periodBounds(period, this.now());
    const [a, b] = [Date.parse(start), Date.parse(end)];
    return this.load().drops
      .filter((d) => fieldKeyFor(d.place.lat, d.place.lng))
      .map((d) => {
        const times = this.simulatedPickupTimes(d);
        return {
          dropId: d.id, title: d.title, placeName: d.place.name, emotion: d.emotion, createdAt: d.createdAt, status: d.status,
          periodPoints: times.filter((t) => t >= a && t < b).length, totalPoints: times.length, simulated: true,
        };
      })
      .sort((x, y) => y.periodPoints - x.periodPoints || y.totalPoints - x.totalPoints || y.createdAt.localeCompare(x.createdAt));
  }

  /* invites between the study accounts of this browser (Preview) */
  private invites(): { codes: Record<string, string>; referrals: Record<string, { inviter: string; rewarded: boolean }> } {
    try {
      return { codes: {}, referrals: {}, ...JSON.parse(this.storage.getItem(DEMO_INVITES_KEY) ?? "{}") };
    } catch {
      return { codes: {}, referrals: {} };
    }
  }
  async inviteInfo(): Promise<InviteInfo | null> {
    const me = this.currentUsername();
    if (!me) return null;
    const inv = this.invites();
    if (!inv.codes[me]) {
      inv.codes[me] = uuid().replace(/-/g, "").slice(0, 8);
      this.storage.setItem(DEMO_INVITES_KEY, JSON.stringify(inv));
    }
    const mine = Object.values(inv.referrals).filter((r) => r.inviter === me);
    return { code: inv.codes[me], joined: mine.length, rewarded: mine.filter((r) => r.rewarded).length, rewardCredits: INVITE_REWARD, maxRewarded: 10, source: "preview" };
  }
  async acceptInvite(code: string): Promise<InviteAcceptStatus> {
    const me = this.currentUsername();
    if (!me) throw new RepoError("not_registered", "Create a Soundscape ID (sign up) to earn and use credits.");
    const inv = this.invites();
    const inviter = Object.entries(inv.codes).find(([, c]) => c === code.trim().toLowerCase())?.[0];
    if (!inviter) return "unknown_code";
    if (inviter === me) return "own_code";
    if (inv.referrals[me]) return "already_invited";
    inv.referrals[me] = { inviter, rewarded: false };
    this.storage.setItem(DEMO_INVITES_KEY, JSON.stringify(inv));
    this.claimDemoInvites();
    return "accepted";
  }
  /** The invitee's first personal memory rewards both wallets once. */
  private claimDemoInvites() {
    const me = this.currentUsername();
    if (!me) return;
    const inv = this.invites();
    const r = inv.referrals[me];
    if (!r || r.rewarded || !this.load().soundmarks.some((m) => m.collection === "personal")) return;
    const at = this.now().toISOString();
    const add = (user: string, label: string) => {
      const w = this.wallet(user);
      this.saveWallet({ ...w, balance: w.balance + INVITE_REWARD, history: [{ id: uuid(), at, kind: "earned", source: "invite", credits: INVITE_REWARD, label: `${label} · preview` }, ...w.history] }, user);
    };
    add(me, "Welcome bonus · joined with a friend's invite");
    add(r.inviter, "Invite · a friend saved their first memory");
    inv.referrals[me] = { ...r, rewarded: true };
    this.storage.setItem(DEMO_INVITES_KEY, JSON.stringify(inv));
  }

  /* keepsake / partner waitlist — this browser only in the Preview */
  private waitlistStore(): Record<string, Partial<Record<WaitlistProduct, { since: string; note: string | null }>>> {
    try {
      return JSON.parse(this.storage.getItem(DEMO_WAITLIST_KEY) ?? "{}");
    } catch {
      return {};
    }
  }
  async waitlist(): Promise<WaitlistState> {
    const all = this.waitlistStore();
    const counts: WaitlistState["counts"] = {};
    const order: Partial<Record<WaitlistProduct, [string, string][]>> = {};
    for (const [user, entries] of Object.entries(all)) {
      for (const [prod, e] of Object.entries(entries) as [WaitlistProduct, { since: string }][]) {
        counts[prod] = (counts[prod] ?? 0) + 1;
        (order[prod] ??= []).push([e.since, user]);
      }
    }
    const me = this.currentUsername() ?? "guest";
    const mine: WaitlistState["mine"] = {};
    for (const [prod, list] of Object.entries(order) as [WaitlistProduct, [string, string][]][]) {
      list.sort();
      const k = list.findIndex(([, u]) => u === me);
      if (k >= 0) mine[prod] = { position: k + 1, since: list[k][0] };
    }
    return withOffline({ counts, mine, source: "preview" });
  }
  async joinWaitlist(product: WaitlistProduct, note: string | null = null): Promise<WaitlistState> {
    const me = this.currentUsername();
    if (!me) throw new RepoError("not_registered", "Sign up with a Soundscape ID to join the waitlist.");
    const all = this.waitlistStore();
    all[me] = { ...all[me], [product]: { since: all[me]?.[product]?.since ?? this.now().toISOString(), note: note?.trim().slice(0, 200) || null } };
    this.storage.setItem(DEMO_WAITLIST_KEY, JSON.stringify(all));
    return this.waitlist();
  }
  async leaveWaitlist(product: WaitlistProduct): Promise<WaitlistState> {
    const me = this.currentUsername();
    const all = this.waitlistStore();
    if (me && all[me]) {
      delete all[me][product];
      this.storage.setItem(DEMO_WAITLIST_KEY, JSON.stringify(all));
    }
    return this.waitlist();
  }

  async fieldCharts(q: ChartsQuery): Promise<FieldCharts> {
    if (!fieldByKey(q.fieldKey)) throw new RepoError("unknown_field", "This shared field isn't available.");
    const s = this.load();
    const drops = this.rankDrops();
    let placeId: string | null = null;
    if (q.place) {
      const hit = drops.find((d) => d.fieldKey === q.fieldKey && (d.placeKey === q.place || d.placeId === q.place));
      placeId = hit?.placeId ?? (KAIST_HUBS.some((h) => h.key === q.place) ? catalogPlaceId(q.place) : null);
      if (!placeId) throw new RepoError("unknown_place", "This place isn't part of the field.");
    }
    return computeCharts(
      {
        drops,
        facts: Object.entries(s.pickupFacts).map(([k, f]) => {
          const [dropId, pos] = [k.slice(0, k.lastIndexOf(":")), Number(k.slice(k.lastIndexOf(":") + 1))];
          return { userId: s.userId, dropId, position: pos, trackKey: f.trackKey, placeId: f.placeId, fieldKey: f.fieldKey, dropOwner: f.dropOwner, firstAt: f.firstAt };
        }),
        events: s.activity.map((a) => ({ actor: s.visitorId, kind: a.kind, trackKey: a.trackKey, placeId: a.placeId, fieldKey: a.fieldKey, day: a.day, at: a.at })),
        contributorIdOf: () => "c-this-browser",
      },
      { fieldKey: q.fieldKey, placeId, place: q.place, window: q.window, now: this.now() },
    );
  }

  async recordActivity(e: { kind: "play_start" | "external_open"; dropId: string; position: number }) {
    const s = this.load();
    const drop = await this.getDrop(e.dropId);
    const stored = s.drops.find((d) => d.id === e.dropId);
    if (!drop || drop.status !== "published" || !drop.inField || (stored && !this.visible(stored))) return { recorded: false, reason: "drop_unavailable" };
    const item = drop.items.find((i) => i.position === e.position);
    if (!item?.trackKey) return { recorded: false, reason: "invalid_positions" };
    const at = this.now();
    const day = seoulDay(at);
    if (s.activity.filter((a) => a.day === day).length >= ACTOR_DAILY_CAP) return { recorded: false, reason: "daily_cap" };
    const dup = s.activity.some((a) => a.kind === e.kind && a.trackKey === item.trackKey && a.placeId === drop.place.id && a.day === day);
    if (dup) return { recorded: false, reason: "duplicate" };
    const ev: DemoActivity = { kind: e.kind, dropId: drop.id, position: e.position, trackKey: item.trackKey, placeId: drop.place.id, fieldKey: drop.fieldKey!, day, at: at.toISOString() };
    this.commit({ ...s, activity: [...s.activity, ev].slice(-MAX_ACTIVITY) });
    return { recorded: true, reason: null };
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

function outsideField() {
  return new RepoError("outside_shared_field", "Public sharing is currently available inside the KAIST Shared Field. Your memory stays saved privately.");
}
function tooCloseToEdge() {
  return new RepoError("too_close_to_field_edge", "This point is right at the edge of the KAIST Shared Field. Move the public pin slightly inside to share it.");
}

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
