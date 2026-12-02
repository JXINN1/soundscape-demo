# Soundscape — Field 04

*Every place has a soundtrack. Discover the songs and moments people leave behind, and keep the ones that stay with you.*

A mobile-first Next.js web app with three areas:

| | |
|---|---|
| **Explore** (`/explore`) | A shared, location-based **Sound Field** of public Drops. Distance from the center is real (square-root radial scale, rings labeled in meters); direction is arranged for readability and is never a compass bearing. Filters: distance (300 m – 3 km), feeling, time, Moment/Playlist. Pick up a Drop, share it, report it. Public page per Drop at `/drop/[id]`. |
| **Capture** (`/capture`) | Detect a song (AudD, server-side) or choose it yourself, or **identify later**. Add place (suggestions), title, feeling, private note and a photo (re-encoded on the device, EXIF/GPS removed). Then keep it private or **Drop it** on the shared field with an explicit public preview. |
| **My archive** (`/archive`) | My Moments / Picked Up / To identify / My Drops, **My Musical World** (feelings), **My Places** map (Leaflet), automatic collections and unlimited playlists (no paywall), rule-based recommendations, **Memory Album** (HTML export + print to PDF), proposed products (interest only, no checkout). |

**Mood layer v2** (design/mood-kit-v2/HANDOFF.md): feelings are Sad · Anger · Romantic · Happy · Nostalgic · Excited
(+ Unspecified). Orbs are rendered in the browser from the kit's colour layers (progressive edge blur + grain) at the
exact size and pixel density; depth 1 (light) → 4 (deep) follows how many songs a place holds. Explore opens on a map
with three zoom stages — feeling zones → cluster pins → place pins with song counts and names. Memory Album art is
the kit's recipe B (cover, 9:16 share card, banner). Day = Cream `#FFF6EF`, Night = Cream at night `#241C17`; all
values come from `src/lib/mood/palette.json` (the kit's tokens file). Fonts: Geist Mono + Geist. Design QA page:
`/lab/mood`.

**Making changes:** see [docs/EDITING.md](docs/EDITING.md) — `scripts/ss/try.sh` puts a change on its own branch and
Vercel gives it a Preview link; `keep.sh` publishes it, `drop.sh` discards it, `undo-last.sh` reverts the last publish.

- **Demo mode** (default, no credentials): everything stays in this browser (localStorage + IndexedDB for photos). The
  "shared" field contains only Drops published in this browser, plus clearly labeled **fictional** sample Drops.
- **Live mode**: Supabase Postgres + Auth + Storage. Visitors browse without an account; a private guest (anonymous)
  session is created lazily the first time they save or pick up something, and can later be linked to an email.

## Run locally (Demo mode)

Requires Node.js 20.9+ (tested on 22).

```bash
npm ci
cp .env.example .env.local      # NEXT_PUBLIC_APP_MODE=demo is the default
npm run dev                     # http://localhost:3000 → redirects to /explore
```

Microphone and geolocation need a secure origin. `localhost` counts as secure on the same computer; for a phone, use the
deployed HTTPS URL. Explore never requires location: pick KAIST / Seongsu / Hongdae or a point on the map.

## Checks

```bash
npm ci
npm run typecheck
npm test                     # unit + SQL tests: migrations, RLS, RPCs in in-process Postgres (PGlite, with and without PostGIS)
npm run build
AUDD_API_TOKEN=sentinel_audd KAKAO_REST_API_KEY=sentinel_kakao npm run build \
  && AUDD_API_TOKEN=sentinel_audd KAKAO_REST_API_KEY=sentinel_kakao npm run check:secrets
npx playwright install chromium   # skip if a Chromium is preinstalled (set PW_CHROMIUM_PATH)
npm run test:e2e                  # demo-mode browser flows against `next start` (run `npm run build` first)
```

## Live setup

> **Safety first.** Apply the new migrations to a **separate development Supabase project** first, run through the app
> there, and only then apply them to production. The migrations are additive (no table is dropped, existing rows are
> kept), but production changes should still be a deliberate, reviewed step — take a backup (Database → Backups) first.

### 1. Supabase

1. Create (or open) a project at supabase.com.
2. **Anonymous sign-in**: Authentication → Sign In / Providers → **Allow anonymous sign-ins** → Save.
3. **Email (for saving a guest archive)**: keep the Email provider on with **Confirm email** enabled.
   Authentication → URL Configuration: set **Site URL** to your deployed URL (e.g. `https://your-app.vercel.app`) and add
   `https://your-app.vercel.app/settings` (and `http://localhost:3000/settings` for local) to **Redirect URLs**.
   Supabase's built-in email sender is rate-limited and meant for testing; for a study, configure custom SMTP.
4. **Apply migrations in order** (SQL Editor → New query → paste → Run, one file at a time; or `supabase db push`):
   1. `supabase/migrations/0001_init.sql` (skip if your project already has it — e.g. the earlier deployed version)
   2. `supabase/migrations/0002_field04_shared_world.sql` — Drops, pickups, places, reports, recognition budget,
      new memory fields; RLS on every new table; RPCs.
   3. `supabase/migrations/0003_storage_photos.sql` — Storage buckets `memory-photos` (private, owner-only, signed URLs)
      and `drop-photos` (public read, owner write). It does nothing on a database without the Supabase `storage` schema.
   4. `supabase/migrations/0004_mood_layer.sql` — allows the new feelings (anger, romantic); legacy `calm` /
      `bittersweet` rows are kept as stored and shown as Unspecified. Re-runnable.
5. **PostGIS (optional, recommended)**: Database → Extensions → enable `postgis` **before** running 0002. With it,
   `nearby_drops` uses a geography column + GiST index; without it, an exact haversine fallback is used. Both return the
   same results (covered by tests). If you enable PostGIS later, re-run only the PostGIS block in 0002 (the
   `do $pg$ … $pg$;` statement under the "PostGIS" comment).
6. **Anonymous sign-in rate limit**: Authentication → Rate Limits (IP-based, 30/hour default). Raise it if many
   participants share one Wi-Fi. For a public link consider CAPTCHA (not included in this prototype).
7. Copy the **Project URL** and the **publishable key** (Project Settings → API Keys, `sb_publishable_…`; the legacy
   `anon` key also works). Never put the `service_role`/secret key in this app.

Server-side limits live in one row, `public.prototype_config` (edit in the Table Editor or SQL):

```sql
update public.prototype_config set
  recognition_user_daily_cap = 10,          -- per participant per day (Asia/Seoul)
  recognition_user_monthly_cap = 15,        -- per participant per month
  recognition_global_monthly_budget = 1000, -- all participants together; set to your AudD plan
  recognition_min_interval_seconds = 6,
  drops_user_daily_cap = 20,
  pickups_user_daily_cap = 100,
  report_hide_threshold = 3                 -- distinct reports that hide a Drop pending review
where id;
```

The browser never sends a cap; `/api/recognize` calls `consume_recognition_quota_v2()`, which reads these values.

### 2. AudD

Create an account at audd.io, copy the API token, and put it **only** in `AUDD_API_TOKEN` (server environment). The
browser posts the clip to `/api/recognize`; the route verifies the Supabase session, consumes quota atomically, then
forwards the clip to AudD. Audio is never stored.

### 3. Place suggestions (optional)

Set `KAKAO_REST_API_KEY` (Kakao Developers → app → REST API key; enable the Local API) to get address and nearby-venue
suggestions through the server route `/api/places`. The key never reaches the browser. Without it, suggestions come
from the small built-in KAIST catalog (approximate coordinates) and the person's own saved place names. Suggestions are
always candidates the person confirms.

### 4. Vercel (redeploy the existing project)

1. Push this code to the same GitHub repository (e.g. a branch → PR → merge, or directly to the deployed branch).
2. Project → Settings → Environment Variables (Production, and Preview if used):

   | Name | Value |
   |---|---|
   | `NEXT_PUBLIC_APP_MODE` | `live` (or `demo` for a credential-free demo) |
   | `NEXT_PUBLIC_SUPABASE_URL` | project URL |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable key |
   | `AUDD_API_TOKEN` | AudD token (**not** `NEXT_PUBLIC_`) |
   | `KAKAO_REST_API_KEY` | optional |
   | `ENABLE_PROTOTYPE_TEST_TOOLS` | `true` for moderated sessions |

   `RECOGNITION_DAILY_CAP` from the previous version is no longer read — you can delete it.
3. **Redeploy** after changing variables — `NEXT_PUBLIC_*` values are baked in at build time.
4. Deployment Protection: participants can't open a URL protected by Vercel Authentication. Use the production domain
   or turn protection off for it. Data access is still protected by RLS.
5. Open the production URL in a private window: `/explore` loads without login and without creating an account; a Drop
   link (`/drop/…`) opens for a visitor.

`DEMO_ALLOW_RECOGNITION=true` lets a **local** demo build call AudD without Supabase (no auth, no quota) — never set it
on a deployment.

## Privacy & data rules

- New memories are private. A Drop publishes only the fields chosen in the publish preview; private notes, exact
  coordinates and capture details are never published. Public places are either a catalog venue or coordinates rounded
  to 3 decimals (≈100 m). The source memory id is never exposed.
- A pickup stores the selected songs, the source Drop's public title/place/alias, and the person's own feeling and
  reflection — **not** where the person was. On My Places it appears at the Drop's public place with a dashed marker.
- Withdrawing a Drop removes it from discovery; existing pickups stay with the people who collected them.
- Reports: one per person per Drop; at the threshold the Drop is hidden pending review.
- Photos: re-encoded in the browser (EXIF/GPS removed). Memory photos are private (signed URLs); a Drop photo is copied
  to the public bucket only if "Include my photo" is ticked.
- Research events contain no audio, coordinates, notes or photos. Visitors can only log a short list of public events.

## Structure

```
src/app/                 explore · drop/[id] · capture · archive (+ map, collections, collections/[id]) · memory/[id]
                         playlists/new · playlists/[id] · edition (Memory Album) · products · settings · songs
                         api/recognize (AudD) · api/places (Kakao, optional)
src/components/          AppProvider, AppShell, explore/*, drops/*, capture/CaptureFlow, archive/*, map/*, Sheet, ui
src/lib/domain/          types, emotions, drops (grouping), fieldLayout, collections + recommendations, matching, time
src/lib/repo/            Repository interface → DemoRepository (browser) | LiveRepository (Supabase); sampleField
src/lib/                 appearance, album, shareCard, coverArt, photos/*, places/*, capture/*, recognition/*
src/fixtures/            fictional sample memories and sample Drops (dates relative to today)
supabase/migrations/     0001 init · 0002 shared world · 0003 storage
tests/unit, tests/e2e    vitest (+ PGlite/PostGIS) and Playwright
docs/                    IMPLEMENTATION_REPORT.md, screenshots/
```

## Real-device checklist (deployed HTTPS URL)

Play music from a **separate** speaker — a phone can't capture another app's audio on itself.

| # | iPhone Safari | Android Chrome | Check |
|---|---|---|---|
| 1 | ☐ | ☐ | Open signed out: Explore loads, no login wall, no location prompt until you tap "Use my current location" |
| 2 | ☐ | ☐ | Detect a song → mic prompt → ~10 s → correct title/artist; quota message after the cap |
| 3 | ☐ | ☐ | Identify later → appears under "To identify" → add the song later |
| 4 | ☐ | ☐ | Add a photo from the camera roll → saved; Drop photo shows no location in a metadata viewer |
| 5 | ☐ | ☐ | Publish a Drop → second phone sees it on Explore and on `/drop/…` → picks up 2 of 3 songs |
| 6 | ☐ | ☐ | Withdraw on phone 1 → disappears for phone 2; phone 2 keeps its pickups |
| 7 | ☐ | ☐ | Save archive to email → confirm link → sign in on another device → same archive |
| 8 | ☐ | ☐ | Day/Night/Auto: no flash on reload; Auto switches at 18:00 |
| 9 | ☐ | ☐ | Memory Album → Download HTML opens offline; Print → Save as PDF |
| 10 | ☐ | ☐ | Two phones can't see each other's private memories, notes or photos |
