/**
 * Per-song depth (src/lib/mood/intensity.ts): words first, then the song's own stable shade; groups use their
 * songs' depths with the kit's count rule as a floor; no feeling stays depth 1 (whitish).
 */
import { describe, expect, it } from "vitest";
import { KAIST_SEED_DROPS } from "@/lib/fields/kaistSeed.generated";
import { dropDepth, itemDepth, memoryDepth, songDepth, songKey, wordsDepth } from "@/lib/mood/intensity";
import { depthFor, moodOf } from "@/lib/mood/rules";
import { EMOTIONS } from "@/lib/domain/types";

describe("words decide when they carry intensity", () => {
  it("strong / clear / gentle / softened → 4 / 3 / 2 / 1 (English and Korean)", () => {
    expect(wordsDepth("sad", ["I cried so much, really heartbroken"])).toBe(4);
    expect(wordsDepth("sad", ["너무 슬퍼서 펑펑 울었어 ㅠㅠ"])).toBe(4);
    expect(wordsDepth("nostalgic", ["I miss those days"])).toBe(3);
    expect(wordsDepth("romantic", ["설레는 밤"])).toBe(3);
    expect(wordsDepth("calm", ["a quiet walk"])).toBe(2);
    expect(wordsDepth("calm", ["잔잔한 오후"])).toBe(2);
    expect(wordsDepth("happy", ["a little brighter today"])).toBe(1);
    expect(wordsDepth("happy", ["조금 기분 좋음"])).toBe(1);
  });
  it("no signal → null (the song decides); feeling words only count for their own feeling", () => {
    expect(wordsDepth("sad", ["walked to the library"])).toBeNull();
    expect(wordsDepth("anger", ["I miss you"])).toBeNull(); // 'miss' is nostalgic, not anger
    expect(wordsDepth("sad", [null, undefined, ""])).toBeNull();
    expect(wordsDepth(null, ["so so happy!!"])).toBeNull();
    // word boundaries: "some" is not "so", "mostly" is not "most"
    expect(wordsDepth("excited", ["some momentum, mostly"])).toBeNull();
  });
});

describe("the song's own shade", () => {
  it("is stable and the same for the same song + feeling everywhere", () => {
    const k = songKey({ title: "Spring Day", artist: "BTS" })!;
    expect(songKey({ title: "  spring   day ", artist: "bts" })).toBe(k);
    expect(songDepth("nostalgic", k)).toBe(songDepth("nostalgic", k));
    const memory = memoryDepth({ id: "m1", emotion: "nostalgic", track: { title: "Spring Day", artist: "BTS" }, note: null });
    const drop = dropDepth({ id: "d1", emotion: "nostalgic", title: "Spring Day", message: "walked here", items: [{ title: "Spring Day", artist: "BTS" }] });
    expect(memory).toBe(drop);
  });
  it("uses every depth of every feeling across many songs (all colour sources of the kit appear)", () => {
    for (const e of EMOTIONS) {
      const seen = new Set(Array.from({ length: 200 }, (_, i) => songDepth(e, `song ${i}|artist ${i % 17}`)));
      expect([...seen].sort()).toEqual([1, 2, 3, 4]);
    }
  });
  it("no feeling is always depth 1 (the whitish orb)", () => {
    expect(itemDepth(null, "anything", ["so so sad!!"])).toBe(1);
    expect(memoryDepth({ id: "x", emotion: null, track: { title: "A", artist: "B" }, note: "펑펑 울었어" })).toBe(1);
  });
  it("words override the song: a personal note changes that memory's depth", () => {
    const base = { id: "m", emotion: "sad" as const, track: { title: "Through the Night", artist: "IU" } };
    expect(memoryDepth({ ...base, note: "너무 슬퍼서 펑펑 울었어" })).toBe(4);
    expect(memoryDepth({ ...base, note: "조금 울적" })).toBe(1);
  });
});

describe("the 55 Soundscape Picks are spread over all four depths", () => {
  it("each depth holds at least 8 picks; picks are not all one shade per feeling", () => {
    const c = [0, 0, 0, 0, 0];
    for (const d of KAIST_SEED_DROPS) c[dropDepth({ id: d.id, emotion: d.emotion, title: d.title, message: d.message, items: [d.item] })]++;
    for (const k of [1, 2, 3, 4]) expect(c[k]).toBeGreaterThanOrEqual(8);
    for (const e of EMOTIONS) {
      const ds = new Set(KAIST_SEED_DROPS.filter((d) => d.emotion === e).map((d) => dropDepth({ id: d.id, emotion: d.emotion, title: d.title, message: d.message, items: [d.item] })));
      expect(ds.size).toBeGreaterThan(1);
    }
  });
});

describe("groups use their songs' depths", () => {
  const at = "2026-12-01T00:00:00Z";
  it("without song depths the kit rule is unchanged", () => {
    const m = moodOf([{ emotion: "sad", at }, { emotion: "sad", at }, { emotion: "happy", at }]);
    expect(m?.depth).toBe(depthFor(2, 2 / 3));
  });
  it("mean depth of the dominant feeling's songs, never lighter than the kit rule", () => {
    expect(moodOf([{ emotion: "sad", at, depth: 4 }, { emotion: "sad", at, depth: 3 }, { emotion: "happy", at, depth: 1 }])?.depth).toBe(4);
    expect(moodOf([{ emotion: "calm", at, depth: 1 }, { emotion: "calm", at, depth: 2 }])?.depth).toBe(2);
    // a busy place stays at least as deep as the kit says (20+ songs → 4)
    expect(moodOf([{ emotion: "happy", at, weight: 20, depth: 1 }])?.depth).toBe(4);
  });
  it("a place of only unspecified songs stays depth 1", () => {
    expect(moodOf([{ emotion: null, at, depth: 1 }, { emotion: null, at, depth: 1 }, { emotion: null, at, depth: 1 }])?.depth).toBe(1);
  });
});
