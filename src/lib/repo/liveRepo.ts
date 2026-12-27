import { isEmotion, normalizeEmotion } from "@/lib/domain/emotions";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { buildSampleInputs } from "@/fixtures/sampleSoundmarks";
import type {
  AppMode, Collection, ContentSource, CreatePlaylistRequest, CreatePlaylistResult, DropContext, Emotion, FieldQuery, MemoryPlaylist,
  NearbyQuery, NewSoundmarkInput, PickupRequest, PickupResult, PlaylistCriteria, PresetId, PublicDrop, PublishDropRequest,
  RecognitionStatus, ReportReason, Soundmark, SoundmarkPatch, UsageState,
} from "@/lib/domain/types";
import type { ChartsQuery, FieldCharts } from "@/lib/discovery/rankings";
import { CREW_ENABLED, crewSongs, mergeCrew } from "@/lib/discovery/contributors";
import type { BoardContributor, BoardPeriod, ContributorBoard, CreditWallet, DropPerformance, InviteAcceptStatus, InviteInfo, RewardEntry } from "@/lib/discovery/contributors";
import { withOffline, type WaitlistProduct, type WaitlistState } from "@/lib/business/catalog";
import { uuid } from "./demoRepo";
import { sampleNearby } from "./sampleField";
import {
  credentialProblem, normalizeUsername, PUBLIC_EVENTS, RepoError, type AccountInfo, type ActivityEvent, type EventName, type Repository,
  type ResearchEvent, type StudyAccount,
} from "./types";

/**
 * Live repository: Supabase Postgres + Storage with guest-first anonymous auth.
 *  - Browsing public Drops (nearby_drops / get_drop) works without any session.
 *  - An anonymous session is created only when something must be persisted (ensureSession).
 *  - Ownership is enforced by RLS on auth.uid(); shared operations go through security-definer RPCs.
 */

interface SoundmarkRow {
  id: string;
  collection: Collection;
  capture_source: Soundmark["captureSource"];
  corrected_from_recognition: boolean;
  title: string | null;
  artist: string | null;
  album: string | null;
  release_date: string | null;
  artwork_url: string | null;
  song_link: string | null;
  spotify_url: string | null;
  apple_music_url: string | null;
  spotify_id: string | null;
  apple_music_id: string | null;
  isrc: string | null;
  identification_status: "identified" | "unidentified";
  identified_at: string | null;
  memory_title: string | null;
  photo_path: string | null;
  captured_at: string;
  timezone: string;
  lat: number | null;
  lng: number | null;
  accuracy_m: number | null;
  location_source: "device" | "manual_pin" | null;
  place_label: string | null;
  emotion: Emotion | null;
  note: string | null;
  pickup_id: string | null;
  source_drop_id: string | null;
  source_ref: string | null;
  source_drop_title: string | null;
  source_place_name: string | null;
  source_place_lat: number | null;
  source_place_lng: number | null;
  source_alias: string | null;
  source_context: DropContext | null;
  source_dropped_at: string | null;
  source_position: number | null;
  source_content_source: ContentSource | null;
  source_field_key: string | null;
  created_at: string;
  updated_at: string;
}

interface PlaylistRow {
  id: string;
  collection: Collection;
  title: string;
  preset: PresetId;
  criteria: PlaylistCriteria;
  soundmark_ids: string[];
  request_id: string;
  tier: "free" | "premium_demo";
  created_at: string;
}

const SM_COLUMNS =
  "id,collection,capture_source,corrected_from_recognition,title,artist,album,release_date,artwork_url,song_link," +
  "spotify_url,apple_music_url,spotify_id,apple_music_id,isrc,identification_status,identified_at,memory_title,photo_path," +
  "captured_at,timezone,lat,lng,accuracy_m,location_source,place_label,emotion,note,pickup_id,source_drop_id,source_ref," +
  "source_drop_title,source_place_name,source_place_lat,source_place_lng,source_alias,source_context,source_dropped_at," +
  "source_position,source_content_source,source_field_key,created_at,updated_at";

