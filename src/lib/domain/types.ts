/** Selectable feelings. "calm" is app-added (dev-derived colours, pending designer review) — see src/lib/mood/palette.calm.json. */
export const EMOTIONS = ["sad", "anger", "romantic", "happy", "nostalgic", "excited", "calm"] as const;
export type Emotion = (typeof EMOTIONS)[number];

export type Collection = "personal" | "sample";
/**
 * How the memory's song identity was obtained.
 *  recognized — AudD match · manual — typed by the person · sample — fictional sample collection
 *  pickup — collected from another person's public Drop · later — saved without a song (identify later)
 */
export type CaptureSource = "recognized" | "manual" | "sample" | "pickup" | "later";
export type AppMode = "demo" | "live";

export interface TrackInfo {
  title: string;
  artist: string;
  album: string | null;
  releaseDate: string | null;
  /** Only URLs returned by the recognition provider for this exact track. Never constructed. */
  artworkUrl: string | null;
  songLink: string | null;
  spotifyUrl: string | null;
  appleMusicUrl: string | null;
  spotifyId: string | null;
  appleMusicId: string | null;
  isrc: string | null;
}

export type LocationSource = "device" | "manual_pin";

export interface GeoPoint {
  lat: number;
  lng: number;
  /** metres, device-reported; null for manual pins */
  accuracy: number | null;
  source: LocationSource;
}

export type DropKind = "moment" | "playlist";
export type DropContext = "heard_here" | "for_this_spot" | "remember_this_moment";

/** Where a picked-up memory came from. Copied public attribution only — never the creator's private data. */
export interface PickupSource {
  pickupId: string | null;
  /** real public Drop id (live / this-browser demo) */
  dropId: string | null;
  /** fictional sample Drop id (legacy sample collection only) */
  sampleRef: string | null;
  /** item position in the source Drop (-1 = song-less moment); null for legacy pickups saved before per-item identity */
  position?: number | null;
  /** provenance of the source Drop */
  contentSource?: ContentSource | null;
  fieldKey?: string | null;
  dropTitle: string | null;
  placeName: string | null;
  /** public coordinates of the original Drop's place (catalog venue or rounded ~100 m) */
  placeLat: number | null;
  placeLng: number | null;
  alias: string | null;
  context: DropContext | null;
  droppedAt: string | null;
}

