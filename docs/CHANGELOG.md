# Changelog

## kaist-field — 2026-12-03 (docs/kaist-handoff/01_CLAUDE_PROMPT_EN.txt)

One KAIST Shared Field + one personal Archive. See docs/KAIST_FIELD_REPORT.md for the full report.
- Map-first `/explore` with Pick up / Drop dock; `/explore/places/[placeId]`; `/explore/pickup` (search + lists); desktop map + panel.
- 50 real songs at 10 hubs as Soundscape Picks (curated provenance, deterministic ids, admin-only importer, validator).
- Per-item pickups into the personal Archive (no duplicates, partial playlists, restore without re-counting).
- Public sharing limited to the KAIST service area (server-validated); private capture anywhere.
- Activity-based lists with explicit definitions (TS + SQL mirror); one official Spotify embed with event-based play counts.
- Migration `0005_kaist_shared_field.sql` (additive), seed `supabase/seed/kaist_beta_v1.sql`.
- Not verified here: real Spotify playback, real OSM tiles / anchor positions, Supabase/Vercel deployment.

## mood-v2 — 2026-12-02 (design/mood-kit-v2/HANDOFF.md)

**Changed**
- Orbs: v1 baked pins (`public/mood/pins`, `master`) removed. Orbs are now rendered from the kit's 28 colour layers
  (2048², Normal blend) by a 1:1 TypeScript port of `reference/soundscape-mood.js`: progressive edge blur (3.83 % of
  the diameter, Romantic 7.66 %), grain 6 % at 1 texture px = 1 device px, cached per emotion/depth/size/DPR.
  Smaller colour-layer tiers (1024/512/256) are Lanczos downsamples of the originals so small pins never decode 2048².
- Depth 1–4 replaces random variants: places, map clusters, zones, collections, playlists and Musical World clusters
  use the kit's depth rule (count + share of the dominant feeling); single songs/memories/Drops use the base orb (3).
  Collection covers now use their memories' dominant feeling (no more grey covers).
- Night theme = "Cream at night": bg `#241C17`, surface `#2E251F`, text `#FFF6EF` … straight from palette.json.
  Dots/bars/legends use core(depth 4); selection rings use core(depth).
- Explore opens on a **Map** (Field and List views kept). Stages follow the visible map width: > 3 km feeling zones +
  area labels (tap to zoom in) · 0.8–3 km cluster pins (orb 48 + two feelings behind, badge = places) and single
  pins (orb 40) · < 0.8 km place pins (orb 56, halo 76, song-count badge 1–99/99+, Geist Mono name label). Zones fade
  3.0 → 2.2 → 0.8 km, pins fade in 2.6 → 2.2 km; zones blend `multiply` 90 % (Day) / normal 80 % (Night).
  "Explore this area" re-centres the search after panning away.
- My Places uses the same stages (memories grouped per spot; a spot with several memories lists them).
- Base map: OSM tiles toned to the palette's basemap colours with an SVG colour table (no paid vector style — the
  kit leaves that decision open).
- Memory Album: recipe B art from the selected memories' feeling mix — live cover preview, Day/Night choice, PNG
  downloads of the cover (2048²), share card (1080×1920) and banner (1920×1080); the HTML album opens with the banner.
- `/lab/mood` (Settings → Research tools → Mood kit review) draws the kit's review sheet and album examples live.

**Verified (2026-12-02, this environment)**
- Pixel parity with the kit (`scripts/mood-parity.mjs`): album examples 18/18 identical (MAE 0.00); orb review sheets
  Day/Night MAE 0.05 (PSNR 58.9 dB — the difference comes from the pre-downsampled colour-layer tiers).
- `reference/example/` served over http renders all 7 images with no errors (only a missing favicon).
- typecheck · unit/DB tests · build · secret scan · E2E (see docs/verification-log.txt).
- Screenshots use a synthetic map tile, because OpenStreetMap is blocked in this sandbox; the real tile toning was
  not seen here.

**Not included**
- Floating "pill" player (the app has no in-app playback; songs open in Spotify/Apple Music).
- Restyled vector base map (needs a MapTiler/Mapbox account — decision open in the kit).
- Korean fallback font choice (system Korean fonts are used after Geist).

## mood-layer — 2026-12-01 (design/mood-kit/HANDOFF.md)

**Changed**
- Feelings: Sad · Anger · Romantic · Happy · Nostalgic · Excited, plus Unspecified (no feeling). Calm and Bittersweet
  are retired; existing data with those values is kept as stored and shown as Unspecified. One source of truth:
  `src/lib/domain/emotions.ts`.
- Place pin = the designer's grain orb for the place's most-recorded feeling (songs counted; ties → most recent;
  Unspecified only if nothing else). Variant 1–4 fixed per place id (FNV-1a), retina @2x/@3x, never filtered.
- Place sheet on Explore: place name, distance · songs, dominant feeling chip, MOOD MIX bar, every Drop left there.
- Orbs replace generated covers for song/memory thumbnails, My Places markers and My Musical World clusters
  (memory detail keeps real album art when the recognition service provided it).
- Day `#FFF6EF` / Night `#212121` palette from tokens/theme.css; flat cards (no shadows), radii 24/16/10, achromatic UI.
- Geist Mono for titles, place names, pin labels, chips, eyebrows; Geist for body text (package `geist`, replaces Inter).
- DB: `0004_mood_layer.sql` (additive, re-runnable).
- Edit loop: `scripts/ss/try.sh | keep.sh | drop.sh | undo-last.sh | status.sh`, guide in `docs/EDITING.md`.

**Not included**
- The floating "pill" player from the handoff: the app links out to Spotify/Apple Music and has no in-app playback,
  so a player bar would be decoration without a function. Can be added with real 30-second previews later.

**Verified here:** npm ci · typecheck · 86 unit/DB tests (7 files) · build · secret scan · 18 E2E tests ·
screenshots in Day/Night (desktop + 390 px). Not verified here: Vercel Preview itself, real devices, OSM tiles.
