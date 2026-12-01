import { describe, expect, it } from "vitest";
import { buildSampleSoundmarks } from "@/fixtures/sampleSoundmarks";
import { applyCreate, usageFor, type PlaylistStore } from "@/lib/domain/allowance";
import { applyMapFilter, EMPTY_MAP_FILTER } from "@/lib/domain/mapFilter";
import {
  buildTitle, emptyCriteria, matchesCriteria, relaxSuggestions, selectMatches, validatePreset, whyIncluded,
} from "@/lib/domain/matching";
import { daypartOf, monthKey, zonedToUtc } from "@/lib/domain/time";
import type { CreatePlaylistRequest, PlaylistCriteria, Soundmark } from "@/lib/domain/types";
import { clusterPoints, clusterTone } from "@/lib/map/cluster";

const NOW = new Date("2026-10-21T13:00:00Z"); // 22:00 in Seoul
const sample = buildSampleSoundmarks(NOW);

function sm(over: Partial<Soundmark> & { id: string }): Soundmark {
  return {
    collection: "personal",
    captureSource: "manual",
    correctedFromRecognition: false,
    track: {
      title: "Song", artist: "Artist", album: null, releaseDate: null, artworkUrl: null, songLink: null,
      spotifyUrl: null, appleMusicUrl: null, spotifyId: null, appleMusicId: null, isrc: null,
    },
    capturedAt: zonedToUtc(2026, 10, 10, 19, 0).toISOString(),
    timezone: "Asia/Seoul",
    location: { lat: 37.5446, lng: 127.0557, accuracy: 20, source: "device" },
    placeLabel: "Seongsu, Seoul",
    emotion: "sad",
    note: null,
    memoryTitle: null,
    photoPath: null,
    pickup: null,
    identifiedAt: null,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...over,
  };
}

const crit = (c: Partial<PlaylistCriteria>): PlaylistCriteria => ({ ...emptyCriteria(), ...c });

describe("time (Asia/Seoul)", () => {
  it("uses study timezone for month and daypart boundaries", () => {
    // 2026-10-31 15:30 UTC = 2026-11-01 00:30 KST → November, night
    expect(monthKey("2026-10-31T15:30:00Z")).toBe("2026-11");
    expect(daypartOf("2026-10-31T15:30:00Z")).toBe("night");
    expect(daypartOf(zonedToUtc(2026, 10, 1, 18, 0).toISOString())).toBe("evening");
    expect(daypartOf(zonedToUtc(2026, 10, 1, 17, 59).toISOString())).toBe("afternoon");
    expect(daypartOf(zonedToUtc(2026, 10, 1, 23, 59).toISOString())).toBe("evening");
    expect(daypartOf(zonedToUtc(2026, 10, 1, 4, 59).toISOString())).toBe("night");
    expect(daypartOf(zonedToUtc(2026, 10, 1, 5, 0).toISOString())).toBe("morning");
  });
});

