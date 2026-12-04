/**
 * KAIST starter catalog → adapted seed bundle, validator and generators. NODE-ONLY (uses node:crypto); the browser
 * imports the generated module kaistSeed.generated.ts instead. Imports are relative with .ts extensions so
 * `node scripts/seed-kaist.mts` can run this file directly (Node type stripping).
 *
 * Explicit adapter (the handoff JSON is a research/import schema, not a PublicDrop):
 *   note → message · tracks → item (one per Moment) · spotifyTrackId → spotifyId · albumArtUrl → artworkUrl
 *   publisherKind=curator → contentSource=curated · fieldKey → resolved field · unknown TrackInfo fields → null
 * Research metadata (sourceRef, verification notes, provenance prose) is deliberately NOT copied.
 */
import { createHash } from "node:crypto";
import { pointInPolygon, validateFieldBoundary } from "./geometry.ts";
import { fieldByKey, KAIST_FIELD } from "./kaist.ts";
import { SEED_EMOTIONS, type SeedBundle, type SeedDrop, type SeedEmotion, type SeedHub } from "./seedTypes.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

export const SEED_NAMESPACE = "6f2c3b8e-5a1d-4c7e-9b0a-4b5f1d2e3c4a"; // fixed UUID namespace for Soundscape seed keys
export const DROP_MESSAGE_MAX = 200;
export const DROP_TITLE_MAX = 80;
export const ALIAS_MAX = 32;
const SPOTIFY_ID = /^[0-9A-Za-z]{22}$/;
const SEED_KEY = /^[a-z0-9-]{3,64}$/;

