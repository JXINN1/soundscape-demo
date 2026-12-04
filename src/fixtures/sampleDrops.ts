import { blankTrack } from "@/lib/domain/drops";
import type { DropContext, DropKind, Emotion, PublicDrop, PublicPlace } from "@/lib/domain/types";

/**
 * LEGACY (research tools only since the KAIST Shared Field upgrade). Clearly labeled SAMPLE Drops by fictional listeners (shown only in the Sample collection, never mixed with
 * real community activity). Songs are real, well-known tracks, so listening actions are honest *search* links;
 * no exact track URLs are invented. Times are relative to now so the filters stay meaningful.
 */

/** Frozen pre-upgrade venue positions for the legacy fictional fixtures (the live catalog has since been corrected). */
const LEGACY_VENUES: Record<string, { name: string; lat: number; lng: number }> = {
  "kaist-duck-pond": { name: "Duck Pond · KAIST", lat: 36.3689, lng: 127.3639 },
  "kaist-library": { name: "Main Library · KAIST", lat: 36.3697, lng: 127.3622 },
  "kaist-student-center": { name: "Student Center · KAIST", lat: 36.3735, lng: 127.36 },
  "kaist-outdoor-theater": { name: "Outdoor Theater · KAIST", lat: 36.3709, lng: 127.3655 },
  "kaist-cafe-street": { name: "Campus cafés · KAIST", lat: 36.3727, lng: 127.3624 },
};

function catalog(key: string): PublicPlace {
  const p = LEGACY_VENUES[key];
  return { id: `sample-place-${key}`, catalogKey: null, name: p.name, lat: p.lat, lng: p.lng, kind: "sample", approximate: true };
}

const SEONGSU = {
  coffee: { id: "sample-place-seongsu-cafe", catalogKey: null, name: "Café street · Seongsu", lat: 37.5447, lng: 127.056, kind: "sample", approximate: true },
  forest: { id: "sample-place-seoul-forest", catalogKey: null, name: "Seoul Forest", lat: 37.5444, lng: 127.0374, kind: "sample", approximate: true },
  gallery: { id: "sample-place-seongsu-gallery", catalogKey: null, name: "Gallery street · Seongsu", lat: 37.547, lng: 127.059, kind: "sample", approximate: true },
} satisfies Record<string, PublicPlace>;

interface Row {
  id: string;
  place: PublicPlace;
  title: string;
  emotion: Emotion | null;
  kind: DropKind;
  context: DropContext;
  alias: string;
  message: string;
  tracks: [string, string][];
  hoursAgo: number;
}

const ROWS: Row[] = [
  { id: "sample-drop-p1", place: catalog("kaist-duck-pond"), title: "For a quiet walk", emotion: "sad", kind: "playlist", context: "for_this_spot", alias: "Mina",
    message: "For anyone who needs five minutes away from studying. These are the songs I take around the pond.",
    tracks: [["Anchor", "Novo Amor"], ["Bloom", "The Paper Kites"], ["Holocene", "Bon Iver"]], hoursAgo: 4 },
  { id: "sample-drop-p2", place: catalog("kaist-cafe-street"), title: "An afternoon to remember", emotion: "nostalgic", kind: "moment", context: "heard_here", alias: "Joon",
    message: "The sun came through the café window just as this song started.", tracks: [["From The Start", "Laufey"]], hoursAgo: 7 },
  { id: "sample-drop-p3", place: catalog("kaist-student-center"), title: "Between classes", emotion: "happy", kind: "playlist", context: "for_this_spot", alias: "Soo",
    message: "A small reset before the next lecture.", tracks: [["Sunday Morning", "Maroon 5"], ["Every Summertime", "NIKI"], ["Sunflower", "Rex Orange County"]], hoursAgo: 10 },
  { id: "sample-drop-p4", place: catalog("kaist-library"), title: "Late-night focus", emotion: "nostalgic", kind: "playlist", context: "for_this_spot", alias: "Haru",
    message: "For the people still working when campus goes quiet.", tracks: [["A Walk", "Tycho"], ["Weightless", "Marconi Union"], ["Nuvole Bianche", "Ludovico Einaudi"]], hoursAgo: 48 },
  { id: "sample-drop-p5", place: catalog("kaist-outdoor-theater"), title: "The last song of the evening", emotion: "excited", kind: "moment", context: "heard_here", alias: "Eli",
    message: "A song from a student performance that stayed with me.", tracks: [["Viva La Vida", "Coldplay"]], hoursAgo: 96 },
  { id: "sample-drop-p7", place: catalog("kaist-duck-pond"), title: "Last light by the water", emotion: "romantic", kind: "moment", context: "remember_this_moment", alias: "Jin",
    message: "The semester is almost over. I want to keep this afternoon.", tracks: [["Space Song", "Beach House"]], hoursAgo: 72 },
  { id: "sample-drop-p8", place: catalog("kaist-cafe-street"), title: "A little coffee break", emotion: "happy", kind: "moment", context: "for_this_spot", alias: "Nari",
    message: "Take your time. The next thing can wait.", tracks: [["Best Part", "Daniel Caesar"]], hoursAgo: 120 },
  { id: "sample-drop-p9", place: catalog("kaist-outdoor-theater"), title: "Someone was busking", emotion: null, kind: "moment", context: "heard_here", alias: "Kai",
    message: "I never found out what this song was. Maybe you know it?", tracks: [], hoursAgo: 30 },
  { id: "sample-drop-s1", place: SEONGSU.coffee, title: "Coffee and slow mornings", emotion: "happy", kind: "playlist", context: "for_this_spot", alias: "Yun",
    message: "Three songs for wandering between cafés.", tracks: [["Show Me How", "Men I Trust"], ["From The Start", "Laufey"], ["Pink + White", "Frank Ocean"]], hoursAgo: 12 },
  { id: "sample-drop-s2", place: SEONGSU.forest, title: "A city that feels quiet", emotion: "nostalgic", kind: "moment", context: "for_this_spot", alias: "Min",
    message: "The trees made the city feel far away for a moment.", tracks: [["Holocene", "Bon Iver"]], hoursAgo: 50 },
  { id: "sample-drop-s3", place: SEONGSU.gallery, title: "Something new", emotion: "happy", kind: "moment", context: "heard_here", alias: "Jae",
    message: "A song I found on a weekend walk.", tracks: [["Every Summertime", "NIKI"]], hoursAgo: 75 },
];

export function buildSampleDrops(now: Date = new Date()): PublicDrop[] {
  return ROWS.map((r) => ({
    id: r.id,
    kind: r.kind,
    title: r.title,
    context: r.context,
    message: r.message,
    emotion: r.emotion,
    alias: r.alias,
    photoPath: null,
    status: "published",
    createdAt: new Date(now.getTime() - r.hoursAgo * 3_600_000).toISOString(),
    withdrawnAt: null,
    isOwn: false,
    place: r.place,
    items: r.tracks.map(([t, a], position) => ({ ...blankTrack(t, a), position })),
    origin: "sample",
    // legacy fictional fixtures: never part of the shared field
    contentSource: "community",
    seedKey: null,
    editorialOrder: null,
    tags: [],
    contributorId: null,
    fieldKey: null,
    inField: false,
  }));
}
