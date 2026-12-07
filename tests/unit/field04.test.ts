import { describe, expect, it } from "vitest";
import { buildSampleDrops } from "@/fixtures/sampleDrops";
import { albumMapSvg, buildAlbumHtml } from "@/lib/album";
import { themeFor } from "@/lib/appearance";
import { autoCollections, currentSemester, dedupeTracks, isLateNight, recommendDrops, trackKey } from "@/lib/domain/collections";
import { blankTrack, formatDistance, groupByPlace, parseTrackLines } from "@/lib/domain/drops";
import { FIELD_DESKTOP, FIELD_MOBILE, fieldGeometry, layoutField, MARKER, MARKER_BOTTOM, MARKER_TOP, radialT, shortLabel } from "@/lib/domain/fieldLayout";
import { zonedToUtc } from "@/lib/domain/time";
import type { PublicDrop, Soundmark } from "@/lib/domain/types";
import { sampleNearby } from "@/lib/repo/sampleField";
import { musicCardSvg } from "@/lib/shareCard";

const NOW = new Date("2026-11-30T09:00:00Z"); // 18:00 KST

function sm(over: Partial<Soundmark> & { id: string }): Soundmark {
  return {
    collection: "personal", captureSource: "manual", correctedFromRecognition: false, track: blankTrack("Song", "Artist"), memoryTitle: null,
    capturedAt: zonedToUtc(2026, 11, 28, 14, 0).toISOString(), timezone: "Asia/Seoul", location: { lat: 36.369, lng: 127.364, accuracy: 10, source: "device" },
    placeLabel: "KI Café", emotion: "sad", note: null, photoPath: null, pickup: null, identifiedAt: null,
    createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), ...over,
  };
}

describe("appearance", () => {
  it("Auto uses Daylight 06:00–17:59 and Nighttime 18:00–05:59 local time; manual overrides", () => {
    const at = (h: number, m = 0) => new Date(2026, 10, 30, h, m);
    expect(themeFor("auto", at(5, 59))).toBe("night");
    expect(themeFor("auto", at(6, 0))).toBe("day");
    expect(themeFor("auto", at(17, 59))).toBe("day");
    expect(themeFor("auto", at(18, 0))).toBe("night");
    expect(themeFor("day", at(23))).toBe("day");
    expect(themeFor("night", at(12))).toBe("night");
  });
});

describe("Sound Field", () => {
  const drops = sampleNearby({ origin: "sample", lat: 36.3707, lng: 127.3628, radiusM: 1000, since: null, emotion: null, kind: null }, NOW);

  it("groups Drops by place with a defined representative-color rule", () => {
    const groups = groupByPlace(drops);
    const pond = groups.find((g) => g.name.startsWith("Duck Pond"))!;
    expect(pond.drops.length).toBe(2);
    expect(pond.mixed).toBe(true); // sad + romantic
    // songs are counted: the 3-song sad Playlist Drop outweighs the 1-song romantic moment
    expect(pond.mix).toEqual([{ emotion: "sad", count: 3 }, { emotion: "romantic", count: 1 }]);
    expect(pond.dominant).toBe("sad");
    expect(groups.map((g) => g.distanceM)).toEqual([...groups.map((g) => g.distanceM)].sort((a, b) => a - b));
  });

  it("layout is deterministic, keeps markers in the canvas, and radial position follows real distance", () => {
    const groups = groupByPlace(drops);
    const items = groups.map((g) => ({ key: g.key, distanceM: g.distanceM, label: g.name }));
    for (const size of [FIELD_DESKTOP, FIELD_MOBILE]) {
      const a = layoutField(items, 1000, size);
      const b = layoutField([...items].reverse(), 1000, size);
      expect(a).toEqual(b);
      for (const p of a) {
        expect(p.x - p.labelW / 2).toBeGreaterThanOrEqual(0);
        expect(p.x + p.labelW / 2).toBeLessThanOrEqual(size.w);
        expect(p.y).toBeGreaterThan(30);
        expect(p.y + MARKER_BOTTOM).toBeLessThanOrEqual(size.h);
      }
      // closer places sit on inner bands (normalized t never decreases with distance by more than the nudge)
      const g = fieldGeometry(size);
      const r = (p: { x: number; y: number }) => {
        const { rx, ry } = g.radii(1);
        return Math.hypot((p.x - g.cx) / rx, (p.y - g.cy) / ry);
      };
      const sorted = [...a].sort((p, q) => items.find((i) => i.key === p.key)!.distanceM - items.find((i) => i.key === q.key)!.distanceM);
      expect(r(sorted[0])).toBeLessThan(r(sorted[sorted.length - 1]));
    }
  });

  it("markers and their labels don't overlap for the KAIST sample (desktop & phone, 300 m – 3 km)", () => {
    for (const radius of [300, 500, 1000, 3000]) {
      const ds = sampleNearby({ origin: "sample", lat: 36.3707, lng: 127.3628, radiusM: radius, since: null, emotion: null, kind: null }, NOW);
      const items = groupByPlace(ds).map((g) => ({ key: g.key, distanceM: g.distanceM, label: shortLabel(g.name) }));
      for (const size of [FIELD_DESKTOP, FIELD_MOBILE]) {
        const pts = layoutField(items, radius, size);
        const box = (p: (typeof pts)[number]) => ({ x1: p.x - Math.max(MARKER.halo + 4, p.labelW / 2), x2: p.x + Math.max(MARKER.halo + 4, p.labelW / 2), y1: p.y - MARKER_TOP, y2: p.y + MARKER_BOTTOM });
        for (let i = 0; i < pts.length; i++)
          for (let j = i + 1; j < pts.length; j++) {
            const a = box(pts[i]);
            const b = box(pts[j]);
            const hit = a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
            expect(hit, `${radius} m ${size.w}w: ${pts[i].key} × ${pts[j].key}`).toBe(false);
          }
      }
    }
  });

  it("radial scale is monotonic and never pulls a marker inward", () => {
    expect(radialT(0, 1000)).toBe(0);
    expect(radialT(250, 1000)).toBe(0.5);
    expect(radialT(5000, 1000)).toBe(1);
    const items = [{ key: "a", distanceM: 100, label: "A" }, { key: "b", distanceM: 900, label: "B" }];
    for (const p of layoutField(items, 1000, FIELD_DESKTOP)) expect(p.t).toBeGreaterThanOrEqual(radialT(items.find((i) => i.key === p.key)!.distanceM, 1000));
    expect(shortLabel("Duck Pond · KAIST")).toBe("Duck Pond");
  });

  it("filters sample Drops by real distance, feeling, kind and time", () => {
    expect(sampleNearby({ origin: "sample", lat: 36.3707, lng: 127.3628, radiusM: 300, since: null, emotion: null, kind: null }, NOW).every((d) => d.distanceM! <= 300)).toBe(true);
    expect(sampleNearby({ origin: "sample", lat: 35.1, lng: 129.0, radiusM: 3000, since: null, emotion: null, kind: null }, NOW)).toEqual([]); // Busan: empty, not fabricated
    expect(sampleNearby({ origin: "sample", lat: 36.3707, lng: 127.3628, radiusM: 3000, since: null, emotion: "sad", kind: "playlist" }, NOW).every((d) => d.emotion === "sad" && d.kind === "playlist")).toBe(true);
    const today = sampleNearby({ origin: "sample", lat: 36.3707, lng: 127.3628, radiusM: 3000, since: new Date(NOW.getTime() - 86_400_000).toISOString(), emotion: null, kind: null }, NOW);
    expect(today.length).toBeGreaterThan(0);
    expect(today.length).toBeLessThan(drops.length);
  });

  it("formats distances", () => {
    expect(formatDistance(120)).toBe("120 m");
    expect(formatDistance(1500)).toBe("1.5 km");
  });
});

