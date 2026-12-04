# KAIST Shared Field upgrade — implementation status

Source of truth: `docs/kaist-handoff/01_CLAUDE_PROMPT_EN.txt` + `03_ACCEPTANCE_AND_COMMANDS.txt`. Branch `kaist-field`
(from `mood-v2` a379ab0; `project/` in the handoff zip was byte-identical to that commit).

## Phases
- [x] A. Baseline read; catalog copied to `data/kaist-seed/`; field geometry (`src/lib/fields/geometry.ts`),
      field def (`kaist.ts`), adapter/validator/generators (`seedCore.ts`), CLI `scripts/seed-kaist.mts`
      (`seed:validate`, `seed:kaist -- --emit|--dry-run|--apply`), generated `kaistSeed.generated.ts` + `supabase/seed/kaist_beta_v1.sql`.
- [x] B1. Migration `0005_kaist_shared_field.sql` (shared_fields, field_key, curated ownership, track identity,
      pickup_facts, listen_events, contributor handles, field_drops, field_charts, import_kaist_seed, record_listen_event).
      Smoke: applies with/without PostGIS; seed dry-run 50 → apply 50 → re-run unchanged 50.
- [x] B2. TS domain (types, trackIdentity, rankings, search), demo (v3 state) + live repositories, AppProvider personal default + prefs migration.
- [x] C. Explore layout/routes (map home, place page, pickup page, desktop panel, URL `at`/`mood`/`q`/`list`/`win`, scroll memory). Commit 67c0200.
- [x] D. TrackList rows, Spotify embed player (PlayerProvider) + /api/activity, charts UI (Activity.tsx).
- [x] E. Tests (SQL + unit + e2e), screenshots (docs/screenshots/kaist), docs (README, CHANGELOG, docs/KAIST_FIELD_REPORT.md), zip.

- [x] F. Calm feeling (2026-12-03): app-added lavender palette + derived orbs, migration 0006, catalog v1.1 (55 picks),
      tests updated (148 unit/SQL, 30 e2e), docs. Colours pending designer review (`design/calm-review-strip.png`).

## Decisions
- Curated rows: `content_source='curated'`, `user_id NULL`, unique `seed_key`, deterministic UUIDv5(seed key) shared by demo/live.
- Route ids: hubs use catalog key (`/explore/places/kaist-duck-pond`), user places use place id.
- Boundary `kaist-beta-2026-12-v1` is an app-defined provisional service area (needs basemap review before live).
- Activity: `/api/activity` (server) with daily-rotating HMAC visitor cookie, `ACTIVITY_SECRET`; DB stores its SHA-256.