describe("matching", () => {
  it("ANDs across dimensions and ORs within emotions", () => {
    const a = sm({ id: "a", emotion: "romantic" });
    const b = sm({ id: "b", emotion: "sad" });
    const c = sm({ id: "c", emotion: "happy" });
    const d = sm({ id: "d", emotion: "sad", placeLabel: "Hongdae, Seoul" });
    const r = selectMatches([a, b, c, d], crit({ emotions: ["romantic", "sad"], place: { kind: "label", label: "seongsu, seoul " } }));
    expect(r.map((m) => m.id)).toEqual(["a", "b"]);
  });

  it("includes untagged memories only when no feeling is selected", () => {
    const tagged = sm({ id: "t", emotion: "sad" });
    const untagged = sm({ id: "u", emotion: null });
    expect(selectMatches([tagged, untagged], crit({})).map((m) => m.id).sort()).toEqual(["t", "u"]);
    expect(selectMatches([tagged, untagged], crit({ emotions: ["sad"] })).map((m) => m.id)).toEqual(["t"]);
  });

  it("keyword is case-insensitive literal and requires a note", () => {
    const a = sm({ id: "a", note: "It was RAINING hard" });
    const b = sm({ id: "b", note: null });
    const c = sm({ id: "c", note: "brain freeze" }); // literal substring still matches "rain"
    const d = sm({ id: "d", note: "sunny" });
    expect(selectMatches([a, b, c, d], crit({ keyword: "Rain" })).map((m) => m.id)).toEqual(["a", "c"]);
  });

  it("radius filter never matches memories without coordinates", () => {
    const near = sm({ id: "near" });
    const unplaced = sm({ id: "un", location: null, placeLabel: "Seongsu, Seoul" });
    const far = sm({ id: "far", location: { lat: 37.4979, lng: 127.0276, accuracy: 10, source: "device" } });
    const r = selectMatches([near, unplaced, far], crit({ place: { kind: "radius", lat: 37.5446, lng: 127.0557, radiusM: 1000, anchorLabel: "Seongsu" } }));
    expect(r.map((m) => m.id)).toEqual(["near"]);
  });

  it("date range is inclusive in the study timezone", () => {
    const first = sm({ id: "1", capturedAt: zonedToUtc(2026, 10, 1, 0, 5).toISOString() });
    const last = sm({ id: "2", capturedAt: zonedToUtc(2026, 10, 31, 23, 55).toISOString() });
    const out = sm({ id: "3", capturedAt: zonedToUtc(2026, 11, 1, 0, 1).toISOString() });
    const r = selectMatches([first, last, out], crit({ time: { kind: "range", from: "2026-10-01", to: "2026-10-31" } }));
    expect(r.map((m) => m.id)).toEqual(["1", "2"]);
  });

  it("keeps repeated occurrences of the same song as separate memories", () => {
    const lanterns = sample.filter((m) => m.track?.title === "Paper Lanterns");
    expect(lanterns.length).toBeGreaterThanOrEqual(3);
    const r = selectMatches(sample, crit({ emotions: ["nostalgic"] }));
    expect(r.filter((m) => m.track?.title === "Paper Lanterns").length).toBe(lanterns.filter((m) => m.emotion === "nostalgic").length);
    expect(new Set(r.map((m) => m.id)).size).toBe(r.length);
  });

  it("never broadens criteria: no match returns empty, with relax suggestions", () => {
    const c = crit({ emotions: ["excited"], place: { kind: "label", label: "Seoul Forest" } });
    expect(selectMatches(sample, c)).toEqual([]);
    const s = relaxSuggestions(sample, c);
    expect(s.length).toBeGreaterThan(0);
    for (const x of s) expect(x.count).toBe(selectMatches(sample, x.criteria).length);
  });

  it("titles and reasons only use recorded fields and criteria", () => {
    const c = crit({ emotions: ["nostalgic"], daypart: "evening", time: { kind: "month", month: "2026-10" } });
    expect(buildTitle(c, "feeling_time")).toBe("Nostalgic Evenings, October");
    expect(buildTitle(crit({ place: { kind: "label", label: "Seongsu, Seoul" }, time: { kind: "month", month: "2026-10" } }), "month_place")).toBe(
      "My October in Seongsu, Seoul",
    );
    const m = sm({ id: "x", emotion: "nostalgic", capturedAt: zonedToUtc(2026, 10, 3, 20, 0).toISOString() });
    expect(matchesCriteria(m, c)).toBe(true);
    expect(whyIncluded(m, c).join(" | ")).toMatch(/You tagged it Nostalgic.*Evening capture/);
  });

  it("validates guided presets and reserves advanced combinations for Premium", () => {
    expect(validatePreset("feeling_place", crit({ emotions: ["sad"] }))).toMatch(/place/);
    expect(validatePreset("feeling_place", crit({ place: { kind: "label", label: "X" } }))).toBeNull();
    expect(validatePreset("feeling_time", crit({ emotions: ["romantic", "sad"], daypart: "evening" }))).toMatch(/Premium/);
    expect(validatePreset("feeling_time", crit({ keyword: "rain", daypart: "evening" }))).toMatch(/Premium/);
    expect(validatePreset("month_place", crit({ time: { kind: "month", month: "2026-10" }, place: { kind: "label", label: "X" } }))).toBeNull();
    expect(validatePreset("custom", crit({ keyword: "rain", emotions: ["romantic", "sad"] }))).toBeNull();
  });

  it("sample fixtures demonstrate every preset and the keyword filter", () => {
    const mk = monthKey(NOW);
    expect(selectMatches(sample, crit({ emotions: ["sad"], place: { kind: "label", label: "Seongsu, Seoul" } })).length).toBeGreaterThan(0);
    expect(selectMatches(sample, crit({ emotions: ["nostalgic"], daypart: "evening" })).length).toBeGreaterThan(1);
    expect(selectMatches(sample, crit({ time: { kind: "month", month: mk }, place: { kind: "label", label: "Seongsu, Seoul" } })).length).toBeGreaterThan(1);
    expect(selectMatches(sample, crit({ keyword: "rain" })).length).toBeGreaterThan(2);
    expect(sample.some((m) => !m.location)).toBe(true);
    expect(sample.some((m) => !m.emotion)).toBe(true);
    expect(sample.some((m) => m.location && !m.placeLabel)).toBe(true);
    expect(sample.every((m) => m.collection === "sample" && m.captureSource === "sample")).toBe(true);
  });
});

