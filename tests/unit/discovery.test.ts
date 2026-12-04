/**
 * Discovery helpers and the demo repository's field semantics (same contract as the live database).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { issueVisitor, seoulDay, verifyVisitor } from "@/lib/activity/visitor";
import { migratePrefs } from "@/components/AppProvider";
import { entriesOf, savedPositions } from "@/lib/discovery/entries";
import { normalizeText, searchEntries } from "@/lib/discovery/search";
import { metaKey, TrackIdentity } from "@/lib/discovery/trackIdentity";
import { blankTrack } from "@/lib/domain/drops";
import type { PublicDrop, PublishDropRequest } from "@/lib/domain/types";
import { KAIST_SEED_DROPS } from "@/lib/fields/kaistSeed.generated";
import { DemoRepository, upgradeDemoState, type KeyValueStorage } from "@/lib/repo/demoRepo";
import { createDb, type TestDb } from "./helpers/pg";

class Mem implements KeyValueStorage {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}
const photos = { put: async () => undefined, delete: async () => undefined, url: async () => null };

describe("canonical track identity (TypeScript ↔ SQL)", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createDb();
  }, 60_000);
  afterAll(async () => {
    await t?.db.close();
  });

  const CASES = [
    { spotifyId: "3P3UA61WRQqwCXaoFOTENd", isrc: null, appleMusicId: null, title: "Through the Night", artist: "IU" }, // seed
    { spotifyId: "3P3UA61WRQqwCXaoFOTENd", isrc: "kra381700001", appleMusicId: null, title: "밤편지", artist: "아이유" }, // AudD
    { spotifyId: null, isrc: "KRA381700001", appleMusicId: "1234", title: "x", artist: "y" }, // ISRC only (+ apple)
    { spotifyId: null, isrc: null, appleMusicId: "1234", title: "z", artist: "w" }, // apple only
    { spotifyId: "OTHERspotifyID00000000", isrc: null, appleMusicId: null, title: "Through the Night", artist: "IU" }, // different recording
    { spotifyId: null, isrc: null, appleMusicId: null, title: "  through   THE night ", artist: "iu" }, // manual, no ids
    { spotifyId: null, isrc: null, appleMusicId: null, title: "Unknown", artist: "Band" },
  ];

  it("a Spotify-only seed and an AudD match with the same Spotify ID + ISRC share one key; distinct IDs never merge", async () => {
    const id = new TrackIdentity();
    const ts = CASES.map((c) => id.resolve(c));
    expect(ts[0]).toBe("sp:3P3UA61WRQqwCXaoFOTENd");
    expect(ts[1]).toBe(ts[0]);
    expect(ts[2]).toBe(ts[0]); // reached through the ISRC registered by the AudD item
    expect(ts[3]).toBe(ts[0]); // reached through the Apple id registered by item 3
    expect(ts[4]).toBe("sp:OTHERspotifyID00000000"); // same title/artist, different provider id → NOT merged
    expect(ts[5]).toBe(ts[0]); // documented fallback: an ID-less item joins the first identified recording with the same normalised title|artist
    expect(ts[6]).toBe(metaKey("Unknown", "Band"));
    const sql: string[] = [];
    for (const c of CASES) sql.push(await t.rpc<string>(`select public._resolve_track_key($1, $2, $3, $4, $5) as r`, [c.spotifyId, c.isrc, c.appleMusicId, c.title, c.artist]));
    expect(sql).toEqual(ts);
  });
});

describe("registered-content search", () => {
  const drops = () => {
    const repo = new DemoRepository(new Mem(), photos);
    return repo.fieldDrops({ fieldKey: "kaist", emotion: null, kind: null });
  };

  it("normalises Unicode, case and whitespace", () => {
    expect(normalizeText("  ＨＥＬＬＯ   Wörld　밤편지 ")).toBe("hello world 밤편지");
  });

  it("finds by Korean/English song, artist, place alias, building code, public note and mood alias", async () => {
    const es = entriesOf(await drops());
    const titles = (q: string) => searchEntries(es, q).map((h) => h.entry.item?.title);
    expect(titles("밤편지")[0]).toBe("Through the Night"); // curated public tag
    expect(titles("아이유")).toContain("Through the Night");
    expect(titles("spring day")[0]).toBe("Spring Day");
    expect(titles("오리연못")).toHaveLength(6); // place nameKo → the 6 Duck Pond picks
    expect(titles("차분").length).toBe(8); // Calm mood alias → the 8 Calm picks
    expect(titles("E9")).toHaveLength(5); // building code
    expect(titles("그리움").length).toBe(10); // mood alias → nostalgic
    expect(searchEntries(es, "slow loop")[0].excerpt).toMatch(/slow loop/); // public note match carries its excerpt
    expect(titles("nostalgic pond")).toEqual(expect.arrayContaining(["Spring Day", "Holocene"]));
    expect(titles("no such song anywhere")).toEqual([]);
  });
});

describe("demo repository — one field, one personal Archive", () => {
  const req = (over: Partial<PublishDropRequest> = {}): PublishDropRequest => ({
    requestId: `drop-${Math.random().toString(36).slice(2)}`, kind: "playlist", title: "My walk", context: "heard_here", message: "words", emotion: "happy",
    alias: "Mina", place: { catalogKey: null, name: "Bench", lat: 36.3712, lng: 127.3649 },
    items: [blankTrack("A", "1"), blankTrack("B", "2"), blankTrack("C", "3")], sourceSoundmarkId: null, photo: null, ...over,
  });

  it("inventory = 55 curated picks at 10 hubs, all time, fixed ids/dates (no 'just now', no 7-day expiry)", async () => {
    let now = new Date("2026-12-03T10:00:00Z");
    const r = new DemoRepository(new Mem(), photos, () => now);
    const a = await r.fieldDrops({ fieldKey: "kaist", emotion: null, kind: null });
    expect(a).toHaveLength(55);
    expect(new Set(a.map((d) => d.place.id)).size).toBe(10);
    expect(a.every((d) => d.contentSource === "curated" && !d.isOwn && d.inField)).toBe(true);
    now = new Date("2027-01-15T10:00:00Z"); // weeks later
    const b = await r.fieldDrops({ fieldKey: "kaist", emotion: null, kind: null });
    expect(b.map((d) => [d.id, d.createdAt])).toEqual(a.map((d) => [d.id, d.createdAt]));
    expect(new Set(b.map((d) => d.id))).toEqual(new Set(KAIST_SEED_DROPS.map((s) => s.id)));
    expect((await r.listSoundmarks("personal")).length).toBe(0); // no fictional memories seeded on first use
  });

  it("curated + community at a hub share one place; outside-field publication refused; private save unaffected", async () => {
    const r = new DemoRepository(new Mem(), photos);
    const { drop } = await r.publishDrop(req({ kind: "moment", items: [blankTrack("X", "Y")], place: { catalogKey: "kaist-duck-pond", name: "Duck Pond", lat: 0, lng: 0 } }));
    const pond = (await r.fieldDrops({ fieldKey: "kaist", emotion: null, kind: null })).filter((d) => d.place.catalogKey === "kaist-duck-pond");
    expect(new Set(pond.map((d) => d.place.id))).toEqual(new Set([drop.place.id]));
    expect(drop.place.lat).toBe(36.36806); // server-owned hub coordinates, not the client's
    const m = await r.createSoundmark({
      clientRequestId: "far-1", collection: "personal", captureSource: "manual", correctedFromRecognition: false, track: blankTrack("S", "A"),
      memoryTitle: null, capturedAt: new Date().toISOString(), timezone: "Asia/Seoul", location: { lat: 48.8566, lng: 2.3522, accuracy: null, source: "manual_pin" },
      placeLabel: "Paris", emotion: null, note: "private",
    }, "demo");
    await expect(r.publishDrop(req({ place: { catalogKey: null, name: "Paris", lat: 48.8566, lng: 2.3522 }, sourceSoundmarkId: m.id }))).rejects.toThrow(/inside the KAIST Shared Field/);
    expect((await r.listSoundmarks("personal")).map((x) => x.id)).toContain(m.id);
  });

  it("per-item pickup into the personal Archive: idempotent, partial playlists, restore without a new fact", async () => {
    const r = new DemoRepository(new Mem(), photos);
    const seed = (await r.getDrop(KAIST_SEED_DROPS[0].id))!;
    const a = await r.pickUpDrop({ requestId: "r1", drop: seed, positions: [0], emotion: null, reflection: null });
    expect([a.status, a.collection, a.created]).toEqual(["created", "personal", [0]]);
    const b = await r.pickUpDrop({ requestId: "r2", drop: seed, positions: [0], emotion: null, reflection: null });
    expect([b.status, b.existing, b.soundmarkIds]).toEqual(["existing", [0], a.soundmarkIds]);
    const saved = await r.listSoundmarks("personal");
    expect(saved).toHaveLength(1);
    expect(saved[0].pickup).toMatchObject({ dropId: seed.id, position: 0, contentSource: "curated", placeName: seed.place.name });
    expect(saved[0].location).toBeNull();
    const { drop: pl } = await r.publishDrop(req());
    await r.pickUpDrop({ requestId: "r3", drop: pl, positions: [1], emotion: null, reflection: null });
    expect([...savedPositions(pl, await r.listSoundmarks("personal"))]).toEqual([1]); // not "everything" (.some bug fixed)
    const rest = await r.pickUpDrop({ requestId: "r4", drop: pl, positions: [0, 1, 2], emotion: null, reflection: null });
    expect([rest.created, rest.existing]).toEqual([[0, 2], [1]]);
    const before = await r.fieldCharts({ fieldKey: "kaist", place: null, window: "30d" });
    await r.deleteSoundmark(a.soundmarkIds[0]);
    const again = await r.pickUpDrop({ requestId: "r5", drop: seed, positions: [0], emotion: null, reflection: null });
    expect([again.created, again.restored]).toEqual([[], [0]]);
    const after = await r.fieldCharts({ fieldKey: "kaist", place: null, window: "30d" });
    expect(after.mostPickedUp).toEqual(before.mostPickedUp); // re-saving never inflates the chart
    // own-Drop pickups are self-pickups → never in charts; the curated pick counts once (this browser's activity)
    expect(after.mostPickedUp.map((x) => [x.item.dropId, x.value])).toEqual([[seed.id, 1]]);
  });

  it("zero activity: no ranked rows; curated mood mix; plays need a real event and are deduplicated per day", async () => {
    const now = new Date("2026-12-03T10:00:00Z");
    const r = new DemoRepository(new Mem(), photos, () => now);
    const c = await r.fieldCharts({ fieldKey: "kaist", place: null, window: "30d" });
    expect([c.trending, c.mostPickedUp, c.mostDropped, c.mostPlayed, c.mostOpened, c.contributors.ranked]).toEqual([[], [], [], [], [], []]);
    expect(c.topFeeling).toMatchObject({ basis: "curated", drops: 55, untagged: 0 });
    const id = KAIST_SEED_DROPS[3].id;
    expect(await r.recordActivity({ kind: "play_start", dropId: id, position: 0 })).toEqual({ recorded: true, reason: null });
    expect(await r.recordActivity({ kind: "play_start", dropId: id, position: 0 })).toEqual({ recorded: false, reason: "duplicate" });
    expect(await r.recordActivity({ kind: "play_start", dropId: id, position: 3 })).toEqual({ recorded: false, reason: "invalid_positions" });
    const p = await r.fieldCharts({ fieldKey: "kaist", place: "kaist-duck-pond", window: "7d" });
    expect(p.mostPlayed.map((x) => [x.item.dropId, x.value])).toEqual([[id, 1]]);
  });

  it("upgrades v2 demo data: memories/Drops kept, pickups become per-item facts, legacy sample untouched", () => {
    const pl: Partial<PublicDrop> & Record<string, unknown> = {
      id: "d1", kind: "playlist", title: "T", context: "heard_here", message: null, emotion: "calm" as never, alias: null, photoPath: null, status: "published",
      createdAt: "2026-11-01T00:00:00Z", withdrawnAt: null, requestId: "q", sourceSoundmarkId: null, reports: 0,
      place: { id: "catalog-kaist-outdoor-theater", catalogKey: "kaist-outdoor-theater", name: "Outdoor Theater · KAIST", lat: 36.3709, lng: 127.3655, kind: "catalog", approximate: true },
      items: [{ ...blankTrack("A", "1"), position: 0 }, { ...blankTrack("B", "2"), position: 1 }, { ...blankTrack("C", "3"), position: 2 }],
    };
    const sm = (id: string, title: string, created: string) => ({
      id, collection: "personal", captureSource: "pickup", correctedFromRecognition: false, track: blankTrack(title, String(" 123".indexOf(title) || 1)),
      memoryTitle: null, capturedAt: created, timezone: "Asia/Seoul", location: null, placeLabel: null, emotion: null, note: null, photoPath: null,
      pickup: { pickupId: "p", dropId: "d1", sampleRef: null, dropTitle: "T", placeName: "Outdoor Theater · KAIST", placeLat: 36.3709, placeLng: 127.3655, alias: null, context: "heard_here", droppedAt: null },
      identifiedAt: null, createdAt: created, updatedAt: created,
    });
    const v2 = {
      version: 2, userId: "demo-u", soundmarks: [{ ...sm("m1", "A", "2026-11-02T00:00:00Z"), track: blankTrack("A", "1") }, { ...sm("m2", "A", "2026-11-03T00:00:00Z"), track: blankTrack("A", "1") },
        { ...sm("s1", "Z", "2026-11-02T00:00:00Z"), collection: "sample", captureSource: "sample", pickup: null }],
      playlists: [], usage: {}, saveKeys: {}, drops: [pl], pickups: {}, reported: [], events: [], sampleSeeded: true,
    };
    const v3 = upgradeDemoState(v2)!;
    expect(v3.version).toBe(3);
    expect(v3.soundmarks.map((m) => m.id)).toEqual(["m1", "m2", "s1"]); // historical duplicate kept; sample kept
    expect(Object.keys(v3.pickupFacts)).toEqual(["d1:0"]);
    expect(v3.pickupFacts["d1:0"].soundmarkId).toBe("m1"); // earliest wins
    expect(v3.drops[0].place.lng).toBe(127.3655); // stored history is not rewritten
  });

  it("presents a corrected hub position without rewriting the stored Drop", async () => {
    const store = new Mem();
    store.setItem("soundscape.demo.v2", JSON.stringify({
      version: 2, userId: "demo-u", soundmarks: [], playlists: [], usage: {}, saveKeys: {}, reported: [], events: [], sampleSeeded: false, pickups: {},
      drops: [{ id: "d1", kind: "moment", title: "T", context: "heard_here", message: null, emotion: null, alias: null, photoPath: null, status: "published",
        createdAt: "2026-11-01T00:00:00Z", withdrawnAt: null, requestId: "q", sourceSoundmarkId: null, reports: 0, items: [],
        place: { id: "catalog-kaist-outdoor-theater", catalogKey: "kaist-outdoor-theater", name: "Outdoor Theater · KAIST", lat: 36.3709, lng: 127.3655, kind: "catalog", approximate: true } }],
    }));
    const r = new DemoRepository(store, photos);
    const d = (await r.getDrop("d1"))!;
    expect([d.place.lat, d.place.lng, d.place.name]).toEqual([36.37077, 127.35796, "Outdoor Theater (W9) · KAIST"]);
    expect(JSON.parse(store.getItem("soundscape.demo.v2")!).drops[0].place.lng).toBe(127.3655);
  });
});

describe("preferences and visitor ids", () => {
  it("migrates obsolete preferences once without touching data", () => {
    const s = new Mem();
    s.setItem("soundscape.collection", "sample");
    s.setItem("soundscape.explorePrefs", "{}");
    s.setItem("soundscape.demo.v2", "DATA");
    migratePrefs(s);
    expect(s.getItem("soundscape.collection")).toBeNull();
    expect(s.getItem("soundscape.explorePrefs")).toBeNull();
    expect(s.getItem("soundscape.demo.v2")).toBe("DATA");
    expect(s.getItem("soundscape.prefsVersion")).toBe("3");
  });

  it("visitor cookie is signed, random and valid for one Seoul calendar day only", () => {
    const secret = "k".repeat(40);
    const now = new Date("2026-12-03T14:59:00Z"); // 23:59 in Seoul
    const v = issueVisitor(secret, now);
    expect(verifyVisitor(secret, v.value, now)).toBe(v.id);
    expect(v.maxAge).toBeLessThanOrEqual(60);
    expect(verifyVisitor(secret, v.value, new Date("2026-12-03T15:01:00Z"))).toBeNull(); // next Seoul day
    expect(verifyVisitor("x".repeat(40), v.value, now)).toBeNull();
    expect(verifyVisitor(secret, v.value.replace(/.$/, (c) => (c === "A" ? "B" : "A")), now)).toBeNull();
    expect(issueVisitor(secret, now).id).not.toBe(v.id);
    expect(seoulDay(new Date("2026-12-03T15:00:00Z"))).toBe("2026-12-04");
  });
});
