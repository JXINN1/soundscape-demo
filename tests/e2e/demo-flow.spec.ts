import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { KAIST_SEED_DROPS } from "../../src/lib/fields/kaistSeed.generated";

/**
 * Demo-mode end-to-end checks (KAIST Shared Field build). These never exercise real AudD recognition or real
 * Spotify playback: the "matched" case intercepts /api/recognize, and the player test replaces Spotify's iFrame API
 * script with a local stand-in that emits playback events — both are client-flow checks only.
 * Demo mode: the 50 curated picks are built in; pickups, plays and Drops stay in this browser.
 */

const SEONGSU = { latitude: 37.5446, longitude: 127.0557 };
const KAIST = { latitude: 36.37112, longitude: 127.36488 }; // an arbitrary in-field point (not a hub)
const PHOTO = path.join(__dirname, "fixtures", "photo-with-gps.jpg");
const SHOTS = "test-results/screens";
const ALBUM_PHOTO = path.join(__dirname, "fixtures", "album-photo.jpg");
const SEED_IU = KAIST_SEED_DROPS[0]; // Through the Night — IU · Duck Pond

// 1×1 cream PNG for map tiles: tests never depend on the OSM tile server
const TILE_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4/+/ffwAJ+wP9BUMwUQAAAABJRU5ErkJggg==", "base64");

const TEST_PASSWORD = "listen-here-42";
/** demo data of the signed-in test account (each account has its own key) */
const readDemoData = (page: Page) => page.evaluate(() => localStorage.getItem("soundscape.demo.v3:" + localStorage.getItem("soundscape.demo.account")));

/** Create a study account through the real sign-in screen (shown on any page while signed out). */
async function signUpUI(page: Page, id = `tester${Math.floor(Math.random() * 1e6)}`) {
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("ID").fill(id);
  await page.getByLabel("Password", { exact: true }).fill(TEST_PASSWORD);
  await page.getByLabel("Confirm password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("tab", { name: "Create account" })).toHaveCount(0);
  return id;
}

async function fresh(page: Page, start = "/capture", opts: { account?: boolean } = {}) {
  // OSM serves tiles with CORS (the toned tile layer reads their pixels); the stub does the same
  await page.route(/tile\.openstreetmap\.org/, (r) => r.fulfill({ body: TILE_PNG, contentType: "image/png", headers: { "access-control-allow-origin": "*" } }));
  await page.route(/open\.spotify\.com/, (r) => r.abort()); // the sandbox has no Spotify; real playback is not claimed
  await page.goto("/settings");
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
    indexedDB.deleteDatabase("soundscape-photos");
  });
  if (opts.account === false) return;
  await page.reload();
  await signUpUI(page);
  await page.goto(start);
}

async function manualCapture(page: Page, title: string, artist: string) {
  await page.goto("/capture");
  await page.getByRole("button", { name: "Choose a song" }).first().click();
  await page.getByLabel("Song title").fill(title);
  await page.getByLabel("Artist").fill(artist);
  await page.getByRole("button", { name: /^Continue/ }).click();
  await expect(page.getByText("Chosen by you")).toBeVisible();
}

async function saveManual(page: Page, title: string, artist: string) {
  await manualCapture(page, title, artist);
  await page.getByRole("button", { name: /Save Soundmark/ }).click();
  await expect(page.getByText(/Saved to My Archive/)).toBeVisible();
}

const rowList = (page: Page, name: string | RegExp) => page.getByRole("list", { name });

