# KAIST Shared Field upgrade — implementation report (2026-12-03)

Baseline: the handoff's `project/` was byte-identical to commit `a379ab0` (mood-v2). Work is on branch `kaist-field`.
Handoff documents are kept in `docs/kaist-handoff/`; the researched catalog and its evidence in `data/kaist-seed/`.

## What changed and why

| Area | Change | Why (handoff) |
|---|---|---|
| Data split | Demo no longer defaults to the sample collection; `soundscape.collection` / old radius-period prefs are migrated away (`soundscape.prefsVersion = 3`). Sample pickups/switch removed from the product; legacy sample data stays stored and viewable only from Settings → research tools (not persisted). | §3 — hiding the toggle alone was not enough |
| Inventory | New `fieldDrops` (demo + `public.field_drops`): the whole field, all time, curated + community. No radius, no 7-day expiry. Initial viewport fits the 10 hubs. | §3 |
| Field | `shared_fields` + versioned app-defined boundary (`kaist-beta-2026-12-v1`, provisional). Same point-in-polygon rule in TS (`src/lib/fields/geometry.ts`) and SQL (`_point_in_ring`), edges/vertices inside. Publish validates the **intended** point server-side; the ~100 m public point is kept inside the field (or refused near a sliver edge). Catalog keys use server coordinates; spoofed/unknown keys fail. | §4 |
| Legacy outside-field Drops | Excluded from field list, detail, search, pickup and activity (also `nearby_drops`); owners still see them via `get_drop`'s owner branch / `my_drops` and can withdraw. | §4 |
| Seed | 10 hubs × 5–6 single-track Moment Drops = 55 distinct songs (v1.1, 2026-12-03 — was 50), adapter + validator + generator (`src/lib/fields/seedCore.ts`, `npm run seed:validate`, `npm run seed:kaist`). Curated rows: `content_source='curated'`, `user_id NULL`, unique `seed_key`, deterministic UUIDv5 ids shared by demo and live, fixed demo date, first-import time preserved live. Admin-only `import_kaist_seed` (dry-run/apply, idempotent). | §5 |
| Pickup | Per-item identity (recipient, source Drop, position) in durable `pickup_facts`; request idempotency kept; advisory lock serialises concurrent requests; partial playlists; removal + re-save restores without a new popularity fact; result reports created / existing / restored. Saved state per item (fixes the old `.some`). Everything goes to the personal Archive with source attribution, location stays null. | §10, §3 |
| Ownership/JSON | `_drop_json.isOwn` COALESCEd; `contentSource`, `fieldKey`, `inField`, `tags`, opaque `contributorId`; live `toDrop` no longer hard-codes provenance; demo `toPublic` computes `isOwn`. | §5 |
| Routes/UI | `/explore` immersive map (header, search entry, feeling chips, Pick up / Drop dock, 100dvh, no bottom nav), `/explore/places/[placeId]`, `/explore/pickup`; desktop = one persistent map (layout) + right panel (≈62/38). URL state: `at` (map view), `mood`, `q`, `place`, `list`, `win`; scroll memory; Back restores. | §6 |
| Track rows | `TrackList/TrackRow`: stretched row link + separate Listen and Pick up controls, saving/saved/error/playing/unavailable states, metrics only for real rankings, mood accent, 44 px targets, reduced motion. | §7 |
| Search | Pure deterministic search over public field content (NFKC, case, whitespace, Latin diacritics, Korean place names, building codes, curated tags, mood aliases EN/KO), 220 ms debounce, URL state. | §8 |
| Lists | Picks, Trending (7 d), Most picked up, Most dropped, Top shared feeling (curated mix at zero), Most played (in-app play starts), Most opened, Contributors (ratio, ≥ 3 Drops & ≥ 3 collectors). One definition in `rankings.ts`, mirrored by `public.field_charts`; a DB test runs both on the same rows and expects identical output. Canonical track identity merges verified provider IDs (Spotify ↔ ISRC ↔ Apple). | §8 |
| Listening | `PlayerProvider`: one lazily created official Spotify Embed (iFrame API `createController`, `loadEntity`/`loadUri`, `playback_started`, `playback_update`), playing state + progress only from matching events, stale events ignored, destroyed on close and when entering `/capture`; blocked API → plain official embed + exact link, no metrics. Play/open telemetry via `/api/activity` (daily HMAC visitor cookie, same-origin, per-IP limit) → `record_listen_event` (secret-gated, validated, deduplicated per visitor/track/place/day). | §9 |
| Capture | Presented as the Drop task; private save anywhere; field-aware publish preview with a clear reason outside KAIST; pin picker opens on KAIST when the memory is elsewhere. | §4, §6 |

## Files

