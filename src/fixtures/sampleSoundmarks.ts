import { STUDY_TIMEZONE, zonedParts, zonedToUtc } from "@/lib/domain/time";
import type { Emotion, GeoPoint, NewSoundmarkInput, Soundmark, TrackInfo } from "@/lib/domain/types";

/**
 * Clearly fictional sample collection. Songs, artists and albums are invented for this study,
 * so there is no artwork, provider ID or listening URL to show — the UI uses neutral CSS artwork
 * and an explicit "fictional sample" label instead.
 */

function track(title: string, artist: string, album: string): TrackInfo {
  return {
    title, artist, album, releaseDate: null, artworkUrl: null, songLink: null,
    spotifyUrl: null, appleMusicUrl: null, spotifyId: null, appleMusicId: null, isrc: null,
  };
}

export const SAMPLE_TRACKS = {
  lanterns: track("Paper Lanterns", "Mira Sol", "Night Ferry"),
  tide: track("Slow Tide", "The Han Street Band", "Riverlines"),
  glasshouse: track("Glasshouse Rain", "Juno & Pale", "Glasshouse"),
  amber: track("Amber Signal", "Coastline Kids", "Amber Signal"),
  lastBus: track("Last Bus Home", "Doyun Park Trio", "Late Shifts"),
  bloom: track("Static Bloom", "Velvet Antenna", "Static Bloom"),
  smallHours: track("Small Hours", "Ida Mare", "Small Hours"),
  persimmon: track("Neon Persimmon", "Seoul Pocket Orchestra", "Autumn Sketches"),
  cafe: track("Corner Café", "Lou & the Sundays", "Corner Café"),
} as const;

type TrackKey = keyof typeof SAMPLE_TRACKS;

const PLACES = {
  seongsu: { label: "Seongsu, Seoul", lat: 37.5446, lng: 127.0557 },
  hongdae: { label: "Hongdae, Seoul", lat: 37.5563, lng: 126.9236 },
  hangang: { label: "Hangang Park, Yeouido", lat: 37.5284, lng: 126.9346 },
  euljiro: { label: "Euljiro, Seoul", lat: 37.566, lng: 126.991 },
  gangnam: { label: "Gangnam, Seoul", lat: 37.4979, lng: 127.0276 },
  itaewon: { label: "Itaewon, Seoul", lat: 37.5345, lng: 126.9946 },
  forest: { label: "Seoul Forest", lat: 37.5444, lng: 127.0374 },
} as const;

type PlaceKey = keyof typeof PLACES;

interface Row {
  daysAgo: number;
  time: [number, number];
  song: TrackKey;
  /** place key, or a raw unlabeled pin, or label-only (no coordinates), or null = unplaced */
  place: PlaceKey | { pin: [number, number] } | { labelOnly: string } | null;
  jitter?: [number, number];
  emotion: Emotion | null;
  note: string | null;
}