test.describe("personal capture → keep private → archive", () => {
  test.use({ geolocation: SEONGSU, permissions: ["geolocation"] });

  test("manual entry with title, feeling and a photo; EXIF is stripped; same song stays two memories", async ({ page }) => {
    await fresh(page);
    await manualCapture(page, "Test Song One", "Test Artist");
    await expect(page.getByText(/Current location saved/)).toBeVisible();
    await page.getByLabel(/Place name/).fill("Seongsu, Seoul");
    await page.getByLabel("Memory title (optional)").fill("First snow walk");
    await page.getByRole("group", { name: "How did this moment feel?" }).getByRole("button", { name: "Romantic" }).click();
    await page.getByLabel("Add a photo").setInputFiles(PHOTO);
    await expect(page.getByRole("button", { name: "Remove photo" })).toBeVisible();
    await page.getByRole("button", { name: /Save Soundmark/ }).click();

    await expect(page.getByRole("heading", { name: "First snow walk" })).toBeVisible();
    await expect(page.getByText("Saved to My Archive")).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/04_saved_mobile.png` });

    // The stored photo is a re-encoded JPEG: no EXIF block, no camera tag, no GPS IFD.
    const img = page.getByRole("img", { name: "Your memory photo" });
    await expect(img).toBeVisible();
    const bytes = await img.evaluate(async (el: HTMLImageElement) => {
      const b = new Uint8Array(await (await fetch(el.src)).arrayBuffer());
      return { exif: new TextDecoder("latin1").decode(b).includes("Exif"), cam: new TextDecoder("latin1").decode(b).includes("SoundscapeTestCam"), jpeg: b[0] === 0xff && b[1] === 0xd8 };
    });
    expect(bytes).toEqual({ exif: false, cam: false, jpeg: true });

    // Second occasion of the same song stays a separate memory
    await page.getByRole("button", { name: "Capture another moment" }).click();
    await manualCapture(page, "Test Song One", "Test Artist");
    await page.getByRole("button", { name: /Save Soundmark/ }).click();
    await page.getByRole("link", { name: "Keep it just for me" }).click();
    await expect(page).toHaveURL(/\/memory\//);

    await page.goto("/archive");
    await page.reload();
    await expect(page.getByRole("tab", { name: /My Moments · 2/ })).toBeVisible();
    // Both occasions are listed; the titled one shows its memory title first.
    await expect(page.getByRole("link", { name: /Test Song One/ })).toHaveCount(2);
    await expect(page.getByRole("link", { name: /First snow walk/ })).toHaveCount(1);
  });

  test("identify later → shows in 'To identify' → identify from the memory page", async ({ page }) => {
    await fresh(page);
    await page.getByRole("button", { name: "Identify later" }).click();
    await expect(page.getByText("An unidentified moment")).toBeVisible();
    await page.getByLabel("Memory title (optional)").fill("Busker by the station");
    await page.getByRole("button", { name: /Save Soundmark/ }).click();
    await expect(page.getByRole("heading", { name: "Busker by the station" })).toBeVisible();
    await page.goto("/archive?tab=later");
    await expect(page.getByRole("tab", { name: /To identify · 1/ })).toBeVisible();
    await page.getByRole("link", { name: /Busker by the station/ }).click();
    await expect(page.getByText("Song not identified yet")).toBeVisible();
    await page.getByRole("button", { name: "Identify this song" }).click();
    await page.getByLabel("Song title").fill("Found It");
    await page.getByLabel("Artist").fill("Street Singer");
    await page.getByRole("button", { name: "Save song" }).click();
    await expect(page.getByText("Found It — Street Singer")).toBeVisible();
    await page.goto("/archive?tab=later");
    await expect(page.getByRole("tab", { name: /To identify · 0/ })).toBeVisible();
  });
});


test.describe("map-first home", () => {
  for (const [w, h] of [[390, 844], [360, 800]] as const) {
    test(`fits one ${w}×${h} viewport: map, feeling chips, adjacent Pick up / Drop, scale + attribution; no sample switch`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await fresh(page, "/explore");
      await expect(page.locator(".mm-pin, .mm-zone-label").first()).toBeVisible();
      const doc = await page.evaluate(() => ({ sh: document.documentElement.scrollHeight, ih: innerHeight, sw: document.documentElement.scrollWidth, iw: innerWidth }));
      expect(doc.sh).toBeLessThanOrEqual(doc.ih);
      expect(doc.sw).toBeLessThanOrEqual(doc.iw);
      const pick = page.getByRole("link", { name: "Pick up" });
      const drop = page.getByRole("link", { name: "Drop" });
      const [a, b] = [await pick.boundingBox(), await drop.boundingBox()];
      expect(a!.height).toBeGreaterThanOrEqual(48);
      expect(Math.abs(a!.y - b!.y)).toBeLessThan(2); // side by side
      expect(a!.y + a!.height).toBeLessThanOrEqual(h);
      await expect(page.locator(".leaflet-control-scale")).toBeInViewport();
      await expect(page.locator(".leaflet-control-attribution")).toBeInViewport();
      await expect(page.getByText(/55 SONGS · 10 PLACES/)).toBeVisible();
      await expect(page.getByText(/sample|fictional|Switch to My memories/i)).toHaveCount(0);
      await expect(page.getByRole("navigation", { name: "Mobile navigation" })).toHaveCount(0); // no second bottom bar
      await expect(page.getByRole("link", { name: "Your Archive" })).toBeVisible();
      if (w === 390) await page.screenshot({ path: `${SHOTS}/01_home_390_day.png` });
    });
  }

  test("feeling filter explains matched/total; Pick up and search carry the context", async ({ page }) => {
    await fresh(page, "/explore");
    await page.getByRole("group", { name: "Filter the map by feeling" }).getByRole("button", { name: "Sad" }).click();
    await expect(page).toHaveURL(/mood=sad/);
    await expect(page.getByText(/SAD · 6 OF 55 SONGS · \d+ OF 10 PLACES/)).toBeVisible();
    await page.getByRole("link", { name: "Pick up" }).click();
    await expect(page).toHaveURL(/\/explore\/pickup\?mood=sad/);
    await expect(page.getByRole("button", { name: "Sad" })).toHaveAttribute("aria-pressed", "true");
  });
});

test("mobile place page: near pin → place page with 6 picks; track → Drop page; Back restores map view, feeling and scroll", async ({ page }) => {
  await fresh(page, "/explore?mood=nostalgic&at=36.368300,127.362000,17.75");
  await expect(page.getByText(/NEAR · 0\.\d KM WIDE/)).toBeVisible();
  const before = new URL(page.url()).searchParams.get("at");
  const pin = page.locator(".mm-near").filter({ hasText: /Duck Pond/i }).first();
  await expect(pin.locator(".mm-badge")).toHaveText("2"); // 2 of Duck Pond's 6 songs are Nostalgic (filtered count, not the total)
  await pin.click();
  await expect(page).toHaveURL(/\/explore\/places\/kaist-duck-pond\?mood=nostalgic/);
  await expect(page.getByRole("heading", { level: 1, name: "Duck Pond · KAIST" })).toBeVisible();
  await expect(page.getByText("2 of 6 songs here are Nostalgic.")).toBeVisible();
  await page.getByRole("button", { name: /^All · 6$/ }).click();
  await expect(rowList(page, /Songs for Duck Pond/).getByRole("listitem")).toHaveCount(6);
  await expect(page.getByText(/Soundscape Picks/)).toHaveCount(0); // seeded songs carry no badge
  await expect(page.getByText("No listener has left a song here yet.")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/03_place_390_day.png`, fullPage: true });
  await page.evaluate(() => window.scrollTo(0, 400));
  await page.waitForTimeout(250);
  await page.getByRole("link", { name: /Holocene by Bon Iver — open details/ }).click();
  await expect(page).toHaveURL(/\/drop\/[0-9a-f-]{36}\?item=0/);
  await expect(page.getByRole("heading", { level: 1, name: "Holocene" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Duck Pond · KAIST" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  await page.getByRole("button", { name: "Map" }).click(); // in-app Back
  await expect(page).toHaveURL(/\/explore\?/);
  const after = new URL(page.url());
  expect(after.searchParams.get("mood")).toBe("nostalgic");
  expect(after.searchParams.get("at")).toBe(before);
  // refresh keeps the exact view
  await page.reload();
  await expect(page.getByText(/NEAR · 0\.\d KM WIDE/)).toBeVisible();
  expect(new URL(page.url()).searchParams.get("at")).toBe(before);
});

test("desktop: one persistent map + synchronized right panel; the map is never re-created", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await fresh(page, "/explore");
  await page.locator(".geo-map").waitFor();
  await page.evaluate(() => ((document.querySelector(".geo-map") as HTMLElement & { __probe?: number }).__probe = 42));
  await page.getByRole("link", { name: "Pick up" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Pick up" })).toBeVisible();
  const map = await page.locator(".map-col").boundingBox();
  const panel = await page.locator("[data-panel]").boundingBox();
  expect(map!.width / 1440).toBeGreaterThan(0.56);
  expect(panel!.width / 1440).toBeGreaterThan(0.34);
  await page.getByRole("searchbox").fill("holocene");
  await expect(page.getByText(/1 result for “holocene”/)).toBeVisible();
  await page.goto("/explore/places/kaist-library");
  await expect(page.getByRole("heading", { level: 1, name: /Academic Cultural Complex/ })).toBeVisible();
  await expect(page.locator(".mm-pin.is-selected")).toHaveCount(1);
  await page.screenshot({ path: `${SHOTS}/04_place_panel_1440_day.png` });
  await page.evaluate(() => ((document.querySelector(".geo-map") as HTMLElement & { __probe?: number }).__probe = 42)); // after the full page load above
  // client-side navigation keeps the same Leaflet container (layout persists)
  await page.getByRole("button", { name: "Map" }).click();
  await page.getByRole("navigation", { name: "Field actions" }).getByRole("link", { name: "Pick up", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Pick up" })).toBeVisible();
  expect(await page.evaluate(() => (document.querySelector(".geo-map") as HTMLElement & { __probe?: number }).__probe)).toBe(42);
});

test("search: registered public content only, Korean/English, filters, empty state, URL state", async ({ page }) => {
  await fresh(page);
  // a private note with a unique phrase must never be searchable
  await manualCapture(page, "Secret Song", "Nobody");
  await page.getByRole("textbox", { name: /A note for yourself/ }).fill("zebracorn-private-77");
  await page.getByRole("button", { name: /Save Soundmark/ }).click();
  await page.goto("/explore/pickup?q=zebracorn-private-77");
  await expect(page.getByText(/0 results for “zebracorn-private-77”/)).toBeVisible();
  await page.goto("/explore/pickup");
  const box = page.getByRole("searchbox");
  await box.fill("밤편지");
  await expect(page).toHaveURL(/q=%EB%B0%A4/);
  await expect(page.getByText(/1 result for “밤편지”/)).toBeVisible();
  await expect(page.getByRole("link", { name: /Through the Night by IU/ })).toBeVisible();
  await box.fill("오리연못");
  await expect(page.getByText(/6 results for “오리연못”/)).toBeVisible();
  await page.getByRole("group", { name: "Filter by feeling" }).getByRole("button", { name: "Sad" }).click();
  await expect(page.getByText(/2 results for “오리연못” · Sad/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/2 results for “오리연못” · Sad/)).toBeVisible();
  await box.fill("no-such-song-xyz");
  await expect(page.getByText(/only what's been shared in the KAIST field/)).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByRole("button", { name: "Clear search" }).first().click();
  await expect(page.getByRole("heading", { name: "Trending here" })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/05_pickup_search_390_day.png` });
});

test("lists without activity show songs on the map; after a real pickup the list ranks it — no counts, no badges", async ({ page }) => {
  await fresh(page, "/explore/pickup");
  await expect(page.getByRole("tab", { name: "Soundscape Picks" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Trending here" })).toBeVisible();
  await expect(page.getByText(/Activity is just getting started/)).toHaveCount(0);
  await expect(page.locator(".track-rank")).toHaveCount(0); // nothing ranked yet
  await expect(page.getByRole("heading", { name: "Songs on the map" })).toBeVisible();
  await expect(page.getByText(/Soundscape Picks/)).toHaveCount(0);
  await page.getByRole("tab", { name: "Top shared feeling" }).click();
  await expect(page.getByRole("list", { name: "Shared feelings" })).toBeVisible();
  await expect(page.getByText(/Curated mood mix|starter pick/)).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Time window" })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Shared feelings" }).getByText(/^\d+%$/).first()).toBeVisible(); // percentage only
  await page.screenshot({ path: `${SHOTS}/06_zero_activity_390_day.png` });
  await page.getByRole("tab", { name: "Trending here" }).click();
  await rowList(page, "Songs on the map").getByRole("button", { name: "Pick up Through the Night into your Archive" }).click();
  await page.reload();
  await expect(page.locator(".track-rank").first()).toHaveText("1");
  await expect(page.getByText(/listener · 7 days|all time/)).toHaveCount(0);
});

test("one-tap pickup into the personal Archive: saved state, no duplicates, optional note, source attribution", async ({ page }) => {
  await fresh(page, `/drop/${SEED_IU.id}?item=0`);
  await expect(page.getByRole("heading", { level: 1, name: "Through the Night" })).toBeVisible();
  const sticky = page.getByRole("region", { name: "Pick up" });
  await expect(sticky).toBeInViewport();
  await sticky.getByRole("button", { name: "Pick up" }).click();
  await expect(sticky.getByRole("button", { name: /In your Archive/ })).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/07_saved_drop_390_day.png` });
  // tap again → the optional private note, never a second copy
  await sticky.getByRole("button", { name: /In your Archive/ }).click();
  const sheet = page.getByRole("dialog", { name: "Make it yours" });
  await sheet.getByRole("textbox", { name: /Your note/ }).fill("my own words");
  await sheet.getByRole("button", { name: "Save privately" }).click();
  await page.reload();
  await expect(sticky.getByRole("button", { name: /In your Archive/ })).toBeVisible();
  await page.goto("/archive?tab=picked");
  await expect(page.getByRole("tab", { name: /Picked Up · 1/ })).toBeVisible();
  await expect(page.getByText(/Picked up · Duck Pond/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/08_archive_pickup_390_day.png` });
  const raw = (await readDemoData(page)) ?? "";
  const s = JSON.parse(raw);
  expect(s.soundmarks.filter((m: { collection: string }) => m.collection === "personal")).toHaveLength(1);
  expect(s.soundmarks[0].location).toBeNull(); // not a visit
  expect(s.soundmarks[0].pickup).toMatchObject({ dropId: SEED_IU.id, position: 0, contentSource: "curated" });
  // a one-tap pickup keeps the Drop's feeling (and its colour); adding a note doesn't clear it
  expect(s.soundmarks[0].emotion).toBe(SEED_IU.emotion);
  await expect(page.getByText(/· Sad/).first()).toBeVisible();
});

test.describe("Drop inside KAIST at an arbitrary pin; playlist partial pickup; withdraw", () => {
  test.use({ geolocation: KAIST, permissions: ["geolocation"] });

  test("publish a 3-song Playlist Drop, pick up 1 then the rest (accurate counts), withdraw", async ({ page }) => {
    await fresh(page);
    await manualCapture(page, "Seed Song", "Seed Artist");
    await page.getByRole("textbox", { name: /A note for yourself/ }).fill("PRIVATE-NOTE-123");
    await page.getByRole("button", { name: /Save Soundmark/ }).click();
    await page.getByRole("button", { name: "Drop on the shared field" }).click();
    const sheet = page.getByRole("dialog", { name: "Leave a Sound Drop" });
    await sheet.getByRole("radio", { name: /Playlist Drop/ }).click();
    await sheet.getByRole("checkbox").first().uncheck();
    await sheet.getByRole("textbox", { name: /Add songs by hand/ }).fill("Alpha — One\nBravo — Two\nCharlie — Three");
    await sheet.getByLabel("Title").fill("Evening loop behind E3");
    await sheet.getByRole("radio", { name: /Here, where this memory was saved/ }).check();
    await sheet.getByLabel("Public place name").fill("Bench behind E3");
    await sheet.getByRole("textbox", { name: /Public message/ }).fill("For whoever walks by next");
    await sheet.getByRole("button", { name: "Preview what becomes public" }).click();
    await sheet.getByRole("button", { name: "Publish Drop" }).click();
    await expect(page.getByText("Dropped on the KAIST Shared Field")).toBeVisible();
    await page.getByRole("link", { name: "Open the public Drop" }).click();
    await expect(page).toHaveURL(/\/drop\//);
    await expect(page.getByRole("heading", { level: 1, name: "Evening loop behind E3" })).toBeVisible();
    const dropUrl = page.url();
    expect(await page.content()).not.toContain("PRIVATE-NOTE-123");
    await expect(page.getByText("This is your Drop")).toBeVisible();

    // the user's own place sits on the field map (not snapped to a hub) and has a page
    await page.goto("/explore/pickup?q=bench behind");
    await expect(page.getByText(/3 results for “bench behind”/)).toBeVisible();
    await page.goto(dropUrl);
    await rowList(page, /Songs in Evening loop/).getByRole("button", { name: "Pick up Bravo into your Archive" }).click();
    await expect(rowList(page, /Songs in Evening loop/).getByRole("button", { name: /Bravo is in your Archive/ })).toBeVisible();
    await page.getByRole("region", { name: "Pick up" }).getByRole("button", { name: "Pick up songs (2)" }).click();
    const pick = page.getByRole("dialog", { name: "Pick up songs" });
    await expect(pick.getByText("1 of 3 already in your Archive — choose from the rest.")).toBeVisible();
    await expect(pick.getByRole("checkbox")).toHaveCount(2);
    await pick.getByRole("button", { name: "Pick up 2 songs" }).click();
    await expect(pick.getByText(/2 songs saved to your private Archive/)).toBeVisible();
    await pick.getByRole("button", { name: "Keep exploring" }).click();
    await page.goto("/archive?tab=picked");
    await expect(page.getByRole("tab", { name: /Picked Up · 3/ })).toBeVisible();

    await page.goto(dropUrl);
    await page.getByRole("button", { name: "Withdraw this public Drop" }).click();
    await page.getByRole("button", { name: /^Withdraw$/ }).click();
    await expect(page.getByText("You withdrew this Drop")).toBeVisible();
    await page.goto("/explore/pickup?q=bench behind");
    await expect(page.getByText(/0 results for “bench behind”/)).toBeVisible();
    await page.goto("/archive?tab=picked");
    await expect(page.getByRole("tab", { name: /Picked Up · 3/ })).toBeVisible();
  });
});

test.describe("outside the field", () => {
  test.use({ geolocation: SEONGSU, permissions: ["geolocation"] });
  test("a private memory far from KAIST is saved; public sharing explains the KAIST-only beta", async ({ page }) => {
    await fresh(page);
    await manualCapture(page, "Seoul Song", "Far Away");
    await page.getByRole("button", { name: /Save Soundmark/ }).click();
    await expect(page.getByText(/Saved to My Archive/)).toBeVisible();
    await expect(page.getByText(/saved outside the KAIST beta field, so it stays private here/)).toBeVisible();
    await page.getByRole("button", { name: "Drop on the shared field" }).click();
    const sheet = page.getByRole("dialog", { name: "Leave a Sound Drop" });
    await sheet.getByRole("radio", { name: /Here, where this memory was saved/ }).check();
    await sheet.getByLabel("Public place name").fill("Seongsu corner");
    await expect(sheet.getByText("Saved privately · sharing is KAIST-only in this beta")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Preview what becomes public" })).toBeDisabled();
    await page.screenshot({ path: `${SHOTS}/09_outside_field_390_day.png` });
    await page.goto("/archive");
    await expect(page.getByRole("link", { name: /Seoul Song/ }).first()).toBeVisible();
  });
});

test("listening: one official player, playing only after a matching event, play starts counted once", async ({ page }) => {
  await fresh(page, "/explore/places/kaist-duck-pond");
  // Local stand-in for https://open.spotify.com/embed/iframe-api/v1 (the real script is unreachable here).
  await page.unroute(/open\.spotify\.com/);
  await page.route(/open\.spotify\.com\/embed\/iframe-api\/v1/, (r) => r.fulfill({ contentType: "text/javascript", body: `
    (function(){
      var listeners = {}; var loaded = null;
      window.__fake = { created: 0, loads: [], emit: function(ev, data){ (listeners[ev]||[]).forEach(function(cb){ cb({ data: data }); }); }, get uri(){ return loaded; } };
      window.onSpotifyIframeApiReady({ createController: function(el, opts, cb){
        window.__fake.created++; loaded = opts.uri; window.__fake.loads.push(opts.uri);
        var c = { addListener: function(ev, f){ (listeners[ev] = listeners[ev] || []).push(f); },
                  loadEntity: function(u){ loaded = u; window.__fake.loads.push(u); }, play: function(){}, destroy: function(){ listeners = {}; } };
        cb(c); setTimeout(function(){ window.__fake.emit('ready', {}); }, 10);
      }});
    })();` }));
  await page.route(/open\.spotify\.com\/(?!embed\/iframe-api)/, (r) => r.abort());
  const list = rowList(page, /Songs for Duck Pond/);
  await list.getByRole("button", { name: "Listen to Through the Night in the Spotify player" }).click();
  const dock = page.getByRole("region", { name: "Listening" });
  await expect(dock.getByText("Ready — press play in the player")).toBeVisible();
  await expect(page.locator(".track-row.is-playing")).toHaveCount(0); // no fake "playing" before an event
  await page.evaluate(() => (window as unknown as { __fake: { emit: (e: string, d: unknown) => void } }).__fake.emit("playback_started", { playingURI: "spotify:track:somethingElse" }));
  await expect(page.locator(".track-row.is-playing")).toHaveCount(0); // a stale/mismatched event is ignored
  const uri = `spotify:track:${SEED_IU.item.spotifyId}`;
  await page.evaluate((u) => {
    const f = (window as unknown as { __fake: { emit: (e: string, d: unknown) => void } }).__fake;
    f.emit("playback_started", { playingURI: u });
    f.emit("playback_update", { playingURI: u, isPaused: false, isBuffering: false, duration: 253000, position: 42000 });
  }, uri);
  await expect(dock.getByText("Playing in Soundscape · 0:42 / 4:13")).toBeVisible();
  await expect(page.locator(".track-row.is-playing")).toHaveCount(1);
  await page.screenshot({ path: `${SHOTS}/10_player_events_390_day.png` });
  // switch tracks: one controller, entity reloaded, old events ignored
  await list.getByRole("button", { name: "Listen to Spring Day in the Spotify player" }).click();
  await page.evaluate((u) => (window as unknown as { __fake: { emit: (e: string, d: unknown) => void } }).__fake.emit("playback_started", { playingURI: u }), uri);
  await expect(page.locator(".track-row.is-playing")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __fake: { created: number } }).__fake.created)).toBe(1);
  await expect(page.locator("iframe")).toHaveCount(0); // never one iframe per row
  await page.getByRole("button", { name: "Close player" }).click();
  await page.goto("/explore/pickup?list=played&win=7d");
  await expect(page.locator(".track-rank").first()).toHaveText("1");
});

test("player fallback when Spotify's API is blocked: limited official embed, no play counted, pickup still works", async ({ page }) => {
  await fresh(page, "/explore/places/kaist-duck-pond");
  const list = rowList(page, /Songs for Duck Pond/);
  await list.getByRole("button", { name: "Listen to Anchor in the Spotify player" }).click();
  await expect(page.getByText("Limited player · no playback events")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("iframe[src*='open.spotify.com/embed/track/']")).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Open Anchor in Spotify" })).toHaveAttribute("href", /open\.spotify\.com\/track\//);
  await list.getByRole("button", { name: "Pick up Anchor into your Archive" }).click();
  await expect(list.getByRole("button", { name: /Anchor is in your Archive/ })).toBeVisible();
  await page.goto("/explore/pickup?list=played&win=7d");
  await expect(page.locator(".track-rank")).toHaveCount(0); // no play was counted
});

test("mood kit v2 on the field map: far zones → mid clusters → near pins (rendered orbs, song badge, mono label)", async ({ page }) => {
  await fresh(page, "/explore?at=36.369500,127.362500,13.50");
  await expect(page.getByText(/FAR · \d+\.\d KM WIDE/)).toBeVisible();
  await expect(page.locator(".mm-zone-label").first()).toBeVisible();
  await expect.poll(async () => page.locator(".leaflet-moodPins-pane").evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
  await page.goto("/explore?at=36.369500,127.362500,15.75");
  await expect(page.getByText(/MID · \d\.\d KM WIDE/)).toBeVisible();
  await expect(page.locator(".mm-cluster, .mm-pin").first()).toBeVisible();
  await page.goto("/explore?at=36.368300,127.362000,17.75");
  await expect(page.getByText(/NEAR · 0\.\d KM WIDE/)).toBeVisible();
  const pin = page.locator(".mm-near").first();
  await expect(pin.locator("img.orb-img")).toBeVisible();
  await expect(pin.locator(".mm-badge")).toHaveText(/^\d+$/);
  await expect(pin.locator(".mm-label")).not.toBeEmpty();
  expect(await pin.locator("img.orb-img").getAttribute("src")).toMatch(/^blob:/);
  expect(await page.locator("h1, h2").first().evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/Geist/i);

  // Memories saved by earlier versions: "calm" is a selectable feeling again (shown as Calm);
  // "bittersweet" stays retired and is shown as Unspecified. Data is kept as stored.
  await page.evaluate(() => {
    const key = "soundscape.demo.v3:" + localStorage.getItem("soundscape.demo.account");
    const raw = JSON.parse(localStorage.getItem(key) ?? "null");
    const now = new Date().toISOString();
    const mk = (id: string, title: string, emotion: string) => ({
      id, collection: "personal", captureSource: "manual", correctedFromRecognition: false,
      track: { title, artist: "Old Artist", album: null, releaseDate: null, artworkUrl: null, songLink: null, spotifyUrl: null, appleMusicUrl: null, spotifyId: null, appleMusicId: null, isrc: null },
      memoryTitle: null, capturedAt: now, timezone: "Asia/Seoul", location: null, placeLabel: null, emotion, note: null,
      photoPath: null, pickup: null, identifiedAt: null, createdAt: now, updatedAt: now,
    });
    raw.soundmarks.push(mk("legacy-calm-1", "Legacy Old Song", "calm"), mk("legacy-bitter-1", "Legacy Bitter Song", "bittersweet"));
    localStorage.setItem(key, JSON.stringify(raw));
  });
  await page.goto("/memory/legacy-calm-1");
  await expect(page.getByRole("heading", { name: "Legacy Old Song" })).toBeVisible();
  await expect(page.getByText(/\bCalm\b/).first()).toBeVisible();
  await page.goto("/memory/legacy-bitter-1");
  await expect(page.getByRole("heading", { name: "Legacy Bitter Song" })).toBeVisible();
  await expect(page.getByText("Unspecified").first()).toBeVisible();
  await expect(page.getByText(/bittersweet/i)).toHaveCount(0);
});

test("upgrade: an old browser that defaulted to the sample collection opens on the personal Archive, data kept", async ({ page }) => {
  await fresh(page, "/settings", { account: false });
  await page.evaluate(() => {
    const now = new Date().toISOString();
    const t = (title: string) => ({ title, artist: "A", album: null, releaseDate: null, artworkUrl: null, songLink: null, spotifyUrl: null, appleMusicUrl: null, spotifyId: null, appleMusicId: null, isrc: null });
    const m = (id: string, collection: string, title: string) => ({ id, collection, captureSource: collection === "sample" ? "sample" : "manual", correctedFromRecognition: false, track: t(title),
      memoryTitle: null, capturedAt: now, timezone: "Asia/Seoul", location: null, placeLabel: null, emotion: null, note: null, photoPath: null, pickup: null, identifiedAt: null, createdAt: now, updatedAt: now });
    localStorage.setItem("soundscape.demo.v2", JSON.stringify({ version: 2, userId: "demo-old", soundmarks: [m("p1", "personal", "My Real Song"), m("s1", "sample", "Fictional Sample Song")],
      playlists: [], usage: {}, saveKeys: {}, drops: [], pickups: {}, reported: [], events: [], sampleSeeded: true }));
    localStorage.setItem("soundscape.collection", "sample");
    localStorage.removeItem("soundscape.prefsVersion"); // as in a browser that never ran this version
  });
  // the first account created on this browser takes over its pre-account memories
  await page.goto("/archive");
  await signUpUI(page);
  await expect(page.getByRole("link", { name: /My Real Song/ }).first()).toBeVisible();
  await expect(page.getByText("Fictional Sample Song")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("soundscape.collection"))).toBeNull();
  const v3 = JSON.parse((await readDemoData(page)) ?? "{}");
  expect(v3.soundmarks.map((x: { id: string }) => x.id).sort()).toEqual(["p1", "s1"]); // nothing cleared
});

test("playlists: more than three can be created — no paywall, no monthly counter", async ({ page }) => {
  await fresh(page);
  for (const [t, a] of [["One", "A"], ["Two", "B"], ["Three", "C"], ["Four", "D"], ["Five", "E"]]) await saveManual(page, t, a);
  for (let i = 1; i <= 4; i++) {
    await page.goto("/playlists/new?mode=manual");
    await page.getByRole("checkbox").nth(i - 1).check();
    await page.getByRole("checkbox").nth(i).check();
    await page.getByLabel(/^Title/).fill(`Test list ${i}`);
    await page.getByRole("button", { name: /Generate my playlist/ }).click();
    await expect(page).toHaveURL(/\/playlists\/[^/n]/);
  }
  await page.goto("/archive/collections");
  for (let i = 1; i <= 4; i++) await expect(page.getByRole("link", { name: new RegExp(`Test list ${i}`) })).toBeVisible();
  await expect(page.getByText(/Premium|of 3 created|upgrade/i)).toHaveCount(0);
});

test("memory album: exports only the selected memories as HTML", async ({ page }) => {
  await fresh(page);
  await saveManual(page, "Album First", "A");
  await saveManual(page, "Album Second", "B");
  await page.goto("/edition");
  await expect(page.getByRole("heading", { name: /Choose memories/ })).toBeVisible();
  const rows = page.locator("label:has(input[type=checkbox])");
  const firstTitle = (await rows.nth(0).locator("b").innerText()).trim();
  const secondTitle = (await rows.nth(1).locator("b").innerText()).trim();
  await page.getByRole("button", { name: "Clear" }).click();
  await rows.nth(0).locator("input").check();
  await page.getByRole("button", { name: /Next: title & art/ }).click();
  await page.getByLabel("Album title").fill("E2E Album Title");
  await page.getByRole("button", { name: "Preview my album" }).click();
  await expect(page.getByRole("heading", { name: "E2E Album Title" })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download album \(HTML\)/ }).click()]);
  const html = await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
  expect(html).toContain("E2E Album Title");
  expect(html).toContain(firstTitle.replace(/&/g, "&amp;"));
  if (secondTitle !== firstTitle) expect(html).not.toContain(secondTitle);
  expect(download.suggestedFilename()).toMatch(/\.html$/);
});

test("appearance: Night choice persists across reload without a flash of the other theme", async ({ page }) => {
  await fresh(page, "/settings");
  await page.getByRole("group", { name: "Appearance" }).first().getByRole("button", { name: /Night/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "night");
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => ((window as unknown as { __t: string | null }).__t = document.documentElement.getAttribute("data-theme")));
  });
  await page.goto("/explore");
  expect(await page.evaluate(() => (window as unknown as { __t: string | null }).__t)).toBe("night");
  await page.screenshot({ path: `${SHOTS}/02_home_390_night.png` });
  await page.goto("/settings");
  await page.getByRole("group", { name: "Appearance" }).first().getByRole("button", { name: /Day/ }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "day");
});

test.describe("location denied", () => {
  test("capture saves as unplaced; the field can be browsed and picked up from without permission", async ({ page }) => {
    await page.addInitScript(() => {
      const denied = { code: 1, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3, message: "denied" };
      Object.defineProperty(navigator, "geolocation", {
        value: { getCurrentPosition: (_ok: unknown, err: (e: unknown) => void) => setTimeout(() => err(denied), 50) },
      });
    });
    await fresh(page);
    await manualCapture(page, "No Place Song", "Wanderer");
    await expect(page.getByText(/Location access is blocked/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("button", { name: "Choose on map" })).toBeVisible();
    await page.getByRole("button", { name: /Save Soundmark/ }).click();
    await expect(page.getByText(/Unplaced ·/)).toBeVisible();
    await page.goto("/archive/map");
    await page.getByRole("button", { name: "1 unplaced" }).click();
    await expect(page.locator("#unplaced").getByText("No Place Song")).toBeVisible();

    await page.goto("/explore/places/kaist-east-gate");
    await rowList(page, /Songs for East Gate/).getByRole("button", { name: /^Pick up .* into your Archive$/ }).first().click();
    await expect(rowList(page, /Songs for East Gate/).getByRole("button", { name: /is in your Archive/ })).toHaveCount(1);
  });
});
test("detect in demo mode records with the mic, then reports recognition unavailable with recovery paths", async ({ page }) => {
  await fresh(page);
  await page.getByRole("button", { name: "Detect a song" }).first().click();
  await expect(page.getByRole("heading", { name: "Listening…" })).toBeVisible();
  await expect(page.getByText(/Real song recognition is off in Demo mode/)).toBeVisible({ timeout: 25_000 });
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Identify later" })).toBeEnabled();
});

test("cancel stops recording and nothing is sent", async ({ page }) => {
  await fresh(page);
  let posted = false;
  page.on("request", (r) => {
    if (r.url().includes("/api/recognize")) posted = true;
  });
  await page.getByRole("button", { name: "Detect a song" }).first().click();
  await expect(page.getByRole("heading", { name: "Listening…" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText(/Cancelled. Nothing was sent or saved./)).toBeVisible();
  await page.waitForTimeout(11_000);
  expect(posted).toBe(false);
});

test.describe("matched result (mocked provider response — client flow only)", () => {
  test.use({ geolocation: SEONGSU, permissions: ["geolocation"] });

  test("shows match for confirmation; correction clears provider links and records manual provenance", async ({ page }) => {
    await fresh(page);
    await page.route("**/api/recognize", (route) =>
      route.fulfill({
        json: {
          status: "matched",
          track: {
            title: "Mock Title", artist: "Mock Artist", album: "Mock Album", releaseDate: null, artworkUrl: null,
            songLink: null, spotifyUrl: "https://open.spotify.com/track/abc123", appleMusicUrl: null, spotifyId: "abc123",
            appleMusicId: null, isrc: null,
          },
        },
      }),
    );
    await page.getByRole("button", { name: "Detect a song" }).first().click();
    await expect(page.getByText("Recognized by AudD — is this right?")).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText("Mock Title")).toBeVisible();
    await page.getByRole("button", { name: "Not this song? Correct it" }).click();
    await page.getByLabel("Song title").fill("Corrected Title");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.getByText("Corrected manually")).toBeVisible();
    await page.getByRole("button", { name: /Save Soundmark/ }).click();
    await page.getByRole("link", { name: "Keep it just for me" }).click();
    await expect(page.getByRole("heading", { name: "Corrected Title" })).toBeVisible();
    await expect(page.getByText("Corrected manually after recognition")).toBeVisible();
    await expect(page.getByRole("link", { name: /Open in Spotify/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Search on Spotify/ })).toBeVisible();
  });
});

test("research events export: field event names, no coordinates or notes", async ({ page }) => {
  await fresh(page, "/explore");
  await page.locator(".mm-pin, .mm-cluster").first().waitFor();
  await page.goto("/explore/places/kaist-main-gate");
  await rowList(page, /Songs for Main Gate/).getByRole("button", { name: /^Pick up .* into your Archive$/ }).first().click();
  await expect(rowList(page, /Songs for Main Gate/).getByRole("button", { name: /is in your Archive/ })).toHaveCount(1);
  await page.goto("/explore/pickup?q=iu");
  await page.waitForTimeout(400);
  await page.goto("/settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export JSON" }).click()]);
  const text = await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
  const names = new Set((JSON.parse(text) as { events: { name: string }[] }).events.map((e) => e.name));
  for (const n of ["explore_opened", "pickup_completed", "chart_viewed"]) expect(names.has(n), n).toBe(true);
  expect(text).not.toMatch(/36\.3\d{3}/);
});

for (const width of [360, 390, 402, 768, 1280, 1440]) {
  test(`no horizontal overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width > 800 ? 900 : 820 });
    await fresh(page, "/explore");
    for (const p of ["/explore", "/explore/pickup", "/explore/pickup?list=feeling", "/explore/places/kaist-duck-pond", `/drop/${SEED_IU.id}`, "/capture", "/archive", "/archive/map",
      "/archive/collections", "/playlists/new", "/edition", "/products", "/settings", "/drop/sample-drop-p1", "/lab/mood"]) {
      await page.goto(p);
      await page.waitForLoadState("networkidle").catch(() => undefined);
      await page.waitForTimeout(300);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${p} overflows by ${overflow}px`).toBeLessThanOrEqual(0);
    }
  });
}

// 1×1 grey tile at OSM's land level (240 ≈ 0.94): the tone table maps it to palette basemap land.
const GREY_TILE = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP48OEDAAWkAtFabOJuAAAAAElFTkSuQmCC", "base64");

test("phone map: tiles are recoloured to the theme (Day cream, Night cocoa) in a canvas, not by a CSS filter", async ({ page }) => {
  await fresh(page, "/settings");
  await page.route(/tile\.openstreetmap\.org/, (r) => r.fulfill({ body: GREY_TILE, contentType: "image/png", headers: { "access-control-allow-origin": "*" } }));
  await page.goto("/explore");
  const tile = page.locator(".geo-map canvas.leaflet-tile.leaflet-tile-loaded").first();
  await tile.waitFor();
  const centre = () => tile.evaluate((c: HTMLCanvasElement) => [...c.getContext("2d")!.getImageData(c.width / 2, c.height / 2, 1, 1).data.slice(0, 3)]);
  const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 6);
  await page.evaluate(() => (document.documentElement.dataset.theme = "day"));
  await expect.poll(async () => near(await centre(), [0xff, 0xf6, 0xef])).toBe(true); // basemap.day.land #FFF6EF
  await page.evaluate(() => (document.documentElement.dataset.theme = "night"));
  await expect.poll(async () => near(await centre(), [0x24, 0x1c, 0x17])).toBe(true); // basemap.night.land #241C17
  // the pane carries no url() filter any more (phones ignore it); only an unreadable tile would use the fallback class
  expect(await page.locator(".geo-map .leaflet-tile-pane").evaluate((el) => getComputedStyle(el).filter)).toBe("none");
  await expect(page.locator(".geo-map .ss-tone-fallback")).toHaveCount(0);
});

test.describe("Drop: choose a public place with My location", () => {
  test.use({ geolocation: KAIST, permissions: ["geolocation"] }); // inside the KAIST field
  test("My location puts the pin where you are; the Drop can be previewed at that point", async ({ page }) => {
    await fresh(page);
    await manualCapture(page, "Locate Song", "Locate Artist");
    // with a location, long nearby venue names ("Lyu Keun Chul Sports Complex (N3) · KAIST · 190 m") wrap: no sideways scroll
    await expect(page.getByLabel("Suggested places near you")).toBeVisible({ timeout: 20_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await page.getByRole("textbox", { name: /A note for yourself/ }).fill("private");
    await page.getByRole("button", { name: /Save Soundmark/ }).click();
    await page.getByRole("button", { name: "Drop on the shared field" }).click();
    const sheet = page.getByRole("dialog", { name: "Leave a Sound Drop" });
    await sheet.getByRole("radio", { name: /Choose a public place on the map/ }).check();
    await sheet.getByLabel("Public place name").fill("Library steps");
    await sheet.getByRole("button", { name: /Choose on map|Move the point/ }).click();
    const picker = page.getByRole("dialog", { name: "Choose a place on the map" });
    await expect(picker.getByRole("button", { name: "Use this pin" })).toBeDisabled();
    await picker.getByRole("button", { name: "Put the pin at my location" }).click();
    await expect(picker.locator(".leaflet-marker-icon")).toHaveCount(1);
    await expect(picker.getByRole("button", { name: "Use this pin" })).toBeEnabled();
    await picker.getByRole("button", { name: "Use this pin" }).click();
    await expect(sheet.getByText("· chosen")).toBeVisible();
    await expect(sheet.getByText(/sharing is KAIST-only/)).toHaveCount(0);
    await sheet.getByRole("button", { name: "Preview what becomes public" }).click();
    await expect(sheet.getByText("Library steps (~100 m precision)")).toBeVisible();
  });
});

test("accounts: sign-in screen first; ID + password twice creates an account; each account has its own Archive", async ({ page }) => {
  await fresh(page, "/explore", { account: false });
  await page.goto("/explore");
  // signed out: the sign-in screen instead of the app, with the Soundscape wordmark
  await expect(page.getByRole("tab", { name: "Sign in" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("soundscape").first()).toBeVisible();
  await expect(page.getByRole("navigation")).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: `${SHOTS}/20_sign_in_390_day.png` });
  // create account: the two passwords must match
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("ID").fill("mina.k");
  await page.getByLabel("Password", { exact: true }).fill(TEST_PASSWORD);
  await page.getByLabel("Confirm password").fill("something-else");
  await expect(page.getByText("The two passwords don't match.").first()).toBeVisible();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.locator(".auth-error")).toContainText("don't match");
  await page.getByLabel("Confirm password").fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  // the page that was asked for opens (the URL was kept)
  await expect(page.getByRole("group", { name: "Filter the map by feeling" })).toBeVisible();
  await saveManual(page, "Mina Only Song", "Artist");
  // sign out from Settings
  await page.goto("/settings");
  await expect(page.getByText("Signed in as")).toContainText("mina.k");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Sign out" }).last().click();
  await expect(page.getByRole("tab", { name: "Sign in" })).toBeVisible();
  // a second person on the same device gets an empty Archive of their own
  await signUpUI(page, "joon");
  await page.goto("/archive");
  await expect(page.getByText("Mina Only Song")).toHaveCount(0);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Sign out" }).last().click();
  // wrong password is refused; the right one opens mina's Archive again
  await page.getByLabel("ID").fill("mina.k");
  await page.getByLabel("Password", { exact: true }).fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.locator(".auth-error")).toHaveText("ID or password is incorrect.");
  await page.getByLabel("Password", { exact: true }).fill(TEST_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("tab", { name: "Sign in" })).toHaveCount(0); // signed in (hashing takes a moment)
  await page.goto("/archive");
  await expect(page.getByRole("link", { name: /Mina Only Song/ }).first()).toBeVisible();
});

test.describe("Drop: the public place name is the person's own and optional", () => {
  test.use({ geolocation: KAIST, permissions: ["geolocation"] });
  test("no preset campus names; an unnamed place shows as “A spot at KAIST”", async ({ page }) => {
    await fresh(page);
    await manualCapture(page, "Unnamed Spot Song", "Artist");
    await page.getByRole("textbox", { name: /A note for yourself/ }).fill("private");
    await page.getByRole("button", { name: /Save Soundmark/ }).click();
    await page.getByRole("button", { name: "Drop on the shared field" }).click();
    const sheet = page.getByRole("dialog", { name: "Leave a Sound Drop" });
    await expect(sheet.getByRole("group", { name: "Public place" }).getByRole("radio")).toHaveCount(2); // here · on the map — no preset hub list
    await expect(sheet.getByText(/Duck Pond|Sports Complex|Academic Cultural/)).toHaveCount(0);
    await expect(sheet.getByLabel("Public place name")).toHaveValue("");
    await sheet.getByRole("button", { name: "Preview what becomes public" }).click();
    await expect(sheet.getByText("A spot at KAIST (~100 m precision)")).toBeVisible();
  });
});

/* ---------------- Contributor ranking (preview data in demo mode) ---------------- */

/** mood orbs are drawn asynchronously; screenshots wait until no placeholder is left */
const settleOrbs = (page: Page) => expect(page.locator(".orb-ph")).toHaveCount(0, { timeout: 20_000 });

async function setNight(page: Page, night: boolean) {
  await page.goto("/settings");
  await page.getByRole("group", { name: "Appearance" }).first().getByRole("button", { name: night ? /Night/ : /Day/ }).click();
}

test.describe("contributor ranking", () => {
  test("Pick up card → ranking: periods, podium detail, simulated redemption, Back restores Pick up", async ({ page }) => {
    await fresh(page, "/explore/pickup?mood=calm");
    const card = page.getByRole("link", { name: /Top Contributors/ });
    await expect(card).toBeVisible();
    await expect(card).not.toContainText("Preview");
    await expect(card).toContainText("#7");
    await expect(card).toContainText("25 C");
    await expect(page.getByRole("tab", { name: "Contributors" })).toHaveCount(0); // the old filter is gone
    await card.scrollIntoViewIfNeeded();
    await settleOrbs(page);
    await page.screenshot({ path: `${SHOTS}/40_pickup_card_390.png` });

    await card.click();
    await expect(page).toHaveURL(/\/explore\/contributors$/);
    await expect(page.getByRole("heading", { name: "Top Contributors", level: 1 })).toBeVisible();
    await expect(page.getByText(/Preview data|sample contributors/)).toHaveCount(0);
    const tabs = page.getByRole("tablist", { name: "Ranking period" });
    await expect(tabs.getByRole("tab", { name: "Weekly" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: /^7th: .*\(you\), 3 points/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Top three" }).getByRole("button")).toHaveCount(3);
    await settleOrbs(page);
    await page.screenshot({ path: `${SHOTS}/41_ranking_weekly_390.png`, fullPage: true });

    await tabs.getByRole("tab", { name: "Monthly" }).click();
    await expect(tabs.getByRole("tab", { name: "Monthly" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: /^9th: .*\(you\)/ })).toBeVisible();
    await tabs.getByRole("tab", { name: "Yearly" }).click();
    await expect(page.getByRole("button", { name: /^11th: .*\(you\)/ })).toBeVisible();
    await expect(page.getByText(/first year/)).toBeVisible(); // no invented previous-year winners
    await tabs.getByRole("tab", { name: "Weekly" }).click();

    // contributor detail with their public songs
    await page.getByRole("button", { name: /^1st place: / }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("heading", { name: "Publicly shared songs" })).toBeVisible();
    await expect(sheet.getByText("Preview: sample songs of a sample contributor.")).toBeVisible();
    await settleOrbs(page);
    await page.screenshot({ path: `${SHOTS}/42_ranking_detail_390.png` });
    await sheet.getByRole("button", { name: "Close", exact: true }).last().click();
    await expect(sheet).toHaveCount(0);

    // simulated redemption: balance goes down, history notes it is not applied; survives reload
    const wallet = page.getByRole("region", { name: "My Credits" });
    await expect(wallet).toContainText("25");
    await wallet.getByRole("button", { name: /5 bonus recognitions/ }).click();
    await expect(wallet.locator("p").first()).toContainText("20");
    await expect(wallet).toContainText("preview, not applied");
    await page.reload();
    await expect(page.getByRole("region", { name: "My Credits" }).locator("p").first()).toContainText("20");

    // Back returns to Pick up with its filters
    await page.goto("/explore/pickup?mood=calm");
    await page.getByRole("link", { name: /Top Contributors/ }).click();
    await expect(page).toHaveURL(/\/explore\/contributors$/);
    await page.getByRole("button", { name: /Pick up/ }).first().click();
    await expect(page).toHaveURL(/\/explore\/pickup\?mood=calm/);

    // an old ?list=contributors link lands on the new page
    await page.goto("/explore/pickup?list=contributors");
    await expect(page).toHaveURL(/\/explore\/contributors$/);
  });

  test("desktop layout, Day and Night", async ({ page }) => {
    await fresh(page, "/explore/contributors");
    await setNight(page, false); // Day explicitly (Auto would follow the clock)
    await page.goto("/explore/contributors");
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect(page.getByRole("button", { name: /^1st place: / })).toBeVisible();
    await settleOrbs(page);
    await page.screenshot({ path: `${SHOTS}/43_ranking_1440_day.png`, fullPage: true });
    await setNight(page, true);
    await page.goto("/explore/contributors");
    await expect(page.getByRole("button", { name: /^1st place: / })).toBeVisible();
    await settleOrbs(page);
    await page.screenshot({ path: `${SHOTS}/44_ranking_1440_night.png`, fullPage: true });
    await page.goto("/explore/pickup");
    await expect(page.getByRole("link", { name: /Top Contributors/ })).toBeVisible();
    await settleOrbs(page);
    await page.screenshot({ path: `${SHOTS}/45_pickup_card_1440_night.png` });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/explore/contributors");
    await expect(page.getByRole("button", { name: /^1st place: / })).toBeVisible();
    await settleOrbs(page);
    await page.screenshot({ path: `${SHOTS}/46_ranking_390_night.png`, fullPage: true });
  });
});

/* ---------------- Interactive memory album & share card editions ---------------- */

test.describe("memory album upgrade", () => {
  test.use({ geolocation: KAIST, permissions: ["geolocation"] });

  test("one composition: feeling filter, expandable rows, three share-card editions; notes/photos only when chosen", async ({ page }) => {
    await fresh(page);
    // one memory through the real capture flow, with a photo and a private note
    await manualCapture(page, "Through the Night", "IU");
    await page.getByLabel(/Place name/).fill("Duck Pond");
    await page.getByLabel("Memory title (optional)").fill("Feeding the ducks after midterms");
    await page.getByRole("group", { name: "How did this moment feel?" }).getByRole("button", { name: "Calm" }).click();
    await page.getByLabel("Add a photo").setInputFiles(ALBUM_PHOTO);
    await expect(page.getByRole("button", { name: "Remove photo" })).toBeVisible();
    await page.getByLabel(/A note for yourself/).fill("Golden light on the water, the whole pond humming.");
    await page.getByRole("button", { name: /Save Soundmark/ }).click();
    await expect(page.getByText(/Saved to My Archive/)).toBeVisible();

    // more personal memories (test data written straight into this test account's demo store)
    await page.evaluate(() => {
      const key = "soundscape.demo.v3:" + localStorage.getItem("soundscape.demo.account");
      const data = JSON.parse(localStorage.getItem(key) ?? "{}");
      const day = (d: number, h: number) => new Date(Date.UTC(2026, 10, d, h - 9, 10)).toISOString();
      const t = (title: string, artist: string) => ({ title, artist, album: null, releaseDate: null, artworkUrl: null, songLink: null, spotifyUrl: null, appleMusicUrl: null, spotifyId: null, appleMusicId: null, isrc: null });
      const rows: [string, string, string, string, string | null, number, number, number, string | null][] = [
        ["Hype Boy", "NewJeans", "excited", "Sports Complex", "Intramural final", 3, 19, 36.3727, null],
        ["Spring Day", "BTS", "nostalgic", "Creative Learning Bldg (E11)", "Last lecture of the semester", 6, 17, 36.3701, "We all stayed after class."],
        ["Love wins all", "IU", "romantic", "Tteul (Yard)", "Walk after dinner", 9, 21, 36.3689, null],
        ["Supernova", "aespa", "happy", "North Dorm Area", "Room finally clean", 12, 14, 36.3735, null],
        ["Rain", "Taeyeon", "sad", "Library (E9)", "Late night at the library", 15, 23, 36.3695, null],
        ["Ditto", "NewJeans", "nostalgic", "KAIST Main Gate", "First snow", 19, 8, 36.3664, null],
        ["Magnetic", "ILLIT", "excited", "Student Center (N13)", null, 22, 12, 36.3742, null],
        ["Drowning", "WOODZ", "calm", "Duck Pond", "Rainy afternoon", 25, 16, 36.3681, null],
      ];
      rows.forEach(([title, artist, emotion, place, mt, d, h, lat, note], i) => {
        data.soundmarks.push({ id: `seed-${i}`, collection: "personal", captureSource: "manual", correctedFromRecognition: false, track: t(title, artist),
          memoryTitle: mt, capturedAt: day(d, h), timezone: "Asia/Seoul", location: { lat, lng: 127.362 + i * 0.001, accuracy: 15, source: "device" }, placeLabel: place,
          emotion, note, photoPath: null, pickup: null, identifiedAt: null, createdAt: day(d, h), updatedAt: day(d, h) });
      });
      localStorage.setItem(key, JSON.stringify(data));
    });

    await page.goto("/edition");
    await expect(page.getByRole("heading", { name: /Choose memories/ })).toBeVisible();
    await page.getByRole("button", { name: /Next: title & art/ }).click();
    await page.getByLabel("Album title").fill("November at KAIST");
    const notes = page.getByLabel(/Include my notes/);
    const photos = page.getByLabel(/Include my photos/);
    await expect(notes).not.toBeChecked(); // private by default
    await expect(photos).not.toBeChecked();
    const picker = page.getByRole("radiogroup", { name: "Share card design" });
    for (const name of ["Mood Edition", "Vinyl Edition", "Memory Edition"]) await expect(picker.getByRole("radio", { name: new RegExp(name) }).locator("img")).toBeVisible({ timeout: 20_000 });
    await settleOrbs(page);
    await page.screenshot({ path: `${SHOTS}/50_album_design_390.png`, fullPage: true });

    // default export: no notes, no photos
    await page.getByRole("button", { name: "Preview my album" }).click();
    await expect(page.getByRole("heading", { name: "November at KAIST" })).toBeVisible();
    const [plain] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download album \(HTML\)/ }).click()]);
    const plainHtml = await (await plain.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
    expect(plainHtml).not.toContain("We all stayed after class.");
    expect(plainHtml).not.toContain('class="photo"');
    expect(plainHtml).toContain("Private notes and photos were left out");
    expect(plainHtml.match(/<li class="track"/g)).toHaveLength(9);

    // opt in to notes and photos
    await page.getByRole("button", { name: "Back" }).first().click();
    await notes.check();
    await photos.check();
    await page.getByRole("button", { name: "Preview my album" }).click();
    await expect(page.getByRole("heading", { name: "November at KAIST" })).toBeVisible();
    await settleOrbs(page);
    await page.screenshot({ path: `${SHOTS}/51_album_390.png`, fullPage: true });

    // the feeling bar filters the tracklist; a row expands to its note
    const tracks = page.getByRole("list", { name: "Tracklist" });
    await page.getByRole("button", { name: /^Nostalgic/ }).first().click();
    await expect(page.getByRole("button", { name: /^Nostalgic/ }).first()).toHaveAttribute("aria-pressed", "true");
    await expect(tracks.getByRole("listitem")).toHaveCount(2);
    await tracks.getByRole("button", { name: /Spring Day/ }).first().click();
    await expect(page.getByText("We all stayed after class.")).toBeVisible();
    await settleOrbs(page);
    await page.screenshot({ path: `${SHOTS}/52_album_filtered_390.png`, fullPage: true });

    // each edition downloads as itself
    const picker2 = page.getByRole("radiogroup", { name: "Share card design" });
    for (const id of ["mood", "vinyl", "memory"] as const) {
      const label = { mood: "Mood Edition", vinyl: "Vinyl Edition", memory: "Memory Edition" }[id];
      await picker2.getByRole("radio", { name: new RegExp(label) }).click();
      await expect(picker2.getByRole("radio", { name: new RegExp(label) })).toHaveAttribute("aria-checked", "true");
      const [png] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: new RegExp(`Share card · ${label} \\(PNG\\)`) }).click()]);
      expect(png.suggestedFilename()).toMatch(new RegExp(`_Share_Card_${id}_(day|night)\\.png$`));
      await png.saveAs(`${SHOTS}/${png.suggestedFilename()}`);
    }
    const [full] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download album \(HTML\)/ }).click()]);
    const fullHtml = await (await full.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
    expect(fullHtml).toContain("We all stayed after class.");
    expect(fullHtml).toContain('<img class="photo" src="data:image/');
    await full.saveAs(`${SHOTS}/album_export.html`);

    // the other art theme: the three editions again
    await page.getByRole("button", { name: "Back" }).first().click();
    const themes = page.getByRole("radiogroup", { name: "Art theme" });
    const other = (await themes.getByRole("radio", { name: /Day/ }).getAttribute("aria-checked")) === "true" ? /Night/ : /Day/;
    await themes.getByRole("radio", { name: other }).click();
    await page.getByRole("button", { name: "Preview my album" }).click();
    for (const id of ["mood", "vinyl", "memory"] as const) {
      const label = { mood: "Mood Edition", vinyl: "Vinyl Edition", memory: "Memory Edition" }[id];
      await picker2.getByRole("radio", { name: new RegExp(label) }).click();
      const [png] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: new RegExp(`Share card · ${label} \\(PNG\\)`) }).click()]);
      await png.saveAs(`${SHOTS}/${png.suggestedFilename()}`);
    }

    // desktop
    await page.setViewportSize({ width: 1440, height: 1000 });
    await settleOrbs(page);
    await page.screenshot({ path: `${SHOTS}/53_album_1440_day.png`, fullPage: true });
  });
});
