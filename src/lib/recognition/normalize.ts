import type { TrackInfo } from "@/lib/domain/types";

export const MAX_CLIP_BYTES = 3 * 1024 * 1024;

export type RecognizeErrorCode =
  | "missing_key"
  | "unavailable_in_demo"
  | "live_not_configured"
  | "not_authenticated"
  | "rate_limited"
  | "monthly_limit"
  | "budget_reached"
  | "too_soon"
  | "empty_clip"
  | "too_large"
  | "unsupported_type"
  | "bad_audio"
  | "timeout"
  | "provider_quota"
  | "provider_auth"
  | "provider_error"
  | "bad_request";

export type RecognizeResponse =
  | { status: "matched"; track: TrackInfo }
  | { status: "no_match" }
  | { status: "error"; code: RecognizeErrorCode; message: string };

export const ERROR_MESSAGES: Record<RecognizeErrorCode, string> = {
  missing_key: "Song recognition isn't configured on this server yet (missing AudD key).",
  unavailable_in_demo: "Real song recognition is off in Demo mode. Enter the song manually or try a sample.",
  live_not_configured: "Live mode is selected but the database isn't configured, so recognition is unavailable.",
  not_authenticated: "Your anonymous session isn't ready. Reload the page and try again.",
  rate_limited: "You've reached today's song-recognition limit for the beta. You can still choose the song yourself or identify it later.",
  monthly_limit: "You've used this month's song recognitions for the beta. You can still choose the song yourself or identify it later.",
  budget_reached: "Song recognition is paused because the beta's monthly budget is used up. Choose the song yourself or identify it later.",
  too_soon: "Please wait a few seconds before identifying another clip.",
  empty_clip: "The recording was empty. Check that the microphone can hear the music and try again.",
  too_large: "The recording was too large to send. Try again.",
  unsupported_type: "This browser recorded an audio format we can't send. Enter the song manually instead.",
  bad_audio: "The clip couldn't be analysed — it may be too short or too quiet. Move closer to the speaker and retry.",
  timeout: "Identification took too long. Check your connection and try again.",
  provider_quota: "The recognition service's request quota is used up. Enter the song manually for now.",
  provider_auth: "The recognition service rejected this server's key. The study team needs to check the AudD token.",
  provider_error: "The recognition service returned an error. Try again or enter the song manually.",
  bad_request: "The recording could not be sent. Try again.",
};

export function errorResponse(code: RecognizeErrorCode): RecognizeResponse {
  return { status: "error", code, message: ERROR_MESSAGES[code] };
}

const ALLOWED_TYPES = /^(audio\/(webm|mp4|m4a|x-m4a|aac|ogg|mpeg|wav|x-wav)|video\/(webm|mp4))(;.*)?$/i;

export function isAllowedAudioType(type: string): boolean {
  return ALLOWED_TYPES.test(type);
}

function safeUrl(u: unknown, hosts: (h: string) => boolean): string | null {
  if (typeof u !== "string" || u.length > 600) return null;
  try {
    const url = new URL(u);
    if (url.protocol !== "https:") return null;
    return hosts(url.hostname) ? url.toString() : null;
  } catch {
    return null;
  }
}

const str = (v: unknown, max = 200): string | null =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null;

// AudD result shapes are loosely typed; we only read fields we can verify.
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);

/** Map an AudD JSON body to our compact response. Never fabricates fields. */
export function normalizeAudd(body: unknown, httpStatus: number): RecognizeResponse {
  if (httpStatus === 429) return errorResponse("provider_quota");
  const b = obj(body);
  if (!b) return errorResponse("provider_error");

  if (b.status === "error") {
    const err = obj(b.error);
    const code = Number(err?.error_code);
    if (code === 900) return errorResponse("provider_auth");
    if (code === 901 || code === 902) return errorResponse("provider_quota");
    if (code === 300 || code === 500 || code === 700) return errorResponse("bad_audio");
    if (code === 400) return errorResponse("too_large");
    return errorResponse("provider_error");
  }
  if (b.status !== "success") return errorResponse("provider_error");

  const r = obj(b.result);
  // A successful response with no result is a normal "no match".
  if (!r) return { status: "no_match" };
  const title = str(r.title);
  const artist = str(r.artist);
  if (!title || !artist) return { status: "no_match" };

  const apple = obj(r.apple_music);
  const spotify = obj(r.spotify);
  const appleArtwork = obj(apple?.artwork);
  const spotifyAlbum = obj(spotify?.album);
  const spotifyImages = Array.isArray(spotifyAlbum?.images) ? (spotifyAlbum!.images as unknown[]) : [];
  const spotifyImg = obj(spotifyImages[0]);
  const spotifyExt = obj(spotify?.external_urls);
  const spotifyIds = obj(spotify?.external_ids);
  const applePlay = obj(apple?.playParams);

  const appleArtUrl =
    typeof appleArtwork?.url === "string" ? appleArtwork.url.replace("{w}", "300").replace("{h}", "300") : null;
  const isArtHost = (h: string) => h.endsWith(".mzstatic.com") || h === "i.scdn.co";

  const spotifyId = str(spotify?.id, 64);
  const appleId = str(applePlay?.id, 64);
  const isrc = str(spotifyIds?.isrc, 20) ?? str(apple?.isrc, 20);

  const track: TrackInfo = {
    title,
    artist,
    album: str(r.album),
    releaseDate: str(r.release_date, 20),
    artworkUrl: safeUrl(appleArtUrl, isArtHost) ?? safeUrl(spotifyImg?.url, isArtHost),
    songLink: safeUrl(r.song_link, (h) => ["lis.tn", "song.link", "album.link", "odesli.co"].includes(h)),
    spotifyUrl: safeUrl(spotifyExt?.spotify, (h) => h === "open.spotify.com"),
    appleMusicUrl: safeUrl(apple?.url, (h) => h === "music.apple.com"),
    spotifyId: spotifyId && /^[A-Za-z0-9]+$/.test(spotifyId) ? spotifyId : null,
    appleMusicId: appleId && /^[0-9]+$/.test(appleId) ? appleId : null,
    isrc: isrc && /^[A-Z0-9]{12}$/i.test(isrc) ? isrc.toUpperCase() : null,
  };
  return { status: "matched", track };
}
