import type {
  AppMode, Collection, CreatePlaylistRequest, CreatePlaylistResult, FieldQuery, MemoryPlaylist, NearbyQuery, NewSoundmarkInput,
  PickupRequest, PickupResult, PublicDrop, PublishDropRequest, RecognitionStatus, ReportReason, Soundmark, SoundmarkPatch,
  UsageState,
} from "@/lib/domain/types";
import type { ChartsQuery, FieldCharts } from "@/lib/discovery/rankings";

export const EVENT_NAMES = [
  // capture
  "detection_started",
  "recognition_matched",
  "recognition_no_match",
  "recognition_failed",
  "soundmark_saved",
  // explore / shared
  "explore_opened",
  "location_changed",
  "distance_filter_changed",
  "drop_opened",
  "drop_published",
  "drop_withdrawn",
  "drop_reported",
  "pickup_completed",
  "share_link_copied",
  "share_link_opened",
  // archive
  "memory_opened",
  "archive_revisited",
  "collection_generated",
  "playlist_created",
  "album_previewed",
  "album_exported",
  "listening_link_opened",
  // business validation
  "premium_interest",
  "edition_previewed",
  "account_link_started",
  // shared field
  "place_opened",
  "field_search",
  "chart_viewed",
  "player_opened",
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

/** Events a signed-out visitor may record (live mode). */
export const PUBLIC_EVENTS: EventName[] = [
  "explore_opened", "location_changed", "distance_filter_changed", "drop_opened", "share_link_opened",
  "place_opened", "field_search", "chart_viewed", "player_opened",
];

/** Observed listening activity. play_start = the official embed reported playback_started for the loaded track. */
export interface ActivityEvent {
  kind: "play_start" | "external_open";
  dropId: string;
  position: number;
}

/** Minimal, non-identifying properties only: no audio, precise coordinates, photos or full notes. */
export type EventProps = Record<string, string | number | boolean | null>;

export interface ResearchEvent {
  id: string;
  sessionId: string;
  collection: Collection;
  appMode: AppMode;
  name: EventName;
  at: string;
  props: EventProps;
}

export class RepoError extends Error {
  constructor(public code: string, message: string) {
    super(message);
  }
}

export interface AccountInfo {
  userId: string | null;
  isAnonymous: boolean;
  email: string | null;
  /** live: email linking available (Supabase); demo: never */
  canLink: boolean;
}

export interface Repository {
  readonly mode: AppMode;

  /* identity — guest-first: browsing needs no session; persistence creates one on demand */
  hasSession(): Promise<boolean>;
  ensureSession(): Promise<{ userId: string }>;
  account(): Promise<AccountInfo>;
  /** Start converting the guest into a permanent account (sends a verification email). */
  linkEmail(email: string, redirectTo: string): Promise<void>;
  /** Sign in to an existing permanent account on this device (magic link). */
  signInWithEmail(email: string, redirectTo: string): Promise<void>;
  signOut(): Promise<void>;
  getAccessToken(): Promise<string | null>;

  /* personal memories */
  ensureSampleSeeded(): Promise<void>;
  listSoundmarks(c: Collection): Promise<Soundmark[]>;
  createSoundmark(input: NewSoundmarkInput, appMode: AppMode): Promise<Soundmark>;
  updateSoundmark(id: string, patch: SoundmarkPatch): Promise<Soundmark>;
  /** Narrow, ownership-checked identity change (identify later / correct). Clears provider links. */
  setSoundmarkTrack(id: string, title: string, artist: string): Promise<Soundmark>;
  deleteSoundmark(id: string): Promise<void>;

  /* photos */
  uploadMemoryPhoto(soundmarkId: string, photo: Blob): Promise<string>;
  deleteMemoryPhoto(path: string): Promise<void>;
  /** private memory photo → temporary display URL */
  resolvePhoto(path: string): Promise<string | null>;
  /** public drop photo → URL */
  resolveDropPhoto(path: string): Promise<string | null>;

  /* shared field */
  /** Main inventory: every visible Drop in the field (curated + community, all time). */
  fieldDrops(q: FieldQuery): Promise<PublicDrop[]>;
  /** Activity-based lists (see src/lib/discovery/rankings.ts for the definitions). */
  fieldCharts(q: ChartsQuery): Promise<FieldCharts>;
  /** Report an observed play start / external open. Never blocks listening; returns whether it counted. */
  recordActivity(e: ActivityEvent): Promise<{ recorded: boolean; reason: string | null }>;
  /** Legacy radius query (field-visible Drops only). */
  nearbyDrops(q: NearbyQuery): Promise<PublicDrop[]>;
  getDrop(id: string): Promise<PublicDrop | null>;
  myDrops(): Promise<PublicDrop[]>;
  publishDrop(req: PublishDropRequest): Promise<{ status: "created" | "existing"; drop: PublicDrop }>;
  withdrawDrop(id: string): Promise<void>;
  reportDrop(id: string, reason: ReportReason, details: string | null): Promise<void>;
  pickUpDrop(req: PickupRequest): Promise<PickupResult>;

  /* playlists (no limit) */
  listPlaylists(c: Collection): Promise<MemoryPlaylist[]>;
  createPlaylist(req: CreatePlaylistRequest): Promise<CreatePlaylistResult>;
  updatePlaylist(id: string, title: string, soundmarkIds: string[]): Promise<MemoryPlaylist>;
  deletePlaylist(id: string): Promise<void>;
  getUsage(c: Collection): Promise<UsageState>;

  /* recognition budget (live only; demo returns null) */
  recognitionStatus(): Promise<RecognitionStatus | null>;

  /* research utilities */
  resetSampleCollection(): Promise<void>;
  logEvent(e: Omit<ResearchEvent, "id" | "at">): Promise<void>;
  listEvents(sessionId: string): Promise<ResearchEvent[]>;
}