export interface Soundmark {
  id: string;
  collection: Collection;
  captureSource: CaptureSource;
  /** true when a recognized match was replaced by a manual correction */
  correctedFromRecognition: boolean;
  /** null = unidentified moment ("identify later") */
  track: TrackInfo | null;
  memoryTitle: string | null;
  /** ISO-8601 UTC. For pickups this is when it entered the archive (not a visit). */
  capturedAt: string;
  /** IANA zone used for display/time-of-day logic when captured */
  timezone: string;
  /** The person's own location. Always null for pickups. */
  location: GeoPoint | null;
  placeLabel: string | null;
  emotion: Emotion | null;
  note: string | null;
  /** private storage key; resolve with repo.resolvePhoto */
  photoPath: string | null;
  pickup: PickupSource | null;
  identifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NewSoundmarkInput {
  clientRequestId: string;
  collection: Collection;
  captureSource: CaptureSource;
  correctedFromRecognition: boolean;
  track: TrackInfo | null;
  memoryTitle: string | null;
  capturedAt: string;
  timezone: string;
  location: GeoPoint | null;
  placeLabel: string | null;
  emotion: Emotion | null;
  note: string | null;
  /** sample-collection pickups of fictional sample Drops only */
  pickup?: PickupSource | null;
}

export type SoundmarkPatch = Partial<Pick<Soundmark, "emotion" | "note" | "placeLabel" | "location" | "memoryTitle" | "photoPath">>;

export type Daypart = "morning" | "afternoon" | "evening" | "night";

export type PlaceCriterion =
  | { kind: "label"; label: string }
  | { kind: "radius"; lat: number; lng: number; radiusM: number; anchorLabel: string | null };

export type TimeCriterion =
  | { kind: "month"; month: string } // YYYY-MM in study timezone
  | { kind: "range"; from: string; to: string }; // YYYY-MM-DD inclusive, study timezone

export interface PlaylistCriteria {
  /** empty = any feeling, including untagged memories */
  emotions: Emotion[];
  place: PlaceCriterion | null;
  time: TimeCriterion | null;
  daypart: Daypart | null;
  /** literal, case-insensitive substring of the memory note */
  keyword: string | null;
}

export type PresetId = "feeling_place" | "feeling_time" | "month_place" | "custom" | "auto" | "manual";

export interface MemoryPlaylist {
  id: string;
  collection: Collection;
  title: string;
  preset: PresetId;
  criteria: PlaylistCriteria;
  /** ordered references to source Soundmarks (no copied notes) */
  soundmarkIds: string[];
  requestId: string;
  /** "premium_demo" only on playlists made under the retired Premium simulation */
  tier: "free" | "premium_demo";
  createdAt: string;
}

/** Research counter only — there is no playlist limit any more. */
export interface UsageState {
  collection: Collection;
  monthKey: string;
  count: number;
}

export interface CreatePlaylistRequest {
  requestId: string;
  collection: Collection;
  title: string;
  preset: PresetId;
  criteria: PlaylistCriteria;
  soundmarkIds: string[];
}

export type CreatePlaylistResult =
  | { status: "created"; playlist: MemoryPlaylist; usage: UsageState }
  | { status: "existing"; playlist: MemoryPlaylist; usage: UsageState }
  | { status: "empty" };

/* ---------------- Shared Sound Field ---------------- */

export interface PublicPlace {
  id: string;
  catalogKey: string | null;
  name: string;
  lat: number;
  lng: number;
  kind: "catalog" | "user" | "sample";
  approximate: boolean;
  /** shared field this public place belongs to (null = outside every active field / legacy) */
  fieldKey?: string | null;
}

export interface DropItem extends TrackInfo {
  position: number;
  /** canonical recording identity (verified provider IDs merged; title/artist only as a fallback) */
  trackKey?: string | null;
}

/** community = published by a person · curated = Soundscape Picks starter content (no owner, seed key) */
export type ContentSource = "community" | "curated";

export interface PublicDrop {
  id: string;
  kind: DropKind;
  title: string;
  context: DropContext;
  message: string | null;
  emotion: Emotion | null;
  alias: string | null;
  photoPath: string | null;
  status: "published" | "withdrawn";
  createdAt: string;
  withdrawnAt: string | null;
  isOwn: boolean;
  place: PublicPlace;
  items: DropItem[];
  distanceM?: number;
  /** legacy: community = real shared data (curated or community) · sample = fictional fixtures (legacy only) */
  origin: "community" | "sample";
  contentSource: ContentSource;
  seedKey: string | null;
  /** editorial order within the hub for curated picks */
  editorialOrder: number | null;
  /** curated public search tags */
  tags: string[];
  /** opaque public contributor id (community only) — never an auth id or alias */
  contributorId: string | null;
  fieldKey: string | null;
  /** visible on an active shared field (owners may still see their own legacy outside-field Drops) */
  inField: boolean;
}

/** The whole shared field — the main inventory query (curated + community, all time). */
export interface FieldQuery {
  fieldKey: string;
  emotion: Emotion | null;
  kind: DropKind | null;
}

export interface NearbyQuery {
  /** community = real shared Drops (live) / Drops published in this browser (demo); sample = fictional fixtures */
  origin: "community" | "sample";
  lat: number;
  lng: number;
  radiusM: number;
  since: string | null;
  emotion: Emotion | null;
  kind: DropKind | null;
}

export interface PublishPlace {
  catalogKey: string | null;
  name: string;
  lat: number;
  lng: number;
}

export interface PublishDropRequest {
  requestId: string;
  kind: DropKind;
  title: string;
  context: DropContext;
  message: string | null;
  emotion: Emotion | null;
  alias: string | null;
  place: PublishPlace;
  items: TrackInfo[];
  sourceSoundmarkId: string | null;
  /** compressed, metadata-free JPEG; only when the person explicitly opted in */
  photo: Blob | null;
}

export interface PickupRequest {
  requestId: string;
  drop: PublicDrop;
  positions: number[];
  emotion: Emotion | null;
  reflection: string | null;
}

export interface PickupResult {
  /** created = at least one item newly saved · existing = everything requested was already in the Archive */
  status: "created" | "existing";
  /** saved memory ids for every requested item, in position order */
  soundmarkIds: string[];
  collection: Collection;
  /** positions newly saved (a popularity fact was recorded) */
  created: number[];
  /** positions already in the Archive (nothing new saved) */
  existing: number[];
  /** positions saved again after removal (no new popularity fact) */
  restored: number[];
}

export type ReportReason = "spam" | "offensive" | "personal_info" | "copyright" | "other";

export interface RecognitionStatus {
  monthlyUsed: number;
  monthlyCap: number;
  dailyUsed: number;
  dailyCap: number;
  globalAvailable: boolean;
  /** bonus recognitions redeemed from credits and not used yet (0008) */
  bonusRemaining?: number;
}

export const NOTE_MAX = 200;
export const PLACE_LABEL_MAX = 60;
export const MEMORY_TITLE_MAX = 80;
export const DROP_MESSAGE_MAX = 200;
export const ALIAS_MAX = 32;
