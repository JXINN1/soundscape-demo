# Changelog

## accounts + own place names — 2026-12-04

- **Sign-in screen first**: soundscape wordmark on a soft mood-palette gradient (calm/romantic/happy/sad depth-2
  cores; Day and Night), Sign in / Create account tabs. Create account = ID (3–20, a–z 0–9 . _ -) + password (8–72)
  twice. Every page is behind it (design-review `/lab` stays open); the URL is kept, so a shared Drop link opens
  right after signing in. Settings → Account shows the signed-in ID and Sign out.
- **Live**: Supabase Auth email+password with an internal address `<id>@NEXT_PUBLIC_ACCOUNT_EMAIL_DOMAIN`
  (needs "Confirm email" OFF). No migration: RLS already scopes every personal row to `auth.uid()`. No automatic
  guest sessions any more (writes need an account). Not exercised against a real Supabase project here — verify with
  one test account on the Preview/production before sharing (see the deploy guide).
- **Demo/Preview**: accounts in this browser only; passwords PBKDF2-SHA-256 (120k) hashed; each account has its own
  storage key; the first account on a browser takes over pre-account demo data.
- **Drop → Public place**: the preset KAIST hub options are gone; "Here, where this memory was saved" or "Choose a
  public place on the map", with an optional free **Place name** (empty → "A spot at KAIST").
- `reset_study_data.sql`: optional line to also remove test ID accounts.
- Verified: typecheck, 169 unit/SQL tests (5 new account tests), build, 34 e2e (new: sign-in/sign-up/sign-out with
  separate Archives, wrong password, password mismatch; optional place name), screenshots of the sign-in screen
  (phone Day/Night, desktop).

## per-song depth — 2026-12-04

Problem (compared with try/mood-layer and try/mood-v2): every single song/memory/Drop drew the same base orb
(depth 3) per feeling; KAIST hubs (5–6 songs, ~2 of the dominant feeling) all fell to the kit's palest depth 1;
My Musical World used the count rule, so small groups were depth 1–2 and looked washed out in Day; one-tap pickups
saved no feeling, so the Picked Up list was all Unspecified. mood-layer varied by hashing each item into one of 4
designer variants — that is where its variety came from.

- **Per-song depth** (`src/lib/mood/intensity.ts`): words first (the person's note/reflection, memory title, Drop
  message/title, curator note — English + Korean intensifiers, softeners and feeling words → depth 4/3/2/1), else
  a stable per-song shade (hash of song + feeling, weighted 15/25/30/30 % over depth 1–4). Same song + same feeling
  = same colour everywhere. No feeling = depth 1 (whitish). The 55 picks spread 12/13/14/16 over depth 1–4.
  Spotify audio features (valence/energy) are closed to new apps since 2024-11-27, so they are not used.
- **Groups** (places on the map, My Places, collection covers, My Musical World): weighted mean of the dominant
  feeling's song depths, never lighter than the kit's count rule. Entries without a depth keep the kit rule exactly.
- **My Musical World**: cluster depth from its memories + up to 6 small orbs on the upper arc in each memory's depth.
- **Pickups keep the Drop's feeling** (one-tap and the pickup sheet, where it's preselected and can be changed or
  cleared). No migration: `pick_up_drop` already stores the feeling it is given.
- Album/memory-card recipe unchanged (it already mixes by share).
- Verified: typecheck, 164 unit/SQL tests (10 new), build, 32 e2e (+ pickup-feeling assertion), Day/Night screenshots
  of the map, Picked Up list and My Musical World.

## pre-preview fixes — 2026-12-04

- **Home header**: the full `soundscape.` wordmark, same component and size as the Archive header (was the small
  icon + "KAIST SHARED FIELD"). The field name stays as the page's screen-reader heading.
- **Map colours on phones**: the base map was toned by CSS `filter: url(#svg)` on Leaflet's tile pane, which
  Safari/WebKit (every iPhone browser) ignores on that GPU layer — phones showed default white OSM in both themes.
  Tiles are now recoloured in a canvas with the same palette tables (`src/lib/map/tone.ts`, `tonedTiles.ts`) on all
  three maps (field, My Places, pin picker); Day ↔ Night repaints without re-downloading. The SVG filter remains only
  for a tile server without CORS.
- **Drop → Choose a public place on the map**: a **My location** button on the pin picker puts the pin where you are
  (asked only when pressed; still draggable; outside-KAIST rules unchanged).
- **Capture with a location**: long nearby-venue chips wrap instead of widening the form past the phone screen
  (found while testing My location; pre-existing).
- **Calm in memory cards**: verified — cover/share card/banner mix Calm by share with other feelings in both themes
  (rendered and checked); unit test added.
- `supabase/maintenance/reset_study_data.sql`: clears test activity before the study (keeps the 55 Picks, hubs,
  settings, non-guest accounts); tested on in-process Postgres, including a second run and publish/pickup afterwards.
  Writing the test caught an ordering problem (memories must go before pickups) — fixed in the script.
- Verified: typecheck, 152 unit/SQL tests, production build, secrets scan, 32 e2e (new: phone tile tone in
  Day/Night, My location pin, no sideways scroll on capture). Real OSM tiles and real phone GPS were not available
  here — the tile tone was checked with a stand-in tile served with CORS like OSM's.

## calm — 2026-12-03

- **Calm is a feeling again** (filter chip, Drop/capture picker, search `calm`/`차분`/`잔잔한`, map zones, place mood mix).
  Mood kit v2 has six feelings; Calm is **app-added**: lavender blue cores `#C3C5E6 / #A6A9DA / #8A8ECD / #6E72B8`
  (depth 1–4). Its 4 orb layers are derived from the kit's Sad layers by an OKLCh transform
  (`scripts/mood-derive-calm.py` → `public/mood/orbs/*/calm-{1..4}.png`, `src/lib/mood/palette.calm.json`).
  `palette.json` stays byte-identical to the kit; `rules.ts` merges the extension. Pending designer review:
  `design/calm-review-strip.png` (Calm next to Sad and Nostalgic).
- Legacy memories/Drops saved as `calm` show as Calm again (data was never changed). `bittersweet` stays Unspecified.
- Catalog **kaist-beta-v1.1 — 55 picks**: Nuvole Bianche, A Walk, Weightless → Calm; Sunset Lover → Happy; 5 new
  Calm picks (Comptine d'un autre été — Duck Pond; Saturn — Outdoor Theater; Gymnopédie No. 1 — International Center;
  Intro (The xx) — East Stadium; Sweden (C418) — Sports Complex). Each new Spotify track page was read on 2026-12-03.
  Hubs now hold 5–6 picks; no pick is unspecified.
- Migration `0006_calm_feeling.sql` (additive, re-runnable); regenerated `supabase/seed/kaist_beta_v1.sql`.
- Map: with a feeling selected, the zoom caption moves to a second row on phones (the long caption used to overlap it).
- Verified here: typecheck, 148 unit/SQL tests (incl. v1 seed → 0006 → v1.1 seed upgrade path: inserted 5 / updated 4 /
  unchanged 46), production build, 30 e2e, screenshots of the Calm chip, map and Duck Pond page.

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
