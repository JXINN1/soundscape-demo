# Soundscape Field 04 — Implementation report

Branch `field04-upgrade` on top of the previously deployed version (commit `7151d51`). The existing repo was upgraded in
place: the capture/recognition engine, the repository pattern, Demo/Live modes, the RLS model and the research-event
pipeline were kept and extended. No mockups — every screen below is the running app.

## 1. What changed

| Area | Result |
|---|---|
| Navigation | **Explore / Capture / My archive** (desktop header + mobile bottom bar with emphasized Capture). Old URLs redirect: `/map → /archive/map`, `/playlists → /archive/collections`, `/premium → /products`. `/` → `/explore`. |
| Sound Field | React + SVG. Real straight-line distance → radial position on a square-root scale (rings at 25/50/75/100 % of the radius, labeled in meters). Angle = hash of the place id, nudged only *outward* or sideways to avoid overlap — never a compass bearing, and the UI says so. Deterministic. Up to 18 place markers (+N in list). Representative color = most frequent feeling; mixed places get a proportional multicolor ring; stacked record = several Drops. Separate phone viewBox (420×560) keeps labels readable. Field / list toggle. |
| Drops | Moment Drop (1 song or an unidentified moment) and Playlist Drop (3–5 songs). Publish sheet with explicit "Exactly what will be public" preview. Public place = catalog venue or coordinates rounded to ~100 m. Context (heard here / left for this place / …) labeled as self-reported. |
| Pickups | Choose songs, optional private feeling + reflection. Atomic and idempotent (request id; DB unique constraints). Picked-up memories store the Drop's public place as *source*, never the collector's location. Withdrawn Drops vanish from discovery; existing pickups remain. |
| Public pages | `/drop/[id]` for visitors (server metadata for link previews in Live mode), owner withdraw, report (one per user; auto-hide at threshold), share card (PNG/SVG, public fields only) + copy link. |
| Identify later | Save a moment with no song; "To identify" tab; add the song later (time/place/feeling/note unchanged). Correcting a recognized song clears provider ids/links. |
| Photos | One per memory. Re-encoded in the browser (removes EXIF incl. GPS), ≤1.8 MB JPEG. Demo: IndexedDB. Live: private `memory-photos` bucket with signed URLs; a public copy only if the person ticks "Include my photo" on a Drop. |
| Archive | Stats, My Musical World (feeling clusters), My Places (Leaflet; picked-up items dashed at the source place), automatic collections (This week, Journey, Calm, Late night, Found on Soundscape, semester, per feeling, per place), playlists by criteria or by hand — **no paywall, no monthly counter**, rename/reorder/remove/copy tracklist, rule-based recommendations with stated reasons. |
| Memory Album | Select memories → title & original generated cover (3 variants) → preview → **Download HTML** (self-contained, works offline) or **Print / Save as PDF** (browser print dialog). Proposed products page: interest only, no checkout, nothing charged. |
| Appearance | Field 04 tokens; Day / Night / Auto (06:00–17:59 Day). Inline boot script sets `data-theme` before first paint (no flash). Inter variable font (self-hosted via @fontsource). |
| Auth | Guest-first: browsing never creates a session; the anonymous session is created lazily on first save/pickup/publish. Settings → "Save my archive" links an email to the same user (`updateUser({email})`); "Email me a link" signs in elsewhere. |
| Recognition budget | `consume_recognition_quota_v2()` reads per-user daily + monthly caps, a global monthly budget and a minimum interval from `prototype_config`. The legacy function ignores any client value and delegates. `/api/recognize` maps reasons to clear messages. |
| Database | `0002_field04_shared_world.sql` (additive: new nullable columns, new tables `places, drops, drop_items, pickups, pickup_items, reports, recognition_monthly, recognition_global`, RLS + revoked default grants on every new table, SECURITY DEFINER RPCs with `search_path` pinned). PostGIS spatial path when available, haversine fallback otherwise. `0003_storage_photos.sql` (buckets + owner policies; no-op without the storage schema). |
| Analytics | New events: explore_opened, location_changed, distance_filter_changed, drop_opened/published/withdrawn/reported, pickup_completed, share_link_copied/opened, memory_opened, archive_revisited, collection_generated, album_previewed/exported, listening_link_opened, account_link_started (plus the existing capture events; `soundmark_saved` now records hasTitle/hasPhoto/identified). No coordinates, notes, audio or photos in events. Visitors may log only 5 public events. |
| Place suggestions | Optional Kakao Local proxy (`/api/places`, server-only key) + small KAIST catalog + the person's own place names. Always shown as candidates to confirm. |
| Dependencies | Next.js 16.4.2 → **16.4.6** (patch; `npm audit` reported advisories for 16.4.2, 0 after). Inter replaces Figtree. Test-only: PGlite + PGlite-PostGIS. |

