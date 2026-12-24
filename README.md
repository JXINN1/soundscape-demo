# Soundscape — KAIST Shared Field

*Every place has a soundtrack. Discover the songs people leave around KAIST, and keep the ones that stay with you.*

One public field, one personal archive:

| | |
|---|---|
| **Explore** (`/explore`) | An immersive map of the **KAIST Shared Field** (the first and only active field in this beta): 10 campus hubs with **55 real songs curated as Soundscape Picks**, plus every listener's public Drop, on the same map. Feeling filter, search entry, and **Pick up / Drop** right under the map. Mood-kit v2 stages: far feeling zones → mid clusters → near place orbs with song counts. |
| **Place** (`/explore/places/[placeId]`) | Place header, mood mix, the curated "For this spot" picks and listeners' Drops as interactive track rows (Listen · Pick up · open). Full page on phones, right-hand panel beside the map on desktop. |
| **Pick up** (`/explore/pickup`) | Search registered public content (song, artist, place incl. Korean names, public notes, moods) and themed lists: Soundscape Picks, Trending here, Most picked up, Most dropped, Top shared feeling, Most played in Soundscape, Most opened on Spotify, Contributors — each with an explicit definition. |
| **Drop page** (`/drop/[id]`) | Public Drop detail with per-song Saved state, one official Spotify player, and a sticky Pick up on phones. |
| **Drop** (`/capture`) | Detect a song (AudD, server-side), choose it yourself or identify later; place, feeling, private note, photo. Saved **privately anywhere in the world**; publicly shareable at **any point inside the KAIST field**. |
| **Archive** (`/archive`) | The single personal archive: own memories and pickups (with their source attribution), To identify, My Drops, My Musical World, My Places, collections, playlists, Memory Album. |

- **Soundscape Picks** are editorial starter content — no fictional people, no invented visits or popularity. They're
  marked quietly ("Soundscape Picks · Curated for the KAIST beta"), can earn real pickups/plays, and never compete
  as a contributor. Catalog + evidence: `data/kaist-seed/` (10 hubs, 55 songs, sources, verification status).
- **Rankings count only real Soundscape activity** (definitions in `src/lib/discovery/rankings.ts`, mirrored by
  `public.field_charts`): distinct other-listener pickups, distinct contributor drops, play starts observed from the
  official Spotify embed, external opens — never fabricated counts, and nothing is ranked at zero activity.
- **Listening**: one lazily mounted official Spotify Embed (iFrame API). "Playing" and play counts only follow real
  `playback_started` / `playback_update` events; when the API is blocked, a plain official embed + exact link is shown
  and nothing is counted. Availability depends on the listener's account, region and browser.

**Mood layer v2** (design/mood-kit-v2/HANDOFF.md) is unchanged: tokens in `src/lib/mood/palette.json`, orbs rendered in
the browser, Day `#FFF6EF` / Night `#241C17`, Geist + Geist Mono. Design QA: `/lab/mood`.

**Making changes:** see [docs/EDITING.md](docs/EDITING.md).

- **Demo mode** (default, no credentials): this browser's storage. The 55 Soundscape Picks are built in (fixed ids and
  dates from the checked-in manifest); pickups, plays and your Drops stay in this browser and are labelled as such.
- **Live mode**: Supabase Postgres + Auth + Storage. Visitors browse without an account; a private guest (anonymous)
  session is created lazily the first time they save or pick up something.

## Run locally (Demo mode)

Requires Node.js 20.9+ (tested on 22).

```bash
npm ci
cp .env.example .env.local      # NEXT_PUBLIC_APP_MODE=demo is the default
npm run dev                     # http://localhost:3000 → redirects to /explore
```

Microphone and geolocation need a secure origin. `localhost` counts as secure on the same computer; for a phone, use the
deployed HTTPS URL. Explore never requires location: the KAIST field opens on its own and works from anywhere.

## Checks

```bash
npm ci
npm run typecheck
npm test                     # unit + SQL tests (PGlite, with and without PostGIS): migrations 0001–0008, RLS, RPCs, seed, charts
npm run seed:validate        # KAIST catalog: 10 hubs · 55 distinct songs · 5–6 per hub · ids · moods · boundary · generated files in sync
npm run build
AUDD_API_TOKEN=sentinel_audd KAKAO_REST_API_KEY=sentinel_kakao ACTIVITY_SECRET=sentinel_activity_secret_0123456789abcdef npm run build \
  && AUDD_API_TOKEN=sentinel_audd KAKAO_REST_API_KEY=sentinel_kakao ACTIVITY_SECRET=sentinel_activity_secret_0123456789abcdef npm run check:secrets
npx playwright install chromium   # skip if a Chromium is preinstalled (set PW_CHROMIUM_PATH)
npm run test:e2e                  # demo-mode browser journeys against `next start` (run `npm run build` first)
```

## Live setup

> **Safety first.** Apply the new migrations to a **separate development Supabase project** first, run through the app
> there, and only then apply them to production. The migrations are additive (no table is dropped, existing rows are
> kept), but production changes should still be a deliberate, reviewed step — take a backup (Database → Backups) first.

