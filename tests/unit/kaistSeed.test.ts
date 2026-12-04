/**
 * KAIST starter catalog: validator, adapter, generated files and the field boundary stay consistent.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EMOTIONS } from "@/lib/domain/types";
import { KAIST_FIELD } from "@/lib/fields/kaist";
import { KAIST_HUBS, KAIST_SEED_DROPS } from "@/lib/fields/kaistSeed.generated";
import { adaptCatalog, renderGeneratedModule, renderSeedSql, uuidV5, validateCatalog, zoneCheck } from "@/lib/fields/seedCore";
import { SEED_EMOTIONS } from "@/lib/fields/seedTypes";

const root = path.resolve(import.meta.dirname, "../..");
const catalog = () => JSON.parse(readFileSync(path.join(root, "data/kaist-seed/catalog-kaist-beta-v1.json"), "utf8"));

describe("KAIST starter catalog", () => {
  it("validates: 10 hubs × 5–6 distinct single-track Drops = 55 distinct songs, all seven feelings", () => {
    const r = validateCatalog(catalog());
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.counts.hubs).toBe(10);
    expect(r.counts.drops).toBe(55);
    expect(r.counts.distinctSongs).toBe(55);
    expect(Object.values(r.counts.perHub).sort()).toEqual([5, 5, 5, 5, 5, 6, 6, 6, 6, 6]);
    expect(r.counts.emotions.calm).toBe(8); // 3 retagged + 5 added
    for (const e of EMOTIONS) expect(r.counts.emotions[e]).toBeGreaterThan(0);
    expect(r.counts.emotions.unspecified).toBeUndefined(); // every pick now carries a feeling
    expect(r.counts.readableTrackPages + r.counts.searchListingOnly).toBe(55);
    // honest caveats are reported, not hidden
    expect(r.warnings.some((w) => /provisional/.test(w))).toBe(true);
    expect(r.warnings.some((w) => /0 of 55 runtime-tested/.test(w))).toBe(true);
  });

  it("the checked-in generated module and seed SQL match the adapter (no drift)", () => {
    const b = adaptCatalog(catalog());
    expect(KAIST_HUBS).toEqual(b.hubs);
    expect(KAIST_SEED_DROPS).toEqual(b.drops);
    expect(readFileSync(path.join(root, "src/lib/fields/kaistSeed.generated.ts"), "utf8")).toBe(renderGeneratedModule(b));
    expect(readFileSync(path.join(root, "supabase/seed/kaist_beta_v1.sql"), "utf8")).toBe(renderSeedSql(b));
  });

  it("adapter maps research fields explicitly and copies no research metadata or engagement", () => {
    const d = KAIST_SEED_DROPS[0];
    expect(d.message).toBe("A quiet companion for a slow loop beside the pond."); // note → message
    expect(d.item.spotifyId).toBe("3P3UA61WRQqwCXaoFOTENd"); // spotifyTrackId → spotifyId
    expect(d.item.spotifyUrl).toBe("https://open.spotify.com/track/3P3UA61WRQqwCXaoFOTENd");
    expect(d.item.artworkUrl).toBeNull(); // no guessed covers
    expect(d.item.isrc).toBeNull();
    const json = JSON.stringify(KAIST_SEED_DROPS);
    for (const banned of ["sourceRef", "openRef", "metadataVerification", "pickupCount", "listenIntentCount", "previewUrl", "durationMs"]) {
      expect(json).not.toContain(banned);
    }
    expect(new Set(KAIST_SEED_DROPS.map((x) => x.id)).size).toBe(55);
    expect(KAIST_SEED_DROPS.every((x) => x.kind === "moment" && x.context === "for_this_spot")).toBe(true);
  });

  it("ids are deterministic UUIDv5 (RFC 4122 test vector + stable seed ids)", () => {
    expect(uuidV5("www.example.com", "6ba7b810-9dad-11d1-80b4-00c04fd430c8")).toBe("2ed6657d-e927-568b-95e1-2665a8aea6a2");
    expect(uuidV5("seed:kaist-beta-v1-01")).toBe(KAIST_SEED_DROPS[0].id);
  });

  it("catches broken catalogs", () => {
    const bad = (mut: (c: ReturnType<typeof catalog>) => void) => {
      const c = catalog();
      mut(c);
      return validateCatalog(c).errors.join("\n");
    };
    // the pre-upgrade Outdoor Theater longitude was on the EAST side, inconsistent with W9 (west)
    expect(zoneCheck("W9", 36.3709, 127.3655)).toMatch(/W \(west\)/);
    expect(bad((c) => (c.places[3].lng = 127.3655))).toMatch(/kaist-outdoor-theater: W9/);
    expect(bad((c) => (c.drops[1].tracks[0].spotifyTrackId = c.drops[0].tracks[0].spotifyTrackId))).toMatch(/duplicate Spotify id/);
    expect(bad((c) => (c.drops[2].activity.pickupCount = 12))).toMatch(/invented engagement/);
    expect(bad((c) => ([c.places[0].lat, c.places[0].lng] = [c.places[0].lng, c.places[0].lat]))).toMatch(/swapped/);
    expect(bad((c) => (c.drops[5].placeKey = "kaist-duck-pond"))).toMatch(/expected 5–6 starter Drops/);
    expect(bad((c) => (c.places[9].lat = 36.39))).toMatch(/outside the kaist service area/);
    expect(bad((c) => (c.drops[0].emotion = "bittersweet"))).toMatch(/invalid emotion/);
    expect(bad((c) => (c.drops[0].note = "x".repeat(201)))).toMatch(/note missing or > 200/);
    expect(bad((c) => (c.drops[0].tracks[0].spotifyUrl = "https://open.spotify.com/track/somethingElse"))).toMatch(/does not match/);
  });

  it("the TypeScript boundary equals the one stored by migration 0005, and the seed emotions match the app", () => {
    const sql = readFileSync(path.join(root, "supabase/migrations/0005_kaist_shared_field.sql"), "utf8");
    const m = sql.match(/'(\{"type":"Polygon".*?\})'::jsonb/);
    expect(JSON.parse(m![1])).toEqual(KAIST_FIELD.boundary);
    expect(sql).toContain(`'${KAIST_FIELD.boundaryVersion}'`);
    expect(SEED_EMOTIONS).toEqual([...EMOTIONS]);
  });
});