/** RFC 4122 UUIDv5 (SHA-1, namespace + name). */
export function uuidV5(name: string, namespace = SEED_NAMESPACE): string {
  const ns = Buffer.from(namespace.replace(/-/g, ""), "hex");
  const h = createHash("sha1").update(Buffer.concat([ns, Buffer.from(name, "utf8")])).digest();
  h[6] = (h[6] & 0x0f) | 0x50;
  h[8] = (h[8] & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

/** Coarse campus-zone sanity check from the KAIST building-code letter (W west · E east · N north). */
export function zoneCheck(code: string | null, lat: number, lng: number): string | null {
  if (!code) return null;
  const z = code[0];
  if (z === "W" && !(lng < 127.3615)) return `${code}: a W (west) building should be west of lng 127.3615, got ${lng}`;
  if (z === "E" && !(lng > 127.36)) return `${code}: an E (east) building should be east of lng 127.3600, got ${lng}`;
  if (z === "N" && !(lat > 36.3705)) return `${code}: an N (north) building should be north of lat 36.3705, got ${lat}`;
  return null;
}

const clean = (s: unknown) => String(s ?? "").normalize("NFC").replace(/\s+/g, " ").trim();

export function adaptCatalog(c: Json): SeedBundle {
  const field = fieldByKey(c.field?.key);
  if (!field) throw new Error(`unknown field ${c.field?.key}`);
  const hubs: SeedHub[] = [...c.places]
    .sort((a: Json, b: Json) => a.order - b.order)
    .map((p: Json) => ({
      key: p.key,
      fieldKey: field.key,
      name: clean(p.name),
      nameKo: clean(p.nameKo),
      buildingCode: p.buildingCode ?? null,
      lat: Number(p.lat),
      lng: Number(p.lng),
      order: Number(p.order),
      approximate: p.approximate !== false,
      collectionTitle: clean(p.collectionTitle),
      vibe: clean(p.vibe),
      coordinateVerification: String(p.coordinateVerification ?? "unverified"),
      aliases: [clean(p.nameKo), p.buildingCode ? String(p.buildingCode) : null].filter(Boolean) as string[],
    }));
  const perPlace = new Map<string, number>();
  const drops: SeedDrop[] = c.drops.map((d: Json) => {
    const t = d.tracks[0];
    const n = (perPlace.get(d.placeKey) ?? 0) + 1;
    perPlace.set(d.placeKey, n);
    const emotion: SeedEmotion | null = SEED_EMOTIONS.includes(d.emotion) ? d.emotion : null;
    return {
      id: uuidV5(`seed:${d.seedKey}`),
      seedKey: d.seedKey,
      seedVersion: d.seedVersion,
      fieldKey: field.key,
      placeKey: d.placeKey,
      order: n,
      kind: "moment",
      context: "for_this_spot",
      title: clean(d.title).slice(0, DROP_TITLE_MAX),
      message: clean(d.note).slice(0, DROP_MESSAGE_MAX),
      emotion,
      alias: clean(d.alias).slice(0, ALIAS_MAX),
      tags: (d.publicSearchAliases ?? []).map(clean).filter(Boolean).slice(0, 8),
      item: {
        title: clean(t.title),
        artist: clean(t.artist),
        album: null,
        releaseDate: null,
        // only provider-verified artwork; the catalog supplies none, so the mood-art fallback is used
        artworkUrl: typeof t.albumArtUrl === "string" && t.albumArtUrl.startsWith("https://") ? t.albumArtUrl : null,
        songLink: null,
        spotifyUrl: `https://open.spotify.com/track/${t.spotifyTrackId}`,
        appleMusicUrl: null,
        spotifyId: String(t.spotifyTrackId),
        appleMusicId: null,
        isrc: null,
      },
    };
  });
  return { catalogVersion: c.catalogVersion, seedVersion: c.drops[0]?.seedVersion ?? c.catalogVersion, hubs, drops };
}

export interface SeedReport {
  ok: boolean;
  errors: string[];
  warnings: string[];
  counts: {
    hubs: number;
    drops: number;
    distinctSongs: number;
    perHub: Record<string, number>;
    emotions: Record<string, number>;
    readableTrackPages: number;
    searchListingOnly: number;
  };
}

/** Dry validation of the checked-in catalog. No writes. */
export function validateCatalog(c: Json): SeedReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const err = (m: string) => errors.push(m);
  const field = fieldByKey(c.field?.key);
  if (!field) err(`field key ${c.field?.key} is not an active field`);
  for (const e of validateFieldBoundary(KAIST_FIELD.boundary)) err(`boundary: ${e}`);
  if (KAIST_FIELD.boundaryStatus !== "reviewed") warnings.push(`boundary ${KAIST_FIELD.boundaryVersion} is provisional (app-defined service area) — review on the real basemap before live publication`);
  if (c.schemaVersion !== "soundscape-seed-handoff/1.0") err(`unexpected schemaVersion ${c.schemaVersion}`);

  const places: Json[] = c.places ?? [];
  const drops: Json[] = c.drops ?? [];
  if (places.length !== 10) err(`expected 10 hubs, got ${places.length}`);
  const inv = c.invariants ?? {};
  const expectedDrops = Number(inv.dropCount ?? 50);
  const minPerHub = Number(inv.dropsPerPlaceMin ?? 5);
  const maxPerHub = Number(inv.dropsPerPlaceMax ?? 5);
  if (drops.length !== expectedDrops) err(`expected ${expectedDrops} Drops, got ${drops.length}`);
  const placeKeys = new Set<string>();
  const orders = new Set<number>();
  for (const p of places) {
    if (!SEED_KEY.test(p.key ?? "")) err(`bad place key ${p.key}`);
    if (placeKeys.has(p.key)) err(`duplicate place key ${p.key}`);
    placeKeys.add(p.key);
    orders.add(p.order);
    if (p.fieldKey !== "kaist") err(`${p.key}: fieldKey ${p.fieldKey}`);
    if (!(Number.isFinite(p.lat) && Number.isFinite(p.lng))) err(`${p.key}: missing coordinates`);
    else {
      if (p.lat < -90 || p.lat > 90 || p.lng < -180 || p.lng > 180) err(`${p.key}: invalid lat/lng`);
      if (p.lat > 100 || p.lng < 90) err(`${p.key}: coordinates look swapped (lat ${p.lat}, lng ${p.lng})`);
      if (field && !pointInPolygon(p.lat, p.lng, field.boundary)) err(`${p.key}: anchor ${p.lat},${p.lng} is outside the ${field.key} service area`);
      const z = zoneCheck(p.buildingCode ?? null, p.lat, p.lng);
      if (z) err(`${p.key}: ${z}`);
    }
    if (!p.name || !p.nameKo) err(`${p.key}: name/nameKo required`);
    if (p.coordinateVerification !== "verified") warnings.push(`${p.key}: coordinate ${p.coordinateVerification} (approximate hub anchor)`);
  }
  for (let i = 1; i <= places.length; i++) if (!orders.has(i)) err(`hub order ${i} missing`);

  const seedKeys = new Set<string>();
  const ids = new Set<string>();
  const pairs = new Set<string>();
  const perHub: Record<string, number> = {};
  const emotions: Record<string, number> = {};
  const moodsPerHub: Record<string, Set<string>> = {};
  let readable = 0;
  let searchOnly = 0;
  for (const d of drops) {
    const k = d.seedKey;
    if (!SEED_KEY.test(k ?? "")) err(`bad seedKey ${k}`);
    if (seedKeys.has(k)) err(`duplicate seedKey ${k}`);
    seedKeys.add(k);
    if (!placeKeys.has(d.placeKey)) err(`${k}: unknown placeKey ${d.placeKey}`);
    perHub[d.placeKey] = (perHub[d.placeKey] ?? 0) + 1;
    if (d.fieldKey !== "kaist") err(`${k}: fieldKey ${d.fieldKey}`);
    if (d.kind !== "moment") err(`${k}: starter Drops must be single-track Moments (got ${d.kind})`);
    if (d.context !== "for_this_spot") err(`${k}: context must be for_this_spot`);
    if (d.publisherKind !== "curator" || d.contentSource !== "curated") err(`${k}: must be curator/curated provenance`);
    if (!Array.isArray(d.tracks) || d.tracks.length !== 1) err(`${k}: exactly one track required`);
    if (!d.title || String(d.title).length > DROP_TITLE_MAX) err(`${k}: title missing or > ${DROP_TITLE_MAX}`);
    if (!d.note || String(d.note).length > DROP_MESSAGE_MAX) err(`${k}: note missing or > ${DROP_MESSAGE_MAX}`);
    if (!d.alias || String(d.alias).length > ALIAS_MAX) err(`${k}: alias missing or > ${ALIAS_MAX}`);
    if (d.emotion !== null && !SEED_EMOTIONS.includes(d.emotion)) err(`${k}: invalid emotion ${d.emotion}`);
    if ((d.emotion ?? "unspecified") !== d.emotionKeyForDisplay) err(`${k}: emotion/emotionKeyForDisplay mismatch`);
    const mood = d.emotion ?? "unspecified";
    emotions[mood] = (emotions[mood] ?? 0) + 1;
    (moodsPerHub[d.placeKey] ??= new Set()).add(mood);
    const a = d.activity ?? {};
    for (const [name, v] of Object.entries(a)) if (v !== 0) err(`${k}: invented engagement ${name}=${String(v)}`);
    const t = d.tracks?.[0] ?? {};
    if (!SPOTIFY_ID.test(t.spotifyTrackId ?? "")) err(`${k}: invalid Spotify track id ${t.spotifyTrackId}`);
    if (ids.has(t.spotifyTrackId)) err(`${k}: duplicate Spotify id ${t.spotifyTrackId}`);
    ids.add(t.spotifyTrackId);
    if (t.spotifyUrl !== `https://open.spotify.com/track/${t.spotifyTrackId}`) err(`${k}: spotifyUrl does not match the track id`);
    if (t.spotifyEmbedUrl && t.spotifyEmbedUrl !== `https://open.spotify.com/embed/track/${t.spotifyTrackId}`) err(`${k}: embed URL does not match the track id`);
    const pair = `${clean(t.title).toLowerCase()}|${clean(t.artist).toLowerCase()}`;
    if (pairs.has(pair)) err(`${k}: duplicate song ${t.title} — ${t.artist}`);
    pairs.add(pair);
    if (!t.title || !t.artist) err(`${k}: track title/artist required`);
    for (const f of ["previewUrl", "albumArtUrl", "durationMs"]) {
      if (t[f] != null) warnings.push(`${k}: ${f} present — only use if provider-verified`);
    }
    const mv = t.metadataVerification ?? {};
    if (!String(mv.status ?? "").startsWith("identity_verified")) err(`${k}: track identity not verified (${mv.status})`);
    if (mv.readablePageRetrieved) readable++;
    else {
      searchOnly++;
      warnings.push(`${k}: identity evidence is a primary Spotify search listing only (track page not readable during research)`);
    }
    if (t.playbackVerification?.status !== "verified") {
      // expected for every pick — summarised once below
    }
  }
  for (const key of placeKeys) {
    const n = perHub[key] ?? 0;
    if (n < minPerHub || n > maxPerHub) err(`${key}: expected ${minPerHub}–${maxPerHub} starter Drops, got ${n}`);
    if ((moodsPerHub[key]?.size ?? 0) < 2) err(`${key}: needs mood variety (≥ 2 different feelings)`);
  }
  for (const e of SEED_EMOTIONS) if (!emotions[e]) err(`no starter Drop uses ${e} — all six feelings must appear in the field`);
  if (ids.size !== expectedDrops) err(`expected ${expectedDrops} distinct songs, got ${ids.size}`);
  warnings.push(`audio playback: 0 of ${ids.size} runtime-tested (identity only; account/region/browser may limit playback)`);

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    counts: { hubs: places.length, drops: drops.length, distinctSongs: ids.size, perHub, emotions, readableTrackPages: readable, searchListingOnly: searchOnly },
  };
}