function toSoundmark(r: SoundmarkRow): Soundmark {
  const identified = r.identification_status !== "unidentified" && r.title && r.artist;
  const hasSource = r.pickup_id || r.source_drop_id || r.source_ref;
  return {
    id: r.id,
    collection: r.collection,
    captureSource: r.capture_source,
    correctedFromRecognition: r.corrected_from_recognition,
    track: identified
      ? {
          title: r.title!, artist: r.artist!, album: r.album, releaseDate: r.release_date, artworkUrl: r.artwork_url,
          songLink: r.song_link, spotifyUrl: r.spotify_url, appleMusicUrl: r.apple_music_url, spotifyId: r.spotify_id,
          appleMusicId: r.apple_music_id, isrc: r.isrc,
        }
      : null,
    memoryTitle: r.memory_title,
    capturedAt: new Date(r.captured_at).toISOString(),
    timezone: r.timezone,
    location:
      r.lat != null && r.lng != null && r.location_source
        ? { lat: r.lat, lng: r.lng, accuracy: r.accuracy_m, source: r.location_source }
        : null,
    placeLabel: r.place_label,
    emotion: normalizeEmotion(r.emotion),
    note: r.note,
    photoPath: r.photo_path,
    pickup: hasSource
      ? {
          pickupId: r.pickup_id, dropId: r.source_drop_id, sampleRef: r.source_ref, dropTitle: r.source_drop_title,
          placeName: r.source_place_name, placeLat: r.source_place_lat, placeLng: r.source_place_lng, alias: r.source_alias, context: r.source_context, droppedAt: r.source_dropped_at,
          position: r.source_position, contentSource: r.source_content_source, fieldKey: r.source_field_key,
        }
      : null,
    identifiedAt: r.identified_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function toPlaylist(r: PlaylistRow): MemoryPlaylist {
  return {
    id: r.id, collection: r.collection, title: r.title, preset: r.preset, criteria: { ...r.criteria, emotions: (r.criteria?.emotions ?? []).filter(isEmotion) },
    soundmarkIds: r.soundmark_ids, requestId: r.request_id, tier: r.tier, createdAt: r.created_at,
  };
}

interface DropJson extends Omit<PublicDrop, "origin"> {
  distanceM?: number;
}

/** Server JSON → PublicDrop. Provenance comes from the server (contentSource); nothing is hard-coded per origin. */
export function toDrop(j: DropJson): PublicDrop {
  return {
    ...j,
    emotion: normalizeEmotion(j.emotion),
    isOwn: j.isOwn === true,
    place: { ...j.place, kind: j.place.kind as PublicDrop["place"]["kind"], fieldKey: j.place.fieldKey ?? j.fieldKey ?? null },
    items: j.items ?? [],
    origin: "community",
    contentSource: j.contentSource === "curated" ? "curated" : "community",
    seedKey: j.seedKey ?? null,
    editorialOrder: j.editorialOrder ?? null,
    tags: Array.isArray(j.tags) ? j.tags : [],
    contributorId: j.contributorId ?? null,
    fieldKey: j.fieldKey ?? null,
    inField: j.inField === true,
  };
}

function patchToRow(p: SoundmarkPatch): Record<string, unknown> {
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if ("emotion" in p) row.emotion = p.emotion ?? null;
  if ("note" in p) row.note = p.note ?? null;
  if ("placeLabel" in p) row.place_label = p.placeLabel ?? null;
  if ("memoryTitle" in p) row.memory_title = p.memoryTitle?.trim() || null;
  if ("photoPath" in p) row.photo_path = p.photoPath ?? null;
  if ("location" in p) {
    row.lat = p.location?.lat ?? null;
    row.lng = p.location?.lng ?? null;
    row.accuracy_m = p.location?.accuracy ?? null;
    row.location_source = p.location?.source ?? null;
  }
  return row;
}

const FRIENDLY: [RegExp, string, string][] = [
  [/not_authenticated|JWT/i, "not_authenticated", "Your guest session expired. Reload the page to continue."],
  [/playlist_needs_3_to_5_songs/, "invalid", "A Playlist Drop needs 3–5 songs."],
  [/moment_has_one_song/, "invalid", "A Moment Drop has at most one song."],
  [/drop_rate_limited/, "rate_limited", "You've reached today's Drop limit for the beta. Try again tomorrow."],
  [/pickup_rate_limited/, "rate_limited", "You've reached today's pickup limit for the beta. Try again tomorrow."],
  [/drop_unavailable/, "drop_unavailable", "This Drop is no longer available."],
  [/choose_at_least_one_song/, "invalid", "Choose at least one song."],
  [/invalid_positions/, "invalid", "Some selected songs are not part of this Drop. Reload and try again."],
  [/place_name_required|place_coordinates_required|unknown_catalog_place/, "invalid", "Choose a public place for this Drop."],
  [/outside_shared_field/, "outside_shared_field", "Public sharing is currently available inside the KAIST Shared Field. Your memory stays saved privately."],
  [/too_close_to_field_edge/, "too_close_to_field_edge", "This point is right at the edge of the KAIST Shared Field. Move the public pin slightly inside to share it."],
  [/unknown_field|function public\.field_(drops|charts)|field_drops|field_charts/, "field_unavailable", "The shared field isn't set up on this database yet (apply migration 0005 and the KAIST seed)."],
  [/invalid_source_soundmark/, "invalid", "This memory can't be shared from this account."],
  [/pickup_track_is_from_drop/, "invalid", "Picked-up songs keep the song from the original Drop."],
  [/invalid_soundmarks/, "invalid_soundmarks", "Some selected memories are no longer available. Refresh and try again."],
  [/playlist_cannot_be_empty/, "invalid", "A playlist needs at least one memory."],
  [/not_found/, "not_found", "This item no longer exists."],
  [/insufficient_credits/, "insufficient_credits", "Not enough credits for this reward."],
  [/credits_paused/, "credits_paused", "Credits are paused for maintenance. Your balance is safe — try again later."],
  [/not_registered/, "not_registered", "Create a Soundscape ID (sign up) to earn and use credits."],
  [/invalid_amount/, "invalid", "Choose a reward first."],
  [/function public\.(my_credit_wallet|redeem_credits|my_invite_code|accept_invite|my_contributor_drops|waitlist_state|join_waitlist)/, "not_configured", "This feature needs the latest database update (migration 0008)."],
];

function liveWallet(data: unknown): CreditWallet {
  const w = data as { balance: number; history: RewardEntry[]; bonusRemaining: number; settlement: "live" | "paused"; registered: boolean };
  return {
    balance: w.balance ?? 0,
    pending: 0,
    settlement: w.registered === false ? "guest" : w.settlement ?? "live",
    history: w.history ?? [],
    bonusRemaining: w.bonusRemaining ?? 0,
  };
}

function fail(fallbackCode: string, fallback: string, cause?: { message?: string } | null): never {
  const msg = cause?.message ?? "";
  for (const [re, code, text] of FRIENDLY) if (re.test(msg)) throw new RepoError(code, text);
  throw new RepoError(fallbackCode, fallback);
}

/**
 * Study accounts are Supabase Auth email+password users whose "email" is an internal address built from the ID:
 * `<id>@<ACCOUNT_EMAIL_DOMAIN>`. No mail is ever sent to it (requires Authentication → Providers → Email →
 * "Confirm email" OFF, so sign-up returns a session). The domain is configurable in case a project rejects it.
 */
export const ACCOUNT_EMAIL_DOMAIN = (process.env.NEXT_PUBLIC_ACCOUNT_EMAIL_DOMAIN || "accounts.soundscape.app").toLowerCase();
export const accountEmail = (username: string) => `${normalizeUsername(username)}@${ACCOUNT_EMAIL_DOMAIN}`;

export function liveConfigFromEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
  return { url, key, configured: /^https:\/\//.test(url) && key.length > 20 };
}

const MEMORY_BUCKET = "memory-photos";
const DROP_BUCKET = "drop-photos";

export class LiveRepository implements Repository {
  readonly mode: AppMode = "live";
  private sb: SupabaseClient;
  private sessionPromise: Promise<{ userId: string }> | null = null;
  private signedCache = new Map<string, { url: string; exp: number }>();

  constructor(url: string, key: string) {
    this.sb = createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "soundscape-auth" },
    });
  }

  /* ---------- identity ---------- */

  async hasSession() {
    return !!(await this.currentAccount());
  }

  /** Every write needs a signed-in study account (no automatic guest sessions any more). */
  ensureSession(): Promise<{ userId: string }> {
    if (!this.sessionPromise) {
      this.sessionPromise = (async () => {
        const a = await this.currentAccount();
        if (!a) throw new RepoError("signed_out", "Sign in to your Soundscape account to save.");
        return { userId: a.userId };
      })().catch((e) => {
        this.sessionPromise = null;
        throw e;
      });
    }
    return this.sessionPromise;
  }

  async currentAccount(): Promise<StudyAccount | null> {
    const { data } = await this.sb.auth.getSession();
    const u = data.session?.user;
    if (!u || (u as { is_anonymous?: boolean }).is_anonymous) return null;
    const meta = (u.user_metadata ?? {}) as { username?: string };
    const username = meta.username ?? (u.email ?? "").split("@")[0];
    return { userId: u.id, username };
  }

  async signUpWithUsername(rawUsername: string, password: string): Promise<StudyAccount> {
    const username = normalizeUsername(rawUsername);
    const problem = credentialProblem(username, password);
    if (problem) throw new RepoError("invalid_credentials_format", problem);
    await this.dropGuestSession();
    const { data, error } = await this.sb.auth.signUp({ email: accountEmail(username), password, options: { data: { username } } });
    if (error) throw this.authError(error, "signup");
    // With "Confirm email" ON, Supabase returns a user without a session (and a placeholder user if the address exists).
    if (!data.session || !data.user) {
      throw new RepoError("confirm_email_on", "Accounts can't be created yet: in Supabase, turn off Authentication → Providers → Email → “Confirm email”, then try again.");
    }
    if ((data.user.identities ?? []).length === 0) throw new RepoError("username_taken", "That ID is already taken. Choose another one.");
    this.sessionPromise = null;
    return { userId: data.user.id, username };
  }

  async signInWithUsername(rawUsername: string, password: string): Promise<StudyAccount> {
    const username = normalizeUsername(rawUsername);
    if (!username || !password) throw new RepoError("wrong_credentials", "Enter your ID and password.");
    await this.dropGuestSession();
    const { data, error } = await this.sb.auth.signInWithPassword({ email: accountEmail(username), password });
    if (error || !data.user) throw this.authError(error, "signin");
    this.sessionPromise = null;
    const meta = (data.user.user_metadata ?? {}) as { username?: string };
    return { userId: data.user.id, username: meta.username ?? username };
  }

  /** An old anonymous guest session on this device is not an account: sign it out before signing in/up. */
  private async dropGuestSession() {
    const { data } = await this.sb.auth.getSession();
    if (data.session?.user && (data.session.user as { is_anonymous?: boolean }).is_anonymous) await this.sb.auth.signOut();
  }

  private authError(error: { message?: string; code?: string; status?: number } | null, kind: "signup" | "signin"): RepoError {
    const msg = error?.message ?? "";
    const code = error?.code ?? "";
    if (kind === "signin" && (code === "invalid_credentials" || /invalid login credentials/i.test(msg))) {
      return new RepoError("wrong_credentials", "ID or password is incorrect.");
    }
    if (code === "user_already_exists" || /already (registered|exists)/i.test(msg)) return new RepoError("username_taken", "That ID is already taken. Choose another one.");
    if (code === "weak_password" || /password/i.test(msg) && /(weak|short|least|character)/i.test(msg)) return new RepoError("weak_password", `Choose a stronger password. (${msg})`);
    if (code === "email_address_invalid" || /email address .* is invalid/i.test(msg)) {
      return new RepoError("account_domain_rejected", "This server doesn't accept account IDs yet (the internal address domain was rejected). Ask the study team to set NEXT_PUBLIC_ACCOUNT_EMAIL_DOMAIN.");
    }
    if (code === "email_provider_disabled" || code === "signup_disabled" || /signups? not allowed|disabled/i.test(msg)) {
      return new RepoError("signup_disabled", "New accounts are turned off on this server (Supabase → Authentication → Providers → Email).");
    }
    if (code === "over_request_rate_limit" || /rate limit/i.test(msg)) return new RepoError("rate_limited", "Too many attempts from this network. Wait a minute and try again.");
    return new RepoError(kind === "signup" ? "signup_failed" : "signin_failed", `${kind === "signup" ? "Couldn't create the account" : "Couldn't sign in"}${msg ? `: ${msg}` : "."}`);
  }

  async account(): Promise<AccountInfo> {
    const { data } = await this.sb.auth.getSession();
    const u = data.session?.user;
    if (!u) return { userId: null, isAnonymous: true, email: null, canLink: false, username: null };
    const anon = Boolean((u as { is_anonymous?: boolean }).is_anonymous);
    const meta = (u.user_metadata ?? {}) as { username?: string };
    return { userId: u.id, isAnonymous: anon, email: null, canLink: false, username: anon ? null : meta.username ?? (u.email ?? "").split("@")[0] };
  }

  async linkEmail(email: string, redirectTo: string) {
    await this.ensureSession();
    const { error } = await this.sb.auth.updateUser({ email }, { emailRedirectTo: redirectTo });
    if (error) {
      if (/already/i.test(error.message)) throw new RepoError("email_taken", "That email already has a Soundscape account. Use “Sign in on this device” instead (guest data on this device stays separate).");
      throw new RepoError("link_failed", `Couldn't start account linking: ${error.message}`);
    }
  }

  async signInWithEmail(email: string, redirectTo: string) {
    const { error } = await this.sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: redirectTo } });
    if (error) throw new RepoError("signin_failed", `Couldn't send the sign-in link: ${error.message}`);
  }

  async signOut() {
    await this.sb.auth.signOut();
    this.sessionPromise = null;
  }

  async getAccessToken() {
    const { data } = await this.sb.auth.getSession();
    return data.session?.access_token ?? null;
  }

  /* ---------- memories ---------- */

  private sampleFixtures() {
    return buildSampleInputs(new Date()).map((f) => ({
      client_request_id: f.clientRequestId, title: f.track?.title, artist: f.track?.artist, album: f.track?.album,
      captured_at: f.capturedAt, timezone: f.timezone, lat: f.location?.lat ?? null, lng: f.location?.lng ?? null,
      accuracy_m: f.location?.accuracy ?? null, location_source: f.location?.source ?? null,
      place_label: f.placeLabel, emotion: f.emotion, note: f.note,
    }));
  }

  async ensureSampleSeeded() {
    await this.ensureSession();
    const { error } = await this.sb.rpc("seed_sample_collection", { p_fixtures: this.sampleFixtures() });
    if (error) fail("seed_failed", "Could not prepare the sample collection.", error);
  }

  async listSoundmarks(c: Collection) {
    if (!(await this.hasSession())) return [];
    const { data, error } = await this.sb
      .from("soundmarks").select(SM_COLUMNS).eq("collection", c).order("captured_at", { ascending: false }).limit(2000);
    if (error) fail("load_failed", "Could not load your memories. Check your connection and try again.", error);
    return (data as unknown as SoundmarkRow[]).map(toSoundmark);
  }

  async createSoundmark(input: NewSoundmarkInput, appMode: AppMode) {
    await this.ensureSession();
    const t = input.track;
    const row = {
      client_request_id: input.clientRequestId,
      collection: input.collection,
      capture_source: input.captureSource,
      corrected_from_recognition: input.correctedFromRecognition,
      app_mode: appMode,
      title: t?.title ?? null,
      artist: t?.artist ?? null,
      album: t?.album ?? null,
      release_date: t?.releaseDate ?? null,
      artwork_url: t?.artworkUrl ?? null,
      song_link: t?.songLink ?? null,
      spotify_url: t?.spotifyUrl ?? null,
      apple_music_url: t?.appleMusicUrl ?? null,
      spotify_id: t?.spotifyId ?? null,
      apple_music_id: t?.appleMusicId ?? null,
      isrc: t?.isrc ?? null,
      identification_status: t ? "identified" : "unidentified",
      memory_title: input.memoryTitle?.trim() || null,
      captured_at: input.capturedAt,
      timezone: input.timezone,
      lat: input.location?.lat ?? null,
      lng: input.location?.lng ?? null,
      accuracy_m: input.location?.accuracy ?? null,
      location_source: input.location?.source ?? null,
      place_label: input.placeLabel,
      emotion: input.emotion,
      note: input.note,
      source_ref: input.pickup?.sampleRef ?? null,
      source_drop_title: input.pickup?.dropTitle ?? null,
      source_place_name: input.pickup?.placeName ?? null,
      source_place_lat: input.pickup?.placeLat ?? null,
      source_place_lng: input.pickup?.placeLng ?? null,
      source_alias: input.pickup?.alias ?? null,
      source_context: input.pickup?.context ?? null,
      source_dropped_at: input.pickup?.droppedAt ?? null,
    };
    const { data, error } = await this.sb.from("soundmarks").insert(row).select(SM_COLUMNS).single();
    if (error) {
      if (error.code === "23505") {
        // Same save already persisted (retry after a dropped response).
        const { data: existing, error: e2 } = await this.sb
          .from("soundmarks").select(SM_COLUMNS).eq("client_request_id", input.clientRequestId).single();
        if (!e2 && existing) return toSoundmark(existing as unknown as SoundmarkRow);
      }
      fail("save_failed", "The Soundmark was not saved. Check your connection and try again — your form is kept.", error);
    }
    return toSoundmark(data as unknown as SoundmarkRow);
  }

  async updateSoundmark(id: string, patch: SoundmarkPatch) {
    await this.ensureSession();
    const { data, error } = await this.sb.from("soundmarks").update(patchToRow(patch)).eq("id", id).select(SM_COLUMNS).single();
    if (error) fail("update_failed", "Your changes were not saved. Try again.", error);
    return toSoundmark(data as unknown as SoundmarkRow);
  }

  async setSoundmarkTrack(id: string, title: string, artist: string) {
    await this.ensureSession();
    const { error } = await this.sb.rpc("set_soundmark_track", { p_id: id, p_title: title, p_artist: artist, p_album: null });
    if (error) fail("update_failed", "The song wasn't saved. Try again.", error);
    const { data, error: e2 } = await this.sb.from("soundmarks").select(SM_COLUMNS).eq("id", id).single();
    if (e2) fail("load_failed", "Saved, but the memory couldn't be reloaded.", e2);
    return toSoundmark(data as unknown as SoundmarkRow);
  }

  async deleteSoundmark(id: string) {
    await this.ensureSession();
    const { data } = await this.sb.from("soundmarks").select("photo_path").eq("id", id).maybeSingle();
    const { error } = await this.sb.from("soundmarks").delete().eq("id", id);
    if (error) fail("delete_failed", "The memory was not deleted. Try again.", error);
    const path = (data as { photo_path: string | null } | null)?.photo_path;
    if (path) await this.sb.storage.from(MEMORY_BUCKET).remove([path]);
  }

  /* ---------- photos ---------- */

  async uploadMemoryPhoto(soundmarkId: string, photo: Blob) {
    const { userId } = await this.ensureSession();
    const path = `${userId}/${soundmarkId}/${uuid()}.jpg`;
    const { error } = await this.sb.storage.from(MEMORY_BUCKET).upload(path, photo, { contentType: "image/jpeg", upsert: false });
    if (error) {
      const hint = /bucket/i.test(error.message) ? " (the memory-photos bucket isn't set up — run migration 0003)" : "";
      throw new RepoError("photo_failed", `The photo didn't upload${hint}. Your memory is saved; add the photo again later.`);
    }
    return path;
  }

  async deleteMemoryPhoto(path: string) {
    await this.sb.storage.from(MEMORY_BUCKET).remove([path]);
    this.signedCache.delete(path);
  }

  async resolvePhoto(path: string) {
    const hit = this.signedCache.get(path);
    if (hit && hit.exp > Date.now() + 60_000) return hit.url;
    const { data, error } = await this.sb.storage.from(MEMORY_BUCKET).createSignedUrl(path, 3600);
    if (error || !data) return null;
    this.signedCache.set(path, { url: data.signedUrl, exp: Date.now() + 3_600_000 });
    return data.signedUrl;
  }

  async resolveDropPhoto(path: string) {
    return this.sb.storage.from(DROP_BUCKET).getPublicUrl(path).data.publicUrl ?? null;
  }

  /* ---------- shared Sound Field ---------- */

  async fieldDrops(q: FieldQuery) {
    const { data, error } = await this.sb.rpc("field_drops", { p_field_key: q.fieldKey, p_emotion: q.emotion, p_kind: q.kind, p_limit: 500 });
    if (error) fail("load_failed", "Couldn't load the shared field. Check your connection and try again.", error);
    return ((data as DropJson[] | null) ?? []).map(toDrop);
  }

  async fieldCharts(q: ChartsQuery): Promise<FieldCharts> {
    const { data, error } = await this.sb.rpc("field_charts", { p_field_key: q.fieldKey, p_place: q.place, p_window: q.window });
    if (error) fail("load_failed", "Couldn't load activity for this field.", error);
    const c = data as FieldCharts;
    const norm = (rows: FieldCharts["trending"]) => (rows ?? []).map((r) => ({ ...r, item: { ...r.item, emotion: normalizeEmotion(r.item.emotion) } }));
    return {
      ...c, trending: norm(c.trending), mostPickedUp: norm(c.mostPickedUp), mostDropped: norm(c.mostDropped),
      mostPlayed: norm(c.mostPlayed), mostOpened: norm(c.mostOpened),
    };
  }

  /** field_contributor_board (0007) + my_credit_wallet (0008: settles closed periods, real balance). */
  async contributorBoard(fieldKey: string, period: BoardPeriod): Promise<ContributorBoard> {
    const [boardRes, wallet] = await Promise.all([
      this.sb.rpc("field_contributor_board", { p_field_key: fieldKey, p_period: period }),
      this.creditWallet(fieldKey),
    ]);
    const { data, error } = boardRes;
    if (error) fail("load_failed", "Couldn't load the contributor ranking.", error);
    type Row = Omit<BoardContributor, "emotion"> & { emotion: string | null };
    const b = data as { start: string; end: string; rows: Row[]; me: (Omit<Row, "rank"> & { rank: number | null }) | null; previousWinners: Row[]; rewards: RewardEntry[] };
    const row = <T extends { emotion: string | null }>(r: T) => ({ ...r, emotion: normalizeEmotion(r.emotion) });
    const rows = (b.rows ?? []).map(row);
    const me = b.me ? row(b.me) : null;
    const merged = CREW_ENABLED ? mergeCrew(period, rows, me) : { rows, me };
    return {
      source: "live", period, start: b.start, end: b.end,
      rows: merged.rows,
      me: merged.me,
      previousWinners: (b.previousWinners ?? []).map(row),
      wallet,
      crewIncluded: CREW_ENABLED,
      songs: CREW_ENABLED ? crewSongs() : undefined,
    };
  }

  /** Real wallet; guests and databases without 0008 get an empty one (never an error on the board). */
  private async creditWallet(fieldKey: string): Promise<CreditWallet> {
    const guest: CreditWallet = { balance: 0, pending: 0, settlement: "guest", history: [], bonusRemaining: 0 };
    if (!(await this.currentAccount())) return guest;
    const { data, error } = await this.sb.rpc("my_credit_wallet", { p_field_key: fieldKey });
    if (error) return { ...guest, settlement: "paused" };
    return liveWallet(data);
  }

  /** set_contributor_name (0010): unique ignoring case, 1–24 characters, registered accounts only. */
  async setContributorName(name: string | null): Promise<string | null> {
    const { data, error } = await this.sb.rpc("set_contributor_name", { p_name: name });
    if (error) {
      const m = error.message ?? "";
      if (m.includes("name_taken")) fail("name_taken", "That name is already on the board — try another.", error);
      if (m.includes("name_too_long")) fail("name_too_long", "Up to 24 characters.", error);
      if (m.includes("account_required") || m.includes("not_signed_in")) fail("account_required", "Sign in to your study account to choose a board name.", error);
      fail("save_failed", "Couldn't save your board name. Try again.", error);
    }
    return (data as string | null) ?? null;
  }

  async redeemCredits(credits: number): Promise<CreditWallet> {
    const { data, error } = await this.sb.rpc("redeem_credits", { p_credits: credits, p_request_id: crypto.randomUUID() });
    if (error) fail("redeem_failed", "Couldn't redeem your credits. Try again.", error);
    return liveWallet(data);
  }

  async myContributorDrops(fieldKey: string, period: BoardPeriod): Promise<DropPerformance[]> {
    if (!(await this.currentAccount())) return [];
    const { data, error } = await this.sb.rpc("my_contributor_drops", { p_field_key: fieldKey, p_period: period });
    if (error) return [];
    return ((data ?? []) as (Omit<DropPerformance, "emotion"> & { emotion: string | null })[]).map((d) => ({ ...d, emotion: normalizeEmotion(d.emotion) }));
  }

  async inviteInfo(): Promise<InviteInfo | null> {
    if (!(await this.currentAccount())) return null;
    const { data, error } = await this.sb.rpc("my_invite_code");
    if (error) fail("invite_failed", "Couldn't load your invite link.", error);
    return { ...(data as Omit<InviteInfo, "source">), source: "live" };
  }

  async acceptInvite(code: string): Promise<InviteAcceptStatus> {
    const { data, error } = await this.sb.rpc("accept_invite", { p_code: code });
    if (error) fail("invite_failed", "Couldn't use this invite.", error);
    return (data as { status: InviteAcceptStatus }).status;
  }

  async waitlist(): Promise<WaitlistState> {
    const { data, error } = await this.sb.rpc("waitlist_state");
    if (error) return withOffline({ counts: {}, mine: {}, source: "live" });
    return withOffline({ ...(data as Omit<WaitlistState, "source">), source: "live" });
  }

  async joinWaitlist(product: WaitlistProduct, note: string | null = null, spec: Record<string, string | number | boolean> = {}): Promise<WaitlistState> {
    await this.ensureSession();
    const { data, error } = await this.sb.rpc("join_waitlist", { p_product: product, p_note: note, p_spec: spec });
    if (error) fail("waitlist_failed", "Couldn't join the waitlist. Try again.", error);
    return withOffline({ ...(data as Omit<WaitlistState, "source">), source: "live" });
  }

  async leaveWaitlist(product: WaitlistProduct): Promise<WaitlistState> {
    const { data, error } = await this.sb.rpc("leave_waitlist", { p_product: product });
    if (error) fail("waitlist_failed", "Couldn't update the waitlist.", error);
    return withOffline({ ...(data as Omit<WaitlistState, "source">), source: "live" });
  }

  /** Server-ingested: /api/activity validates a signed visitor cookie and calls record_listen_event with a server secret. */
  async recordActivity(e: ActivityEvent) {
    try {
      const res = await fetch("/api/activity", {
        method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify(e),
      });
      const j = (await res.json().catch(() => ({}))) as { recorded?: boolean; reason?: string };
      return { recorded: res.ok && j.recorded === true, reason: j.reason ?? (res.ok ? null : `http_${res.status}`) };
    } catch {
      return { recorded: false, reason: "network" };
    }
  }

  async nearbyDrops(q: NearbyQuery) {
    if (q.origin === "sample") return sampleNearby(q);
    const { data, error } = await this.sb.rpc("nearby_drops", {
      p_lat: q.lat, p_lng: q.lng, p_radius_m: q.radiusM, p_since: q.since, p_emotion: q.emotion, p_kind: q.kind, p_limit: 150,
    });
    if (error) fail("load_failed", "Couldn't load nearby Drops. Check your connection and try again.", error);
    return ((data as DropJson[] | null) ?? []).map(toDrop);
  }

  async getDrop(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null; // legacy fictional sample ids are not part of the field
    const { data, error } = await this.sb.rpc("get_drop", { p_id: id });
    if (error) fail("load_failed", "Couldn't load this Drop.", error);
    return data ? toDrop(data as DropJson) : null;
  }

  async myDrops() {
    if (!(await this.hasSession())) return [];
    const { data, error } = await this.sb.rpc("my_drops");
    if (error) fail("load_failed", "Couldn't load your Drops.", error);
    return ((data as DropJson[] | null) ?? []).map(toDrop);
  }

  async publishDrop(req: PublishDropRequest) {
    const { userId } = await this.ensureSession();
    let photoPath: string | null = null;
    if (req.photo) {
      photoPath = `${userId}/${req.requestId}.jpg`;
      const { error } = await this.sb.storage.from(DROP_BUCKET).upload(photoPath, req.photo, { contentType: "image/jpeg", upsert: true });
      if (error) throw new RepoError("photo_failed", "The public photo didn't upload. Publish without it or try again.");
    }
    const { data, error } = await this.sb.rpc("publish_drop", {
      p_request_id: req.requestId, p_kind: req.kind, p_title: req.title, p_context: req.context, p_message: req.message,
      p_emotion: req.emotion, p_alias: req.alias, p_catalog_key: req.place.catalogKey,
      p_place_name: req.place.catalogKey ? null : req.place.name, p_place_lat: req.place.catalogKey ? null : req.place.lat,
      p_place_lng: req.place.catalogKey ? null : req.place.lng, p_items: req.items, p_source_soundmark_id: req.sourceSoundmarkId,
      p_photo_path: photoPath,
    });
    if (error) {
      if (photoPath) await this.sb.storage.from(DROP_BUCKET).remove([photoPath]);
      fail("publish_failed", "The Drop was not published. Your memory is still saved privately — try again.", error);
    }
    const r = data as { status: "created" | "existing"; drop: DropJson };
    return { status: r.status, drop: toDrop(r.drop) };
  }

  async withdrawDrop(id: string) {
    await this.ensureSession();
    const { data, error } = await this.sb.rpc("withdraw_drop", { p_id: id });
    if (error) fail("withdraw_failed", "The Drop was not withdrawn. Try again.", error);
    const path = (data as { photoPath: string | null }).photoPath;
    if (path) await this.sb.storage.from(DROP_BUCKET).remove([path]);
  }

  async reportDrop(id: string, reason: ReportReason, details: string | null) {
    await this.ensureSession();
    const { error } = await this.sb.rpc("report_drop", { p_id: id, p_reason: reason, p_details: details });
    if (error) fail("report_failed", "The report wasn't sent. Try again.", error);
  }

  async pickUpDrop(req: PickupRequest): Promise<PickupResult> {
    await this.ensureSession();
    if (req.drop.origin === "sample") return this.pickUpSample(req);
    const { data, error } = await this.sb.rpc("pick_up_drop", {
      p_request_id: req.requestId, p_drop_id: req.drop.id, p_positions: req.positions, p_emotion: req.emotion,
      p_reflection: req.reflection,
    });
    if (error) fail("pickup_failed", "The pickup didn't complete and nothing was saved. Try again.", error);
    const r = data as { status: "created" | "existing"; soundmarkIds: string[]; created?: number[]; existing?: number[]; restored?: number[] };
    return {
      status: r.status, soundmarkIds: r.soundmarkIds, collection: "personal",
      created: r.created ?? [], existing: r.existing ?? [], restored: r.restored ?? [],
    };
  }

  /** Fictional sample Drops are collected into the Sample collection only. */
  private async pickUpSample(req: PickupRequest): Promise<PickupResult> {
    const d = req.drop;
    const source = {
      pickupId: null, dropId: null, sampleRef: d.id, dropTitle: d.title, placeName: d.place.name, placeLat: d.place.lat, placeLng: d.place.lng, alias: d.alias,
      context: d.context, droppedAt: d.createdAt,
    };
    const items = d.items.length ? d.items.filter((i) => req.positions.includes(i.position)) : [null];
    const ids: string[] = [];
    for (const [n, i] of items.entries()) {
      const m = await this.createSoundmark(
        {
          clientRequestId: `${req.requestId}-${n}`, collection: "sample", captureSource: "sample", correctedFromRecognition: false,
          track: i ? { ...i } : null, memoryTitle: i ? null : d.title, capturedAt: new Date().toISOString(), timezone: "Asia/Seoul",
          location: null, placeLabel: null, emotion: req.emotion, note: req.reflection?.trim() || null, pickup: source,
        },
        "live",
      );
      ids.push(m.id);
    }
    return { status: "created", soundmarkIds: ids, collection: "sample", created: items.map((_, n) => n), existing: [], restored: [] };
  }

  /* ---------- playlists ---------- */

  async listPlaylists(c: Collection) {
    if (!(await this.hasSession())) return [];
    const { data, error } = await this.sb.from("memory_playlists").select("*").eq("collection", c).order("created_at", { ascending: false });
    if (error) fail("load_failed", "Could not load playlists.", error);
    return (data as PlaylistRow[]).map(toPlaylist);
  }

  async createPlaylist(req: CreatePlaylistRequest): Promise<CreatePlaylistResult> {
    await this.ensureSession();
    const { data, error } = await this.sb.rpc("create_memory_playlist", {
      p_request_id: req.requestId, p_collection: req.collection, p_title: req.title, p_preset: req.preset,
      p_criteria: req.criteria, p_soundmark_ids: req.soundmarkIds,
    });
    if (error) fail("create_failed", "The playlist was not created. Try again.", error);
    const r = data as { status: string; playlist?: PlaylistRow; usage?: UsageState };
    if (r.status === "empty") return { status: "empty" };
    return { status: r.status as "created" | "existing", playlist: toPlaylist(r.playlist!), usage: r.usage! };
  }

  async updatePlaylist(id: string, title: string, soundmarkIds: string[]) {
    await this.ensureSession();
    const { data, error } = await this.sb.rpc("update_memory_playlist", { p_id: id, p_title: title, p_soundmark_ids: soundmarkIds });
    if (error) fail("update_failed", "The playlist wasn't updated. Try again.", error);
    return toPlaylist(data as PlaylistRow);
  }

  async deletePlaylist(id: string) {
    await this.ensureSession();
    const { error } = await this.sb.from("memory_playlists").delete().eq("id", id);
    if (error) fail("delete_failed", "The playlist was not deleted. Try again.", error);
  }

  async getUsage(c: Collection): Promise<UsageState> {
    if (!(await this.hasSession())) return { collection: c, monthKey: "", count: 0 };
    const { data, error } = await this.sb.rpc("get_usage", { p_collection: c });
    if (error) fail("load_failed", "Could not load usage.", error);
    const u = data as { collection: Collection; monthKey: string; count: number };
    return { collection: u.collection, monthKey: u.monthKey, count: u.count };
  }

  async recognitionStatus(): Promise<RecognitionStatus | null> {
    if (!(await this.hasSession())) return null;
    const { data, error } = await this.sb.rpc("recognition_status");
    if (error) return null;
    return data as RecognitionStatus;
  }

  /* ---------- research ---------- */

  async resetSampleCollection() {
    await this.ensureSession();
    const { error } = await this.sb.rpc("reset_sample_collection", { p_fixtures: this.sampleFixtures() });
    if (error) fail("reset_failed", "The sample collection could not be reset.", error);
  }

  async logEvent(e: Omit<ResearchEvent, "id" | "at">) {
    if (await this.hasSession()) {
      const { error } = await this.sb.from("research_events").insert({
        session_id: e.sessionId, collection: e.collection, app_mode: e.appMode, event_name: e.name, props: e.props,
      });
      if (error) throw new RepoError("event_failed", error.message);
      return;
    }
    if (!PUBLIC_EVENTS.includes(e.name as EventName)) return; // never create an account just to log
    const { error } = await this.sb.rpc("log_public_event", { p_session_id: e.sessionId, p_event_name: e.name, p_props: e.props });
    if (error) throw new RepoError("event_failed", error.message);
  }

  async listEvents(sessionId: string) {
    if (!(await this.hasSession())) return [];
    const { data, error } = await this.sb
      .from("research_events").select("id,session_id,collection,app_mode,event_name,props,occurred_at")
      .eq("session_id", sessionId).order("occurred_at", { ascending: true });
    if (error) fail("load_failed", "Could not load events.", error);
    return (data as {
      id: string; session_id: string; collection: Collection; app_mode: AppMode; event_name: EventName;
      props: ResearchEvent["props"]; occurred_at: string;
    }[]).map((r) => ({
      id: r.id, sessionId: r.session_id, collection: r.collection, appMode: r.app_mode, name: r.event_name, props: r.props, at: r.occurred_at,
    }));
  }
}