### 1. Supabase

1. Create (or open) a project at supabase.com.
2. **Study accounts (ID + password)** — the app opens on a sign-in screen; each person creates an account with an
   ID and a password (twice) and their Archive, Drops and pickups belong to that account (RLS on `auth.uid()`).
   Accounts are Supabase email+password users with an internal address `<id>@NEXT_PUBLIC_ACCOUNT_EMAIL_DOMAIN`
   (default `accounts.soundscape.app`; no mail is ever sent). Set **Authentication → Sign In / Providers → Email**:
   provider **on**, **Confirm email OFF** (otherwise sign-up returns no session). Anonymous sign-ins are no longer
   used and can be turned off. There is no password reset in this study build.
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
      `bittersweet` rows are kept as stored and shown as Unspecified. Re-runnable. (0006 brings Calm back.)
   5. `supabase/migrations/0005_kaist_shared_field.sql` — the KAIST Shared Field: `shared_fields` (versioned service
      area), `places.field_key`, curated provenance (`drops.content_source`, `seed_key`, `user_id` NULL only for curated
      rows), canonical track identity, durable per-item `pickup_facts`, `listen_events`, opaque contributor ids, and the
      RPCs `field_drops`, `field_charts`, upgraded `publish_drop` / `pick_up_drop` / `get_drop`, `record_listen_event`,
      admin-only `import_kaist_seed`. Additive and re-runnable; existing rows are kept (see the header of the file).
   6. `supabase/migrations/0006_calm_feeling.sql` — **Calm** is a selectable feeling again (lavender blue, app-added
      colours in `src/lib/mood/palette.calm.json`, pending designer review). Adds `calm` to `pick_up_drop`,
      `field_charts`, `import_kaist_seed` and lets the importer accept ≥ 50 Drops. No rows changed; old `calm`
      rows simply show as Calm again; `bittersweet` stays Unspecified. Additive and re-runnable.
   7. `supabase/migrations/0007_contributor_board.sql` — **Top Contributors** ranking: read-only RPC
      `field_contributor_board(field, 'week'|'month'|'year')`. 1 point = a pickup of your community Drop by another
      signed-in account (self, repeat, anonymous and curated pickups don't count; built on `pickup_facts`); Asia/Seoul
      calendar periods; top 3 get credits (weekly 10/5/3, monthly 30/20/10, yearly 100/60/30). No table is created or
      changed, nothing is written; credits are shown as *pending* in live mode (settlement/redemption not enabled yet).
      Additive and re-runnable. Demo/Preview mode shows labelled sample contributors instead and never calls it.
      On the live site, `NEXT_PUBLIC_RANKING_SAMPLE=1` shows that sample board too (e.g. for a presentation); remove
      it and redeploy to show real data.
   8. `supabase/migrations/0008_credits_invites_waitlist.sql` — **working credits**, invites and the keepsake/partner
      waitlist. New tables (`credit_ledger`, `recognition_bonus`, `invite_codes`, `referrals`, `waitlist_entries`,
      `credit_settlements`; RLS on, no direct client writes) and functions (`my_credit_wallet`, `redeem_credits`,
      `my_invite_code`, `accept_invite`, `my_contributor_drops`, `waitlist_state`, `join_waitlist`, `leave_waitlist`).
      Closed periods settle automatically the next time anyone opens their wallet (idempotent; the last 8 weeks,
      6 months and 2 years): top three as in 0007, plus weekly milestones (3 points → 1 C, 10 → +2 C). Invites: +2 C
      each once the friend saves a first memory (inviter max 10). 1 credit = 1 bonus recognition, spent only after the
      listener's own daily/monthly cap — never past `recognition_global_monthly_budget`. Replaces
      `consume_recognition_quota_v2` / `recognition_status` with compatible versions (same limits). Additive and
      re-runnable. Pause credits without touching balances: `update public.prototype_config set credits_enabled = false where id;`
   9. **Seed the 55 Soundscape Picks** (after 0006, on a development project first):
      - SQL Editor → paste `supabase/seed/kaist_beta_v1.sql` → Run. It calls `public.import_kaist_seed(…, false)`.
        Re-running is safe: it updates seed-owned text only, never deletes, never touches user data or engagement.
        To preview first, change the last argument to `true` (dry run — reports inserted/updated/unchanged, writes nothing).
      - Or from your terminal (service key stays in your shell, never in the app):
        `SEED_SUPABASE_URL=https://<ref>.supabase.co SEED_SUPABASE_SERVICE_KEY=… npm run seed:kaist -- --dry-run`, then add
        `SEED_CONFIRM_PROJECT_REF=<ref>` and use `--apply`.
      - **Upgrading a project that already has the v1 seed (50)**: apply 0006, then run the seed again. Expected:
        inserted 5 (new Calm picks), updated 4 (3 retagged to Calm, Sunset Lover → Happy), unchanged 46.
   8. **Listening activity (optional)**: choose a random `ACTIVITY_SECRET` (≥ 32 chars), set it in Vercel (server env),
      and store its hash once in the SQL Editor: `select public.set_activity_ingest_secret('<same value>');`

   > The KAIST boundary in 0005 (`kaist-beta-2026-12-v1`) is an **app-defined, provisional service area**, not the
   > official campus boundary. Review it on the real map before inviting participants; change it with
   > `select public.set_field_boundary('kaist', '<new version>', 'reviewed', '<GeoJSON polygon>'::jsonb);`
   > and update `src/lib/fields/kaist.ts` to match (a unit test compares them).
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
  report_hide_threshold = 3,                -- distinct reports that hide a Drop pending review
  credits_enabled = true,                   -- 0008: credit settlement + redemption on/off (balances are kept)
  invite_reward_credits = 2,                -- 0008: credits for each side of a rewarded invite
  invite_max_rewarded = 10                  -- 0008: rewarded invites per inviter
where id;
```

The browser never sends a cap; `/api/recognize` calls `consume_recognition_quota_v2()`, which reads these values.

### Before a study: clear test data

`supabase/maintenance/reset_study_data.sql` (SQL Editor → paste → Run) removes all test activity — memories, listener
Drops, pickups, play/open events, reports, research events, guest accounts — and keeps the 55 Soundscape Picks, the
hubs, the field, settings and non-guest accounts. One transaction; safe to re-run; the last result should read
`curated_drops = 55` and 0 for everything else. Empty the `memory-photos` and `drop-photos` Storage buckets first, and
check Database → Backups has a recent backup. Covered by `tests/unit/resetStudyData.test.ts`.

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
   | `ACTIVITY_SECRET` | optional, server-only (play/open counts) |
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
- Public sharing is limited to the KAIST field (validated on the server on the intended point, before ~100 m rounding;
  the rounded point is always kept inside the field). Private memories can be saved anywhere.
- Older Drops outside the field stay in their owner's history (owner can review/withdraw) but are not public any more.
- Search only sees public field content. Activity uses a random visitor id that changes daily (signed cookie scoped to
  `/api/activity`); no fingerprinting, no account. Raw activity rows are never readable by clients.

## Structure

```
src/app/                 explore (layout: persistent map) · explore/places/[placeId] · explore/pickup · drop/[id] · capture
                         archive (+ map, collections) · memory/[id] · playlists · edition · settings · lab/mood
                         api/recognize (AudD) · api/places (Kakao, optional) · api/activity (play/open ingest)
src/components/field/    ExploreLayout, FieldMap, FieldData, PlaceDetail, FieldDiscovery, Activity, PickupContext
src/components/player/    PlayerProvider (single official Spotify embed)
src/components/tracks/    TrackList / TrackRow
src/lib/fields/          geometry (point-in-polygon, public rounding), kaist (field def), seedCore (adapter/validator), generated seed
src/lib/discovery/       entries, search, rankings (chart definitions), trackIdentity
src/lib/repo/            Repository → DemoRepository (browser, v3 state) | LiveRepository (Supabase)
data/kaist-seed/         the researched catalog (evidence) · SOURCE_AUDIT · TRACK_CATALOG
supabase/migrations/     0001 init · 0002 shared world · 0003 storage · 0004 mood layer · 0005 KAIST Shared Field · 0006 Calm
supabase/seed/           kaist_beta_v1.sql (generated; calls import_kaist_seed)
scripts/seed-kaist.mts   seed:validate / seed:kaist (--emit, --dry-run, --apply)
tests/unit, tests/e2e    vitest (+ PGlite/PostGIS) and Playwright
docs/                    KAIST_FIELD_REPORT.md, kaist-handoff/, screenshots/
```

## Real-device checklist (deployed HTTPS URL)

Play music from a **separate** speaker — a phone can't capture another app's audio on itself.

| # | iPhone Safari | Android Chrome | Check |
|---|---|---|---|
| 1 | ☐ | ☐ | Open signed out: the KAIST map loads with 10 places, Pick up / Drop visible, no login wall, no location prompt |
| 2 | ☐ | ☐ | Detect a song → mic prompt → ~10 s → correct title/artist; quota message after the cap |
| 3 | ☐ | ☐ | Identify later → appears under "To identify" → add the song later |
| 4 | ☐ | ☐ | Add a photo from the camera roll → saved; Drop photo shows no location in a metadata viewer |
| 5 | ☐ | ☐ | Publish a Drop inside KAIST → second phone sees it on the map and on `/drop/…` → picks up 1, then the other 2 |
| 5b | ☐ | ☐ | Listen to a Soundscape Pick: official player appears, “Playing” only after you press play; Most played shows 1 |
| 5c | ☐ | ☐ | Try to share a memory saved off campus → explained, memory stays private |
| 6 | ☐ | ☐ | Withdraw on phone 1 → disappears for phone 2; phone 2 keeps its pickups |
| 7 | ☐ | ☐ | Save archive to email → confirm link → sign in on another device → same archive |
| 8 | ☐ | ☐ | Day/Night/Auto: no flash on reload; Auto switches at 18:00 |
| 9 | ☐ | ☐ | Memory Album → Download HTML opens offline; Print → Save as PDF |
| 10 | ☐ | ☐ | Two phones can't see each other's private memories, notes or photos |