/* ---------------- generators ---------------- */

export function renderGeneratedModule(b: SeedBundle): string {
  return `// GENERATED by \`npm run seed:kaist -- --emit\` from data/kaist-seed/catalog-kaist-beta-v1.json. Do not edit by hand.
// A unit test (tests/unit/kaistSeed.test.ts) fails if this file drifts from the catalog adapter.
import type { SeedDrop, SeedHub } from "./seedTypes";

export const KAIST_CATALOG_VERSION = ${JSON.stringify(b.catalogVersion)};
export const KAIST_SEED_VERSION = ${JSON.stringify(b.seedVersion)};

export const KAIST_HUBS: SeedHub[] = ${JSON.stringify(b.hubs, null, 2)};

export const KAIST_SEED_DROPS: SeedDrop[] = ${JSON.stringify(b.drops, null, 2)};
`;
}

const sq = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** The importer payload (only adapted public fields + the boundary). Used by the CLI and by the SQL file. */
export function importPayload(b: SeedBundle) {
  return {
    catalogVersion: b.catalogVersion,
    seedVersion: b.seedVersion,
    field: {
      key: KAIST_FIELD.key, name: KAIST_FIELD.name, boundaryVersion: KAIST_FIELD.boundaryVersion,
      boundaryStatus: KAIST_FIELD.boundaryStatus, boundary: KAIST_FIELD.boundary,
    },
    hubs: b.hubs.map((h) => ({ key: h.key, name: h.name, lat: h.lat, lng: h.lng, approximate: h.approximate })),
    drops: b.drops.map((d) => ({
      id: d.id, seedKey: d.seedKey, seedVersion: d.seedVersion, placeKey: d.placeKey, editorialOrder: d.order,
      title: d.title, message: d.message, emotion: d.emotion, alias: d.alias, tags: d.tags, item: d.item,
    })),
  };
}

export function renderSeedSql(b: SeedBundle): string {
  const payload = JSON.stringify(importPayload(b));
  return `-- KAIST beta starter catalog (${b.catalogVersion}) — GENERATED by \`npm run seed:kaist -- --emit\`. Do not edit by hand.
--
-- Run AFTER migration 0005 as a database administrator (Supabase SQL Editor runs as postgres), on a development
-- project first. Idempotent: re-running updates seed-owned public text only (title, message, feeling, tags, song
-- links, hub name/coordinates); it never deletes rows, never touches user Drops, Soundmarks or pickups, and never
-- resets first-import time or real engagement.
--
-- Step 1 (optional) — preview without writing:
--   select public.import_kaist_seed(<payload>, true);
-- Step 2 — apply (this file):
select public.import_kaist_seed(${sq(payload)}::jsonb, false) as result;
`;
}
