# Changelog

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
