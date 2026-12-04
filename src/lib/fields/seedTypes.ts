/**
 * Public, adapted shape of the KAIST starter catalog (what the app and the database import actually use).
 * Research evidence (source URLs, verification notes) stays in data/kaist-seed/catalog-kaist-beta-v1.json and is
 * NOT copied into public payloads.
 */

/** Same values as EMOTIONS in src/lib/domain/types.ts (a type test keeps them aligned). null = unspecified. */
export type SeedEmotion = "sad" | "anger" | "romantic" | "happy" | "nostalgic" | "excited" | "calm";
export const SEED_EMOTIONS: SeedEmotion[] = ["sad", "anger", "romantic", "happy", "nostalgic", "excited", "calm"];

export interface SeedHub {
  key: string;
  fieldKey: string;
  name: string;
  nameKo: string;
  buildingCode: string | null;
  lat: number;
  lng: number;
  order: number;
  approximate: boolean;
  collectionTitle: string;
  vibe: string;
  /** honest status copied from the catalog, e.g. provisional_requires_visual_check */
  coordinateVerification: string;
  /** public search aliases for the place (Korean name, building code) */
  aliases: string[];
}

export interface SeedTrack {
  title: string;
  artist: string;
  album: null;
  releaseDate: null;
  artworkUrl: string | null;
  songLink: null;
  spotifyUrl: string;
  appleMusicUrl: null;
  spotifyId: string;
  appleMusicId: null;
  isrc: null;
}

export interface SeedDrop {
  /** deterministic UUIDv5(seedKey) — identical in demo and live */
  id: string;
  seedKey: string;
  seedVersion: string;
  fieldKey: string;
  placeKey: string;
  /** editorial order within the hub (1–5) */
  order: number;
  kind: "moment";
  context: "for_this_spot";
  title: string;
  message: string;
  emotion: SeedEmotion | null;
  alias: string;
  tags: string[];
  item: SeedTrack;
}

export interface SeedBundle {
  catalogVersion: string;
  seedVersion: string;
  hubs: SeedHub[];
  drops: SeedDrop[];
}
