# Changelog

## board names and points breakdown — 2026-12-27

- **Your own board name** (migration **0010**, apply with `db push`): "Change name" on My rank sets the name shown in
  every period (1–24 characters, unique ignoring case, starter names refused, registered accounts only). Before, the
  board showed the alias typed on your latest Drop — and the Drop sheet remembered that alias per browser, not per
  account, so a name typed under one account could appear on another's Drops. The alias is now remembered per account.
  Login IDs are never published automatically; the name field is only pre-filled with yours.
- **Points breakdown** on My rank: Drops left ×2 + songs I picked up ×1 + picked up by others ×3 = the period's
  points, the same numbers the database ranks by. The Drops count on the board now counts published Drops only (as
  points always did).
- Preview: your starting line follows the same rule; ties go to the starter entry, as on the live board.

## activity points, original starter board, interactive keepsake previews — 2026-12-27

- **Ranking counts every real action** (migration **0009**, apply with `db push`): +2 per Drop left, +1 per song picked
  up, +3 per listener who picks up your Drop (registered accounts only). Pickup-only listeners now get a board handle.
  Weekly milestones move to 10 → +1 C and 30 → +2 C. Settlement uses the same points, so past weeks still in the
  8-week window can pay credits on the next wallet open.
- Starter rows back to their original numbers (yearly #1 = 74). Real listeners rank among them by points.
- "My Drops" section removed from the board; rules text and the 4-step strip updated to the new points.
- Pick up: Most played / Most opened have no time filter; equal counts break differently (latest play first vs.
  earliest open first), so the two lists don't mirror each other.
- **Printed album pre-order:** an interactive flip-book — your rendered cover, title page with stats and mood mix,
  tracklist with scan codes, a page per memory (date, place, feeling, scan to listen), back cover; tilt, page dots,
  Matte / Gloss finish.
- **NFC tag:** interactive tag studio — tilts with the pointer, sheen, six mood colours, engraving (14 chars), and
  "Try a tap" (a phone slides in and opens your album). Style, colour, engraving and quantity are saved with the request.

## live polish: no setup labels, real ranking only, order sheets, partners v2 — 2026-12-27

- **Pick up:** the "Soundscape Picks" list is gone (default list: Trending here). Seeded songs carry no badge or
  curator line anywhere (lists, song pages, Archive, sheets, place pages); they show place and context only. Lists show
  rank order without per-song counts; an empty list shows "Songs on the map" instead of a getting-started note.
  Top shared feeling: feeling + percentage only, no time window, no explanatory note. Settings keeps one neutral line
  that some map songs are selected by the team and never count toward rankings or credits.
- **Ranking:** the presentation sample switch is removed from the code — the live board is always real listeners +
  the 12 starter entries (disclosed in "How points and credits work"), even if `NEXT_PUBLIC_RANKING_SAMPLE` is still
  set. No "Preview" tags. Stats read "My Drops · Picked up · Listeners".
- **Pre-order / waitlists with contact details:** Printed album → Pre-order sheet (name, email or phone, a book
  mock-up of the selected album) → "Pre-order received"; NFC tag → style picker (keyring / card / sticker art),
  quantity, contact → waitlist. Partner offers ask for company + contact with live previews. No queue numbers.
  Cancelling always asks first ("Cancel your pre-order?"), then removes the entry and its contact details.
- **Partners page v2:** new hero and copy; interactive sample Place Insights report (periods, moods / time of day with
  heatmap / top songs / audience), interactive Featured Pick preview (map pin, Pick up row, song page — uses the
  company name typed in the sheet), sponsored-rewards preview, how it works, plans (Place Insights · Featured Pick ·
  Campus & Event, no "Pre-launch"), growth model, FAQ.

## partners page: example report, no queue numbers — 2026-12-24

- Removed the "field right now" number row and the per-place "insights unlock (0 so far)" list; added a clearly
  labelled **example** Place Insights report (feelings, hours, most-kept). Places that really pass the 3-listener
  floor still appear underneath with live numbers.
- Partner offers show "Interest registered — we'll be in touch" instead of waitlist positions/counts.

## starter entries: beta-sized numbers, no per-row tag — 2026-12-24

- The 12 fixed board entries now carry modest numbers (week ≤ 5, month ≤ 12, year ≤ 21 points) so the first real
  listeners pass them quickly; the per-row "Crew" tag is gone. One line under the ranking discloses that the board
  includes starter entries that never take credits; credits still go to the top three real listeners only.

## Soundscape Crew on the live board, offline waitlist sign-ups, sponsor slot — 2026-12-24

- **Live ranking = real listeners + Soundscape Crew.** The 12 fixed pacers keep their numbers per period and carry a
  "Crew" tag (no "Preview data" banner). Real listeners rank among them by their real points (they pass a Crew member
  only by beating its points). **Credits go to the top three real listeners** — Crew never earns; the board says
  "You're #2 among listeners — +60 C if you hold it at reset". `NEXT_PUBLIC_RANKING_CREW=0` shows listeners only.
  Requires `NEXT_PUBLIC_RANKING_SAMPLE` to be removed in Production.
- **Offline waitlist sign-ups:** `NEXT_PUBLIC_WAITLIST_OFFLINE` (JSON) adds sign-ups collected outside the app to the
  counts and positions, always labelled ("32 people waiting · incl. 31 offline sign-ups").
- **Business:** "Sponsor slot · open" on the ranking (→ partner offers); Wrapped's last slide pre-orders a printed
  album of the year (waitlist, records the year).
- Verified: typecheck; 197 unit/SQL tests (Crew merge, ties, listener rewards, offline parsing); live-mode build
  checked in a browser against a stubbed Supabase API (board, Crew tags, listener rewards, waitlist #32/#48); demo e2e.

## business & growth upgrade: working credits, invites, Wrapped, keepsakes, partners — 2026-12-24

**Top Contributors — now a working system** (migration **0008**)
- Credits are real in live mode: closed weeks/months/years settle automatically (idempotent ledger) — top three as
  before plus **weekly milestones for everyone** (3 points → +1 C, 10 → +2 C). Spend credits on **bonus song
  recognitions** (1, 3, 5 or 10), used only after your own daily/monthly limit and never past the beta's global
  budget. Settings shows the bonus left.
- Board v2: a 4-step "how it works" strip, milestone track, **My Drops** (each Drop's points this period and in
  total, "Leave a Drop"), wallet with bonus recognitions ready, invite card. The Pick up card shows **"+N new points"**
  since your last visit and the gap to your next milestone.
- Preview (demo): labelled sample listeners pick up your own Drops over the first minutes, so Drop → points → rank →
  milestone can be tried end to end; redemption stays simulated.

**Invite a friend** — `/invite/<code>` opens the sign-up with a welcome note; after the friend's first memory both
get +2 C (one invite per new account, ≤14 days old; inviter max 10). Share sheet or copy. On the board and in Settings.

**Soundscape Wrapped** (`/wrapped`, Archive banner in Dec–mid Jan) — a 6-slide year story from your own memories:
moments/songs/places/days, main feeling and mix, song and artist of the year, top place and month-by-month chart,
your music on the map (Drops, listeners who kept them, rank, credits), and a listening persona ("The Midnight
Drifter"). A 1080×1920 card to **share** (phone share sheet) or save.

**Sharing** — the album's share card can go straight to the share sheet (Instagram Stories, KakaoTalk…), with a
download fallback.

**Keepsakes & partners** (business model)
- "Keep it as something more" is now a real **waitlist** (NFC Memory Tag ₩9,900, Printed Memory Album from ₩19,900):
  your position and honest counts; from the album it records what you'd print (tracks, edition, theme). No orders,
  no payments.
- **`/partners` — Soundscape for places**: value for cafés/venues/events, live field numbers, **Place Insights** from
  public Drops (shown only from 3 distinct listeners at a place), partner offers with waitlist (Featured Pick
  ₩49,000/mo, Place Insights ₩29,000/mo, Campus & Event custom), and the growth loop + revenue streams.

Fixed: a date-dependent chart test (fixture times now pinned).
Verified here: typecheck; 195 unit/SQL tests (new: settlement once, milestones, redemption + bonus quota, global
budget, invites, waitlist privacy, Wrapped, insights floor, Preview simulation); live sentinel build + secret scan
(45 files, none found); seed validation; 42 e2e (new: ranking loop, invite between two accounts, Wrapped, waitlist,
partners). Screenshots in `docs/screenshots/2026-12-24/`. Not run against a real Supabase project here.

## sample-ranking switch for the live site — 2026-12-07

- `NEXT_PUBLIC_RANKING_SAMPLE=1` (Vercel env, Production) makes the **live** site show the same labelled sample
  board as the Preview — for the presentation — without touching the database: accounts, Archives, Drops and
  pickups stay real. Each signed-in account sees itself at #7 / 25 C; redeeming is simulated in that browser.
  Remove the variable and **Redeploy** → real ranking from `field_contributor_board`. No code change needed.
- Unit test for the switch (per-account wallet, simulated redemption).

## contributor ranking + interactive memory album — 2026-12-07

**Top Contributors (Explore → Pick up)**
- The old *Contributors* list tab is gone; a **Top Contributors** card sits between the feeling filters and the list
  tabs (trophy, "Share music. Earn credits. Make an impact.", my rank, my credits). Old `?list=contributors` links
  redirect to the new page.
- New page **`/explore/contributors`** (full page on phone, two columns on desktop, Day/Night): Weekly / Monthly /
  Yearly tabs, reset date + time left (Asia/Seoul), top-3 podium with mood avatars, ranked list (points, Drops,
  pickups received, unique collectors), My rank with progress to the next rank, last period's winners, My Credits
  wallet + reward history, reward table, "Coming soon" reward ideas (no partners claimed), How points work, and a
  contributor sheet with their public songs. Back returns to Pick up with its filters.
- **Points ≠ credits.** 1 point = a valid pickup of your community Drop by another registered user (self, repeat,
  anonymous and curated pickups excluded). The old 3-Drop threshold is removed. Top 3 earn credits:
  weekly 10/5/3 · monthly 30/20/10 · yearly 100/60/30. 1 credit = 1 bonus recognition.
- **Live** (production): real data only via `field_contributor_board` (migration **0007**, read-only). Credits are
  shown as pending; settlement and redemption are not enabled.
- **Demo / Preview**: a labelled preset board ("Preview data · sample contributors") — 12 fictional aliases with
  modest, consistent numbers per period; you start at #7 weekly / #9 monthly / #11 yearly with 25 C (earned 28,
  redeemed 3). Redeeming is simulated (balance + history in this browser; no recognition request, real limits
  unchanged). No invented previous-year winners (first beta year). Preview data never touches the API.

**Memory Album & share card**
- The album preview is now one composition in the album's own mood colours (no white cards): cover with a record
  peeking out, editorial title + date range, stats (songs/places/feelings/memories), a **feeling bar that filters the
  tracklist**, numbered rows (mood thumbnail in the song's depth, title/artist, feeling + place, Listen — Spotify
  player when there's a Spotify id, otherwise the official or a search link), rows that expand to the memory
  (note, photo, pickup provenance), and a feeling timeline whose dots open their track.
- **Share card 1080×1920 in three editions** — Mood (full-bleed gradient, stats, distribution, 5 featured tracks),
  Vinyl (sleeve + record, side A/B tracklist), Memory (photo frame + mood stamp + quote). Live previews in Day and
  Night; the PNG uses the chosen edition (`…_Share_Card_<edition>_<theme>.png`). Featured tracks: 3–5 songs,
  newest first, round-robin across feelings, no repeats. Stats and the bar now show the album's real distribution
  (the art still uses its top 3 feelings).
- **Private by default**: notes and photos appear in the HTML/print/card exports only when "Include my notes" /
  "Include my photos" are ticked (both off by default). The Memory edition uses your art and the song/place as its
  quote unless you opt in.
- **HTML album** redesigned to match: hero cover, stats, tap-to-filter feeling bar, numbered `<details>` tracklist
  with mood thumbnails and listen links, timeline, places; prints with every row open. Cover, banner and print
  exports kept.
- **Keep it as something more**: only **NFC Memory Tag** and **Printed Memory Album** (Soundscape Plus and the
  Digital Edition are removed).

Verified here: typecheck; 181 unit/SQL tests (new: board points/exclusions/Seoul periods/pending credits, preview
data consistency + wallet, album note privacy + tracklist, featured tracks); sentinel build + secret scan (42 files,
none found); seed validation; 37 e2e (new: ranking flow, desktop/night, album filter/expand/editions/privacy).
Screenshots in `docs/screenshots/2026-12-07/`. Not exercised against a real Supabase project here — apply 0007 and
check the board on the Preview first.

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