## 2. Verification actually performed (2026-11-30, this environment)

Log: `docs/verification-log.txt`.

| Command | Result |
|---|---|
| `npm ci` | ✅ 0 vulnerabilities |
| `npm run typecheck` | ✅ |
| `npm test` | ✅ 6 files, **78 tests** |
| `npm run build` (with sentinel `AUDD_API_TOKEN`/`KAKAO_REST_API_KEY`) | ✅ |
| `npm run check:secrets` | ✅ 30 client files × 7 patterns, none found; sentinels also absent from prerendered server pages |
| `npm run test:e2e` | ✅ **17 tests** (Chromium, Pixel-7 profile, demo mode, `next start`) |

What the unit/SQL tests cover (in-process Postgres via PGlite, run twice: with PostGIS and with the haversine fallback):
RLS isolation; anon role can't read private tables; clients can't forge pickups/sample provenance or edit song
identity directly; identify-later; playlists unlimited + idempotent; recognition budget from config (client cap
ignored; min interval); Drop publish → nearby → pickup (2 of 3, retries don't duplicate, untrusted links dropped);
withdrawal; reports threshold; filters; PostGIS vs haversine give the same distances; **migration preservation** (data
written by the old schema survives 0002+0003, old users keep working, 0002 re-applies cleanly). Domain: field layout
determinism / in-bounds / no overlap (300 m–3 km, desktop and phone), grouping & color rule, collections, dedupe,
recommendations, album HTML (only selected, escaped), share card (no private fields), theme rule, demo repo (publish,
pickup idempotency, withdraw, sample isolation, v1→v2 data upgrade, photo lifecycle).

E2E (browser): manual capture with title/feeling/photo (stored JPEG verified to contain **no EXIF/GPS/camera tag**);
same song twice = two memories; identify later → identify; publish Playlist Drop with preview → public page shows only
public fields → appears on Explore → pick up 2 of 3 → Picked Up tab → withdraw → gone from Explore, pickups kept; sample
field pickup goes to Sample collection; 4 playlists with no paywall; album HTML export contains only the selected
memory; Night persists across reload and is set before hydration; location denied → unplaced + Explore still works;
mic recording → demo "recognition unavailable"; cancel sends nothing; mocked AudD match → correction clears links;
research export contains new events and no coordinates; **no horizontal overflow at 360/390/402/768/1280 px** on 10
routes.

Visual check: screenshots in `docs/screenshots/` were taken from the running build and inspected. Issues found and
fixed during that review: Sound Field markers overlapping (→ square-root radial scale, short labels, reserved ring-label
column, least-overlap fallback, stricter test), Musical World clusters overlapping (→ staggered two-row layout), header
nav wrapping on narrow pages, desktop sheets pinned to the left (→ centered).

## 3. Working · simulated · not verified

**Working and verified here (Demo mode + SQL in PGlite):** everything in section 2.

**Simulated / fictional by design (labeled in the UI):**
- Sample Drops and sample memories are fictional fixtures (real song titles, invented listeners and stories). They only
  appear in the Sample collection and can never be mixed with real community data.
- Demo mode's "shared field" is this browser only.
- Proposed products: interest buttons only; no payment, no order.
- KAIST catalog coordinates are approximate (marked "approximate"); verify on site before a study.

**Not verified in this environment (no credentials / network allow-list):**
- Live mode against a real Supabase project: anonymous sign-in, email linking/confirmation emails, Storage uploads and
  signed URLs, `storage.objects` policies in 0003 (0003 runs as a no-op in PGlite because there is no storage schema),
  RPC behavior through PostgREST. The SQL itself is tested; the hosted wiring is not.
- Real AudD recognition (only a mocked response in E2E) and the real AudD plan limits.
- Kakao Local responses (route + key handling built; no key or network here).
- OpenStreetMap tiles: blocked in this sandbox, so My Places screenshots show the "tiles couldn't load" fallback with
  markers; the basemap filters for Day/Night were not visually verified.
- Real phones (iOS Safari / Android Chrome), camera-roll HEIC photos, real geolocation accuracy, native share sheet.
- Vercel deployment of this version.

## 4. Safe rollout

1. Create a **dev** Supabase project → run 0001, 0002, 0003 → set env vars on a Vercel Preview → run the README's
   real-device checklist with two phones.
2. Back up production → apply 0002 then 0003 in the SQL editor (they're additive and re-runnable) → set
   `prototype_config` limits to match your AudD plan → set Site URL / Redirect URLs → redeploy production.
   Production was **not** touched by this work.