describe("map filters", () => {
  it("filters by feeling (including 'no feeling'), place and date, keeping unplaced separate", () => {
    const all = applyMapFilter(sample, EMPTY_MAP_FILTER);
    expect(all.matched.length).toBe(sample.length);
    expect(all.unplaced.length).toBe(sample.filter((m) => !m.location).length);
    const none = applyMapFilter(sample, { ...EMPTY_MAP_FILTER, emotion: "none" });
    expect(none.matched.every((m) => m.emotion === null)).toBe(true);
    const sadSeongsu = applyMapFilter(sample, { ...EMPTY_MAP_FILTER, emotion: "sad", place: { kind: "label", label: "Seongsu, Seoul" } });
    expect(sadSeongsu.matched.every((m) => m.emotion === "sad" && m.placeLabel === "Seongsu, Seoul")).toBe(true);
    const nothing = applyMapFilter(sample, { ...EMPTY_MAP_FILTER, from: "2030-01-01" });
    expect(nothing.matched).toEqual([]);
  });
});

describe("clustering", () => {
  it("groups nearby markers and marks mixed feelings as mixed", () => {
    const a = sm({ id: "a", emotion: "sad" });
    const b = sm({ id: "b", emotion: "romantic", location: { lat: 37.5447, lng: 127.0558, accuracy: 5, source: "device" } });
    const c = sm({ id: "c", emotion: "sad", location: { lat: 37.6, lng: 127.2, accuracy: 5, source: "device" } });
    const project = (lat: number, lng: number) => ({ x: lng * 10000, y: lat * 10000 });
    const cl = clusterPoints([a, b, c], project, 44);
    expect(cl.length).toBe(2);
    const grouped = cl.find((x) => x.members.length === 2)!;
    expect(grouped.tone).toBe("mixed");
    expect(clusterTone([a, c])).toBe("sad");
    expect(clusterTone([sm({ id: "n", emotion: null })])).toBe("neutral");
  });
});

describe("playlist creation (no monthly limit)", () => {
  const own = [sm({ id: "m1" }), sm({ id: "m2" }), sm({ id: "s1", collection: "sample", captureSource: "sample" })];
  let n = 0;
  const newId = () => `p${++n}`;
  const req = (requestId: string, ids = ["m1"], collection: "personal" | "sample" = "personal"): CreatePlaylistRequest => ({
    requestId, collection, title: "T", preset: "feeling_place", criteria: emptyCriteria(), soundmarkIds: ids,
  });
  const empty = (): PlaylistStore => ({ playlists: [], usage: {} });

  it("creates more than three playlists in one month (the old paywall is gone)", () => {
    let s = empty();
    for (const k of ["r1", "r2", "r3", "r4", "r5"]) {
      const out = applyCreate(s, req(k), own, NOW, newId);
      expect(out.result.status).toBe("created");
      s = out.store;
    }
    expect(s.playlists).toHaveLength(5);
    expect(usageFor(s, "personal", NOW).count).toBe(5); // research counter only
    expect(s.playlists.every((p) => p.tier === "free")).toBe(true);
  });

  it("idempotent retries create once; empty and invalid selections create nothing", () => {
    let s = empty();
    s = applyCreate(s, req("same"), own, NOW, newId).store;
    const retry = applyCreate(s, req("same"), own, NOW, newId);
    expect(retry.result.status).toBe("existing");
    expect(retry.store.playlists).toHaveLength(1);
    expect(applyCreate(s, req("e", []), own, NOW, newId).result.status).toBe("empty");
    expect(() => applyCreate(s, req("bad", ["nope"]), own, NOW, newId)).toThrow();
    expect(() => applyCreate(s, req("cross", ["s1"]), own, NOW, newId)).toThrow(); // other collection
  });
});