const ROWS: Row[] = [
  { daysAgo: 1, time: [19, 12], song: "lanterns", place: "seongsu", jitter: [0.0006, -0.0009], emotion: "nostalgic", note: "It was raining when I first heard this song." },
  { daysAgo: 2, time: [21, 40], song: "tide", place: "hangang", emotion: "calm", note: "Sat by the river after class." },
  { daysAgo: 3, time: [18, 30], song: "glasshouse", place: "seongsu", jitter: [-0.0008, 0.0012], emotion: "calm", note: "Rain on the café window, quiet table by the door." },
  { daysAgo: 4, time: [13, 5], song: "amber", place: "hongdae", emotion: "excited", note: "Busker crowd on the main street." },
  { daysAgo: 5, time: [23, 10], song: "lastBus", place: "euljiro", emotion: "bittersweet", note: null },
  { daysAgo: 6, time: [8, 20], song: "cafe", place: "seongsu", jitter: [0.0011, 0.0004], emotion: "happy", note: "Morning coffee before the studio." },
  { daysAgo: 7, time: [20, 15], song: "lanterns", place: "hongdae", jitter: [0.0009, 0.0007], emotion: "nostalgic", note: "Same song, different street." },
  { daysAgo: 8, time: [16, 45], song: "bloom", place: "gangnam", emotion: null, note: null },
  { daysAgo: 9, time: [19, 50], song: "persimmon", place: "forest", emotion: "happy", note: "Leaves turning orange along the path." },
  { daysAgo: 10, time: [22, 30], song: "smallHours", place: "seongsu", jitter: [-0.0004, -0.0006], emotion: "sad", note: "Rain again. Walked home slowly." },
  { daysAgo: 11, time: [17, 30], song: "amber", place: { pin: [37.5556, 126.9019] }, emotion: "excited", note: null },
  { daysAgo: 12, time: [18, 55], song: "tide", place: "hangang", jitter: [0.0012, -0.0015], emotion: "nostalgic", note: null },
  { daysAgo: 13, time: [12, 10], song: "amber", place: "itaewon", emotion: "happy", note: null },
  { daysAgo: 14, time: [19, 20], song: "glasshouse", place: "euljiro", jitter: [0.0007, 0.0005], emotion: "bittersweet", note: "Rain and neon signs." },
  { daysAgo: 16, time: [1, 30], song: "lastBus", place: "hongdae", jitter: [-0.0012, 0.0003], emotion: "sad", note: "Missed the last bus." },
  { daysAgo: 18, time: [15, 0], song: "cafe", place: null, emotion: "calm", note: "Heard it in a friend's car. Not sure where we were." },
  { daysAgo: 20, time: [20, 40], song: "lanterns", place: "seongsu", jitter: [0.0002, 0.0016], emotion: "nostalgic", note: null },
  { daysAgo: 33, time: [19, 5], song: "persimmon", place: "hangang", jitter: [-0.0009, 0.0011], emotion: "excited", note: "Fireworks practice over the river." },
  { daysAgo: 38, time: [10, 30], song: "bloom", place: { labelOnly: "Grandma's house" }, emotion: null, note: null },
  { daysAgo: 45, time: [21, 0], song: "smallHours", place: "gangnam", jitter: [0.0008, -0.0007], emotion: "calm", note: "Late library session." },
  { daysAgo: 52, time: [18, 10], song: "tide", place: "seongsu", jitter: [0.0014, -0.0003], emotion: "happy", note: "The rain stopped just as the song ended." },
];

function capturedAt(now: Date, daysAgo: number, [hh, mm]: [number, number]): string {
  const today = zonedParts(now, STUDY_TIMEZONE);
  const base = new Date(Date.UTC(today.year, today.month - 1, today.day - daysAgo));
  return zonedToUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), hh, mm).toISOString();
}

export function buildSampleInputs(now: Date = new Date()): NewSoundmarkInput[] {
  return ROWS.map((r, i) => {
    let location: GeoPoint | null = null;
    let placeLabel: string | null = null;
    if (typeof r.place === "string") {
      const p = PLACES[r.place];
      const [jl, jg] = r.jitter ?? [0, 0];
      location = { lat: p.lat + jl, lng: p.lng + jg, accuracy: 30, source: "device" };
      placeLabel = p.label;
    } else if (r.place && "pin" in r.place) {
      location = { lat: r.place.pin[0], lng: r.place.pin[1], accuracy: null, source: "manual_pin" };
    } else if (r.place && "labelOnly" in r.place) {
      placeLabel = r.place.labelOnly;
    }
    return {
      clientRequestId: `sample-fixture-${String(i + 1).padStart(2, "0")}`,
      collection: "sample",
      captureSource: "sample",
      correctedFromRecognition: false,
      track: { ...SAMPLE_TRACKS[r.song] },
      memoryTitle: null,
      capturedAt: capturedAt(now, r.daysAgo, r.time),
      timezone: STUDY_TIMEZONE,
      location,
      placeLabel,
      emotion: r.emotion,
      note: r.note,
    };
  });
}

export function buildSampleSoundmarks(now: Date = new Date()): Soundmark[] {
  const ts = now.toISOString();
  return buildSampleInputs(now).map((s, i) => ({
    id: `sample-${String(i + 1).padStart(2, "0")}`,
    collection: s.collection,
    captureSource: s.captureSource,
    correctedFromRecognition: false,
    track: s.track,
    capturedAt: s.capturedAt,
    timezone: s.timezone,
    location: s.location,
    placeLabel: s.placeLabel,
    emotion: s.emotion,
    note: s.note,
    memoryTitle: null,
    photoPath: null,
    pickup: null,
    identifiedAt: null,
    createdAt: ts,
    updatedAt: ts,
  }));
}

/** For the explicit "Use a sample song" action on Capture — always routed to the Sample collection. */
export function randomSampleTrack(): TrackInfo {
  const keys = Object.keys(SAMPLE_TRACKS) as TrackKey[];
  return { ...SAMPLE_TRACKS[keys[Math.floor(Math.random() * keys.length)]] };
}