Added: `src/lib/fields/{geometry,kaist,seedTypes,seedCore,runtime}.ts`, `src/lib/fields/kaistSeed.generated.ts`,
`src/lib/discovery/{entries,search,rankings,trackIdentity}.ts`, `src/lib/activity/visitor.ts`,
`src/components/field/{ExploreLayout,FieldMap,FieldData,PlaceDetail,FieldDiscovery,Activity,PickupContext,ReflectionSheet,NavTracker}.tsx`,
`src/components/field/scrollMemory.ts`, `src/components/player/PlayerProvider.tsx`, `src/components/tracks/TrackList.tsx`,
`src/app/explore/layout.tsx`, `src/app/explore/pickup/page.tsx`, `src/app/explore/places/[placeId]/page.tsx`, `src/app/api/activity/route.ts`,
`supabase/migrations/0005_kaist_shared_field.sql`, `supabase/seed/kaist_beta_v1.sql`, `scripts/seed-kaist.mts`, `data/kaist-seed/*`,
`tests/unit/{kaistSeed,fieldGeometry,kaistField,discovery}.test.ts`, `docs/kaist-handoff/*`, `docs/screenshots/kaist/*`, `IMPLEMENTATION_STATUS.md`.

Changed: `AppProvider`, `AppShell`, `capture/CaptureFlow`, `drops/{DropParts,DropSheets,PublicDropView,PublishSheet}`,
`archive/ArchiveScreen`, `MemoryCard`, `MemoryDetail`, `app/{layout,explore/page,drop/[id]/page,settings/page}`,
`lib/domain/{types,collections}`, `lib/repo/{types,demoRepo,liveRepo}`, `lib/places/catalog`, `fixtures/sampleDrops`,
`globals.css`, `scripts/check-client-secrets.mjs`, `tests/unit/{helpers/pg,demoRepoAndRecognition,sharedWorld}.ts`,
`tests/e2e/demo-flow.spec.ts`, `package.json` (scripts only), `tsconfig.json` (`allowImportingTsExtensions`), `.env.example`, `README.md`.

Removed (superseded): `components/explore/{ExploreScreen,MoodMap,LocationSelector,PlaceSummary,SoundField}.tsx`.
Unchanged and preserved: mood renderer/orbs/palette, AudD route and quotas, capture fallbacks, photos, playlists, Memory Album.

## Catalog, coordinates, playback — what is and isn't verified

- `npm run seed:validate` (v1.1): 10 hubs · 55 Drops · 55 distinct Spotify IDs · 5–6 per hub · all seven feelings (Calm 8), 0 unspecified ·
  (v1 at first delivery: 50 · 5 per hub · six feelings + 4 unspecified) ·
  48 readable track pages, 2 search-listing-only (seeds 27, 28) · generated files in sync.
- Seed import tested on in-process Postgres: dry-run 50 inserts (nothing written) → apply 10 hubs / 50 Drops →
  re-run 0/0/50 unchanged, same ids and creation times, engagement untouched; a tampered title is restored (1 updated).
- Coordinates: all 10 anchors are inside the service area and pass a W/E/N campus-zone check (the old W9 longitude
  127.3655 fails it; the catalog's 127.35796 passes). **They were not visually checked on a basemap** — OSM tiles are
  blocked in this environment. All are labelled approximate.
- Boundary: provisional, app-defined. Review it on the real map before inviting participants (README → Live setup).
- Spotify: identity only. **No real playback was tested** (open.spotify.com is unreachable here). The player's event
  wiring was tested with a local stand-in for the iFrame API script; the blocked-API fallback was tested for real.

## Remaining live checks (need your Supabase / Vercel / phones)

1. Apply `0005_kaist_shared_field.sql` and `0006_calm_feeling.sql` to a development project, then run `supabase/seed/kaist_beta_v1.sql` (or `npm run seed:kaist -- --dry-run` then `--apply`).
2. Set `ACTIVITY_SECRET` on Vercel and `select public.set_activity_ingest_secret('<same>');` — then check that Listen → play in the embed increments "Most played".
3. Real Spotify Embed playback on iPhone Safari / Android Chrome (logged-in vs logged-out, preview vs full).
4. Look at the 10 hub anchors and the service polygon on the real OSM map; adjust via the catalog + `set_field_boundary` if needed.
5. `/api/activity` behind Vercel: confirm `x-forwarded-host` matches the Origin host on your domain.

## Rollback

0005 is additive. To stop using it, deploy the previous app commit: old RPC names (`nearby_drops`, `get_drop`, `pick_up_drop`, `publish_drop`)
keep their signatures. Curated rows can be withdrawn without deleting them:
`update public.drops set status = 'withdrawn', withdrawn_at = now() where content_source = 'curated';`
No user rows are changed by the migration except: `places.field_key` filled, `soundmarks.source_position` back-filled for existing pickups, `pickup_facts` back-filled.
