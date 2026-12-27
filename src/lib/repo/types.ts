import type {
  AppMode, Collection, CreatePlaylistRequest, CreatePlaylistResult, FieldQuery, MemoryPlaylist, NearbyQuery, NewSoundmarkInput,
  PickupRequest, PickupResult, PublicDrop, PublishDropRequest, RecognitionStatus, ReportReason, Soundmark, SoundmarkPatch,
  UsageState,
} from "@/lib/domain/types";
import type { ChartsQuery, FieldCharts } from "@/lib/discovery/rankings";
import type { BoardPeriod, ContributorBoard, CreditWallet, DropPerformance, InviteAcceptStatus, InviteInfo } from "@/lib/discovery/contributors";
import type { WaitlistProduct, WaitlistState } from "@/lib/business/catalog";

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
  /** the study account's ID (username) when signed in with one */
  username?: string | null;
}

/** A signed-in study account (ID + password). Anonymous guest sessions are not accounts. */
export interface StudyAccount {
  userId: string;
  username: string;
}

/** Study account IDs: 3–20 characters, lowercase letters, digits, dot, underscore, hyphen; starts with a letter/digit. */
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,19}$/;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72; // bcrypt limit on the server
export function normalizeUsername(raw: string): string {
  return raw.normalize("NFKC").trim().toLowerCase();
}
/** Problem with an ID / password pair, or null when it's acceptable. Same rules in demo and live. */
export function credentialProblem(username: string, password: string, confirm?: string): string | null {
  if (!USERNAME_RE.test(username)) return "ID: 3–20 characters — lowercase letters, numbers, . _ - (start with a letter or number).";
  if (password.length < PASSWORD_MIN) return `Password: at least ${PASSWORD_MIN} characters.`;
  if (password.length > PASSWORD_MAX) return `Password: at most ${PASSWORD_MAX} characters.`;
  if (confirm !== undefined && confirm !== password) return "The two passwords don't match.";
  return null;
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

  /* study accounts (ID + password). Every personal record belongs to the signed-in account. */
  /** The signed-in study account, or null (signed out, or only an old guest session). */
  currentAccount(): Promise<StudyAccount | null>;
  /** Create an account and sign in. Errors: username_taken, invalid_credentials_format, … (RepoError). */
  signUpWithUsername(username: string, password: string): Promise<StudyAccount>;
  /** Sign in. Error: wrong_credentials (RepoError). */
  signInWithUsername(username: string, password: string): Promise<StudyAccount>;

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
  /** Contributor leaderboard for a calendar week / month / year (Asia/Seoul), with the listener's rank and wallet. */
  contributorBoard(fieldKey: string, period: BoardPeriod): Promise<ContributorBoard>;
  /** Set (or clear with null) the name shown for me on the Top Contributors board. Returns the saved name. */
  setContributorName(name: string | null): Promise<string | null>;
  /** Spend credits on bonus recognitions (1 C = 1). Live: real (0008). Preview: simulated in this browser. */
  redeemCredits(credits: number, label: string): Promise<CreditWallet>;
  /** My own community Drops with the points they earned in the period and in total. */
  myContributorDrops(fieldKey: string, period: BoardPeriod): Promise<DropPerformance[]>;
  /** My invite code and how many friends joined; null without a study account. */
  inviteInfo(): Promise<InviteInfo | null>;
  /** Accept a friend's invite (new accounts only). */
  acceptInvite(code: string): Promise<InviteAcceptStatus>;
  /** Keepsake / partner waitlist: public counts and my positions. */
  waitlist(): Promise<WaitlistState>;
  joinWaitlist(product: WaitlistProduct, note?: string | null, spec?: Record<string, string | number | boolean>): Promise<WaitlistState>;
  leaveWaitlist(product: WaitlistProduct): Promise<WaitlistState>;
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
