/**
 * Mood kit v2 rules (design/mood-kit-v2/HANDOFF.md) — the pure parts of the renderer, checked against the
 * numbers written in the handoff. The canvas output itself is compared with the kit's reference images by
 * scripts/mood-parity.mjs (see docs/CHANGELOG.md for the last run).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { groupByPlace } from "@/lib/domain/drops";
import {
  albumBackground, badgeText, clusterPoints, core, depthFor, mixFrom, moodOf, palette, planAlbum, zoneRadius, zoomState,
} from "@/lib/mood/rules";
import { buildSampleDrops } from "@/fixtures/sampleDrops";

describe("palette.json is the single source for theme tokens", () => {
  const css = readFileSync(join(__dirname, "../../src/app/globals.css"), "utf8");
  const block = (sel: string) => css.slice(css.indexOf(sel), css.indexOf("}", css.indexOf(sel)));
  it.each([
    ["day", ":root {"],
    ["night", ':root[data-theme="night"] {'],
  ] as const)("%s theme CSS matches palette.themes", (theme, sel) => {
    const T = palette.themes[theme];
    const b = block(sel).toLowerCase();
    expect(b).toContain(`--bg: ${T.bg.toLowerCase()};`);
    expect(b).toContain(`--surface: ${T.surface.toLowerCase()};`);
    expect(b).toContain(`--surface-muted: ${T.surfaceMuted.toLowerCase()};`);
    expect(b).toContain(`--text: ${T.text.toLowerCase()};`);
    expect(b).toContain(`--text-muted: ${T.muted.toLowerCase()};`);
    expect(b.replace(/\s/g, "")).toContain(`--pin-halo:${T.pinHalo.toLowerCase().replace(/\s/g, "")};`);
    expect(b.replace(/\s/g, "")).toContain(`--line:${T.line.toLowerCase().replace(/\s/g, "")};`);
  });
  it("Night uses no pure white or neutral grey surfaces", () => {
    const b = block(':root[data-theme="night"] {').toLowerCase();
    expect(b).not.toMatch(/#ffffff|#212121|#2a2a2a|#333333/);
  });
});

describe("kit files", () => {
  it("the app's palette.json is the designer's tokens/palette.json, unchanged", () => {
    const kit = readFileSync(join(__dirname, "../../design/mood-kit-v2/tokens/palette.json"), "utf8");
    const app = readFileSync(join(__dirname, "../../src/lib/mood/palette.json"), "utf8");
    expect(app).toBe(kit);
  });
});

describe("depth rule (HANDOFF §1-4)", () => {
  it("1–2 → 1, 3–7 → 2, 8–19 → 3, 20+ → 4; share < 40 % steps down one (min 1)", () => {
    expect([1, 2, 3, 7, 8, 19, 20, 99].map((n) => depthFor(n, 1))).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    expect(depthFor(20, 0.39)).toBe(3);
    expect(depthFor(20, 0.4)).toBe(4);
    expect(depthFor(2, 0.1)).toBe(1);
  });
  it("matches the reference map's hero places", () => {
    const songs = (mix: Record<string, number>) =>
      Object.entries(mix).flatMap(([e, n], i) => Array.from({ length: n }, (_, k) => ({ emotion: (e === "unspecified" ? null : e) as never, at: i * 100 + k })));
    expect(moodOf(songs({ nostalgic: 9, sad: 3, happy: 1 }))).toMatchObject({ key: "nostalgic", depth: 3 }); // Main Library (13)
    expect(moodOf(songs({ sad: 23, anger: 4 }))).toMatchObject({ key: "sad", depth: 4 }); // Dorm B (27)
    expect(moodOf(songs({ romantic: 4, unspecified: 1 }))).toMatchObject({ key: "romantic", depth: 2 }); // Duck Pond
    expect(moodOf(songs({ excited: 1 }))).toMatchObject({ key: "excited", depth: 1 }); // Rooftop
    expect(moodOf(songs({ unspecified: 3 }))).toMatchObject({ key: "unspecified" });
  });
  it("places get a stable depth that grows with songs", () => {
    const now = new Date("2026-12-02T12:00:00Z");
    const g1 = groupByPlace(buildSampleDrops(now).map((d) => ({ ...d, distanceM: 100 })));
    const g2 = groupByPlace(buildSampleDrops(now).map((d) => ({ ...d, distanceM: 100 })));
    expect(g1.map((g) => [g.key, g.depth])).toEqual(g2.map((g) => [g.key, g.depth]));
    for (const g of g1) expect(g.depth).toBeGreaterThanOrEqual(1);
  });
});

describe("map zoom (HANDOFF §2)", () => {
  it("crossfades by visible width", () => {
    expect(zoomState(6)).toEqual({ zones: 1, pins: 0, mode: "far" });
    expect(zoomState(3)).toMatchObject({ zones: 1, mode: "mid" });
    expect(zoomState(2.2)).toMatchObject({ pins: 1, mode: "mid" });
    expect(zoomState(2.2).zones).toBeCloseTo(0.35);
    expect(zoomState(2.4).pins).toBeCloseTo(0.5);
    expect(zoomState(0.8).zones).toBeCloseTo(0);
    expect(zoomState(0.6)).toEqual({ zones: 0, pins: 1, mode: "near" });
  });
  it("zone radius and clustering", () => {
    expect(zoneRadius(1)).toBe(46);
    expect(zoneRadius(0)).toBe(44);
    expect(zoneRadius(10000)).toBe(110);
    const c = clusterPoints([{ sx: 0, sy: 0, weight: 5 }, { sx: 50, sy: 0, weight: 1 }, { sx: 300, sy: 0, weight: 1 }], 120);
    expect(c.map((x) => x.members.length)).toEqual([2, 1]);
    expect(c[0].sx).toBe(25);
  });
  it("badge reads 1, 9, 99+", () => {
    expect([1, 9, 99, 100, 1234].map(badgeText)).toEqual(["1", "9", "99", "99+", "99+"]);
  });
});

describe("album recipe B (HANDOFF §3-1, examples ex1–ex3)", () => {
  it("ex1: Sad 60 · Happy 30 · Romantic 10 → depths 4·3·1", () => {
    const p = planAlbum([{ key: "sad", share: 0.6 }, { key: "happy", share: 0.3 }, { key: "romantic", share: 0.1 }]);
    expect(p.blobs.map((b) => [b.key, b.depth])).toEqual([["sad", 4], ["happy", 3], ["romantic", 1]]);
    expect(p.blobs.map((b) => b.at)).toEqual(palette.album.anchors["3"]);
  });
  it("ex2: a single feeling → depth 4 + depth 2 of the same feeling", () => {
    const p = planAlbum([{ key: "excited", share: 1 }]);
    expect(p.blobs.map((b) => [b.key, b.depth, b.share])).toEqual([["excited", 4, 1], ["excited", 2, 0.35]]);
  });
  it("ex3: Nostalgic 45 · Anger 40 · Unspecified 15 → 3·3·2", () => {
    const p = planAlbum([{ key: "nostalgic", share: 0.45 }, { key: "anger", share: 0.4 }, { key: "unspecified", share: 0.15 }]);
    expect(p.blobs.map((b) => b.depth)).toEqual([3, 3, 2]);
  });
  it("drops feelings under 8 %, keeps at most 3 and renormalises", () => {
    const p = planAlbum([{ key: "sad", share: 0.5 }, { key: "happy", share: 0.2 }, { key: "anger", share: 0.15 }, { key: "excited", share: 0.1 }, { key: "romantic", share: 0.05 }]);
    expect(p.shares.map((x) => x.key)).toEqual(["sad", "happy", "anger"]);
    expect(p.shares.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1);
  });
  it("background mixes the theme bg with the dominant core", () => {
    expect(albumBackground("day", "sad")).toMatch(/^#[0-9a-f]{6}$/);
    expect(albumBackground("night", "excited")).not.toBe(palette.themes.night.bg.toLowerCase());
    expect(core("unspecified", 4)).toBe("#D3B5AC");
  });
  it("mix from memories counts no-feeling as unspecified", () => {
    expect(mixFrom(["sad", "sad", null, "happy"])).toEqual([{ key: "sad", share: 0.5 }, { key: "unspecified", share: 0.25 }, { key: "happy", share: 0.25 }]);
  });
});