describe("collections & recommendations", () => {
  it("dedupes identical tracks (provider id first) but keeps every memory", () => {
    const a = sm({ id: "a", track: { ...blankTrack("Holocene", "Bon Iver"), isrc: "USX1" } });
    const b = sm({ id: "b", track: { ...blankTrack("holocene ", "bon iver"), isrc: "USX1" } });
    const c = sm({ id: "c", track: blankTrack("Holocene", "Bon Iver") });
    const d = sm({ id: "d", track: blankTrack("Holocene.", "Bon  Iver") });
    const out = dedupeTracks([a, b, c, d]);
    expect(out).toHaveLength(2); // isrc group + metadata group
    expect(out.reduce((n, e) => n + e.memories.length, 0)).toBe(4);
    expect(trackKey(c.track!)).toBe(trackKey(d.track!));
  });

  it("builds rule-based collections from real dates", () => {
    const ms = [
      sm({ id: "w", capturedAt: zonedToUtc(2026, 11, 27, 23, 30).toISOString(), emotion: "nostalgic" }),
      sm({ id: "o", capturedAt: zonedToUtc(2026, 10, 1, 9, 0).toISOString() }),
      sm({ id: "p", captureSource: "pickup", location: null, pickup: { pickupId: "x", dropId: "d", sampleRef: null, dropTitle: "T", placeName: "Pond", placeLat: 1, placeLng: 1, alias: null, context: "heard_here", droppedAt: null } }),
      sm({ id: "u", track: null, captureSource: "later" }),
    ];
    const cols = autoCollections(ms, NOW);
    const get = (id: string) => cols.find((c) => c.id === id)!;
    expect(get("week").memories.map((m) => m.id).sort()).toEqual(["p", "u", "w"]);
    expect(get("journey").memories.map((m) => m.id)).not.toContain("u");
    expect(get("found").memories.map((m) => m.id)).toEqual(["p"]);
    expect(get("late_night").memories.map((m) => m.id)).toEqual(["w"]);
    expect(get("semester").title).toContain("Fall 2026");
    expect(isLateNight(ms[0])).toBe(true);
    expect(currentSemester(new Date("2026-04-02T00:00:00Z")).label).toBe("Spring 2026");
  });

  it("recommends uncollected public Drops with stated reasons", () => {
    const drops = buildSampleDrops(NOW).map((d) => ({ ...d, distanceM: 100 })) as PublicDrop[];
    const mine = [sm({ id: "m", emotion: "sad", track: blankTrack("Anchor", "Novo Amor") })];
    const recs = recommendDrops(drops, mine, NOW, 3);
    expect(recs.length).toBe(3);
    expect(recs[0].reasons.join(" ")).toMatch(/Sad|Near|songs you don't have/);
    const collected = [...mine, sm({ id: "x", pickup: { pickupId: null, dropId: null, sampleRef: recs[0].drop.id, dropTitle: null, placeName: null, placeLat: null, placeLng: null, alias: null, context: null, droppedAt: null } })];
    expect(recommendDrops(drops, collected, NOW, 5).map((r) => r.drop.id)).not.toContain(recs[0].drop.id);
  });

  it("parses manual playlist lines", () => {
    expect(parseTrackLines("Holocene — Bon Iver\nBloom - The Paper Kites\nbad line\n")).toHaveLength(2);
  });
});

describe("Memory Album & Music Card", () => {
  it("exports only the selected memories, escaped, with timeline, map and tracklist", () => {
    const a = sm({ id: "a", memoryTitle: "Rain <b>at</b> the café", note: "I want to keep this", track: blankTrack("Holocene", "Bon Iver") });
    const html = buildAlbumHtml({ title: "My Fall", subtitle: "KAIST", coverVariant: 1, memories: [a], photos: { a: "data:image/jpeg;base64,AAAA" }, generatedAt: NOW });
    expect(html).toContain("My Fall");
    expect(html).toContain("Rain &lt;b&gt;at&lt;/b&gt; the café");
    expect(html).toContain("data:image/jpeg;base64,AAAA");
    expect(html).toContain("Search on Spotify");
    expect(html).not.toContain("NOT SELECTED");
    expect(albumMapSvg([a])).toContain("<circle");
  });

  it("leaves private notes out unless chosen; the tracklist is numbered, filterable and keeps listen links", () => {
    const a = sm({ id: "a", emotion: "calm", note: "only for me", track: blankTrack("Holocene", "Bon Iver") });
    const b = sm({ id: "b", emotion: "happy", note: null, track: blankTrack("Ditto", "NewJeans"), capturedAt: zonedToUtc(2026, 11, 29, 9, 0).toISOString() });
    const base = { title: "T", subtitle: "", memories: [a, b], photos: {}, generatedAt: NOW };
    const off = buildAlbumHtml(base);
    expect(off).not.toContain("only for me");
    expect(off).toContain("Private notes and photos were left out");
    expect(buildAlbumHtml({ ...base, includeNotes: true })).toContain("only for me");
    expect(off).toMatch(/<li class="track" data-k="calm"[\s\S]*<span class="num">01<\/span>/);
    expect(off).toContain('class="seg" data-k="happy"');
    expect(off).toContain("Search on Spotify");
    expect(off).toMatch(/linear-gradient\(180deg, #[0-9A-Fa-f]{6} 0%/); // mood thumbnail from the palette
    const withCover = buildAlbumHtml({ ...base, art: { cover: "data:image/png;base64,CCCC", theme: "night" } });
    expect(withCover).toContain('class="cover" src="data:image/png;base64,CCCC"');
  });

  it("public Music Card never contains private fields", () => {
    const d: PublicDrop = { ...buildSampleDrops(NOW)[0], message: "public message" };
    const svg = musicCardSvg(d, "night", "https://example.app/drop/x");
    expect(svg).toContain("public message");
    expect(svg).toContain("#241C17");
    expect(svg).not.toMatch(/36\.36\d{3,}/); // no precise coordinates
  });
});

describe("share card featured tracks", () => {
  it("picks up to five songs, round-robin across feelings, newest first, without repeats", async () => {
    const { featuredTracks } = await import("@/lib/album");
    const at = (d: number) => zonedToUtc(2026, 11, d, 12, 0).toISOString();
    const ms = [
      sm({ id: "1", emotion: "calm", track: blankTrack("A", "x"), capturedAt: at(1) }),
      sm({ id: "2", emotion: "calm", track: blankTrack("B", "x"), capturedAt: at(5) }),
      sm({ id: "3", emotion: "happy", track: blankTrack("C", "x"), capturedAt: at(3) }),
      sm({ id: "4", emotion: "happy", track: blankTrack("C", "x"), capturedAt: at(2) }), // same song again
      sm({ id: "5", emotion: "sad", track: blankTrack("D", "x"), capturedAt: at(4) }),
      sm({ id: "6", emotion: "calm", track: blankTrack("E", "x"), capturedAt: at(6) }),
      sm({ id: "7", emotion: "sad", track: blankTrack("F", "x"), capturedAt: at(7) }),
      sm({ id: "8", track: null, capturedAt: at(8) }), // unidentified moments are not "tracks"
    ];
    const out = featuredTracks(ms, ["calm", "happy", "sad"]);
    expect(out.map((t) => t.title)).toEqual(["E", "C", "F", "B", "D"]);
    expect(out[0]).toMatchObject({ key: "calm", place: "KI Café" });
    expect(featuredTracks(ms, ["calm"], 3)).toHaveLength(3);
  });
});
