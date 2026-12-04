import type { PublicDrop, PublicPlace } from "@/lib/domain/types";
import type { TrackIdentity } from "@/lib/discovery/trackIdentity";
import { pointInPolygon } from "./geometry";
import { ACTIVE_FIELDS, KAIST_FIELD } from "./kaist";
import { KAIST_HUBS, KAIST_SEED_DROPS } from "./kaistSeed.generated";

/**
 * Demo-mode publication time of the starter picks: a FIXED date (the catalog's preparation date), never "now".
 * Live mode keeps the actual first-import time recorded by public.import_kaist_seed (preserved on re-runs).
 */
export const KAIST_SEED_PUBLISHED_AT = "2026-12-03T00:00:00.000Z";

/** Active field containing a point (client-side PREVIEW only — the server re-validates every write). */
export function fieldKeyFor(lat: number, lng: number): string | null {
  return ACTIVE_FIELDS.find((f) => f.status === "active" && pointInPolygon(lat, lng, f.boundary))?.key ?? null;
}

export function inKaist(lat: number, lng: number): boolean {
  return pointInPolygon(lat, lng, KAIST_FIELD.boundary);
}

/** Demo place id for a catalog venue (same convention as Drops published in this browser before the upgrade). */
export const catalogPlaceId = (key: string) => `catalog-${key}`;

export function hubPlace(key: string): PublicPlace | null {
  const h = KAIST_HUBS.find((x) => x.key === key);
  if (!h) return null;
  return { id: catalogPlaceId(h.key), catalogKey: h.key, name: h.name, lat: h.lat, lng: h.lng, kind: "catalog", approximate: h.approximate, fieldKey: h.fieldKey };
}

/** The 55 starter picks as public Drops (demo mode). IDs are the same deterministic UUIDs the live import uses. */
export function seedPublicDrops(identity: TrackIdentity): PublicDrop[] {
  return KAIST_SEED_DROPS.map((s) => ({
    id: s.id,
    kind: s.kind,
    title: s.title,
    context: s.context,
    message: s.message,
    emotion: s.emotion,
    alias: s.alias,
    photoPath: null,
    status: "published" as const,
    createdAt: KAIST_SEED_PUBLISHED_AT,
    withdrawnAt: null,
    isOwn: false,
    place: hubPlace(s.placeKey)!,
    items: [{ ...s.item, position: 0, trackKey: identity.resolve(s.item) }],
    origin: "community" as const,
    contentSource: "curated" as const,
    seedKey: s.seedKey,
    editorialOrder: s.order,
    tags: s.tags,
    contributorId: null,
    fieldKey: s.fieldKey,
    inField: true,
  }));
}
