import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

/**
 * Demo-mode end-to-end checks (Field 04 build). These never exercise real AudD recognition: the "matched"
 * case intercepts /api/recognize in the browser, and is reported as a client-flow check only.
 * The shared field in Demo mode is this browser's own storage — "community" here means Drops published
 * in this browser, which is exactly what the tests publish and pick up.
 */

const SEONGSU = { latitude: 37.5446, longitude: 127.0557 };
const PHOTO = path.join(__dirname, "fixtures", "photo-with-gps.jpg");
const SHOTS = "test-results/screens";

// 1×1 cream PNG for map tiles: tests never depend on the OSM tile server
const TILE_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4/+/ffwAJ+wP9BUMwUQAAAABJRU5ErkJggg==", "base64");

async function fresh(page: Page, start = "/capture") {
  await page.route(/tile\.openstreetmap\.org/, (r) => r.fulfill({ body: TILE_PNG, contentType: "image/png" }));
  await page.goto("/explore");
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
    indexedDB.deleteDatabase("soundscape-photos");
  });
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

async function setOrigin(page: Page, name: "KAIST, Daejeon" | "Seongsu, Seoul") {
  await page.getByLabel("Explore location").selectOption({ label: name });
}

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

test.describe("Drops: publish → shared field → public page → pickup → withdraw", () => {
  test.use({ geolocation: SEONGSU, permissions: ["geolocation"] });

  test("publish a 3-song Playlist Drop, find it on Explore, pick up 2 of 3", async ({ page }) => {
    await fresh(page);
    await manualCapture(page, "Seed Song", "Seed Artist");
    await page.getByRole("textbox", { name: /A note for yourself/ }).fill("PRIVATE-NOTE-123");
    await page.getByRole("button", { name: /Save Soundmark/ }).click();
    await page.getByRole("button", { name: "Drop on the shared field" }).click();

    const sheet = page.getByRole("dialog", { name: "Leave a Sound Drop" });
    await sheet.getByRole("radio", { name: /Playlist Drop/ }).click();
    await sheet.getByRole("textbox", { name: /Add songs by hand/ }).fill("Alpha — One\nBravo — Two\nCharlie — Three");
    await sheet.getByLabel("Title").fill("Seongsu evening walk");
    await sheet.getByRole("radio", { name: /Name a public place here/ }).check();
    await sheet.getByLabel("Public place name").fill("Seoul Forest gate");
    await sheet.getByRole("textbox", { name: /Public message/ }).fill("For whoever walks by next");
    await sheet.getByRole("button", { name: "Preview what becomes public" }).click();
    await expect(sheet.getByText("Exactly what will be public")).toBeVisible();
    await expect(sheet.getByText("Alpha — One · Bravo — Two · Charlie — Three")).toBeVisible();
    await sheet.getByRole("button", { name: "Publish Drop" }).click();
    await expect(page.getByText("Dropped on the shared field")).toBeVisible();

    // Public page: only public fields
    await page.getByRole("link", { name: "Open the public Drop" }).click();
    await expect(page).toHaveURL(/\/drop\//);
    const dropUrl = page.url();
    await expect(page.getByRole("heading", { name: "Seongsu evening walk" })).toBeVisible();
    await expect(page.getByText("For whoever walks by next")).toBeVisible();
    await expect(page.getByText("This is your Drop")).toBeVisible();
    expect(await page.content()).not.toContain("PRIVATE-NOTE-123");
    await page.screenshot({ path: `${SHOTS}/06_drop_page_mobile.png`, fullPage: true });

    // Explore (real shared field of this browser) around Seongsu
    await page.goto("/explore");
    await setOrigin(page, "Seongsu, Seoul");
    await expect(page.getByRole("heading", { name: "Sounds around you" })).toBeVisible();
    const marker = page.getByRole("button", { name: /Seoul Forest gate/ }).first();
    await expect(marker).toBeVisible();
    await marker.click();
    const aside = page.getByRole("complementary", { name: "Selected Drop" });
    await expect(aside.getByRole("heading", { name: "Seongsu evening walk" })).toBeVisible();
    await expect(aside.getByText("Mood mix")).toBeVisible();
    await aside.getByRole("button", { name: /Pick up this playlist/ }).click();

    const pick = page.getByRole("dialog", { name: "A sound left for you" });
    // The source memory's own song is included first by default, so this Drop holds 4 songs.
    await expect(pick.getByRole("checkbox")).toHaveCount(4);
    await pick.getByRole("checkbox", { name: "Pick up Seed Song" }).uncheck();
    await pick.getByRole("checkbox", { name: "Pick up Bravo" }).uncheck();
    await pick.getByRole("textbox", { name: /Your own reflection/ }).fill("mine now");
    await page.screenshot({ path: `${SHOTS}/07_pickup_mobile.png` });
    await pick.getByRole("button", { name: "Pick up 2 songs" }).click();
    await expect(pick.getByRole("heading", { name: "Picked up." })).toBeVisible();
    await pick.getByRole("link", { name: "View in my archive" }).click();
    await expect(page.getByRole("tab", { name: /Picked Up · 2/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Alpha/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Charlie/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Bravo/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Seed Song/ })).toHaveCount(0);

    // Withdraw from the public page → gone from Explore, pickups remain
    await page.goto(dropUrl);
    await page.getByRole("button", { name: "Withdraw this public Drop" }).click();
    await page.getByRole("button", { name: /^Withdraw$/ }).click();
    await expect(page.getByText("You withdrew this Drop")).toBeVisible();
    await page.goto("/explore");
    await expect(page.getByRole("button", { name: /Seoul Forest gate/ })).toHaveCount(0);
    await page.goto("/archive?tab=picked");
    await expect(page.getByRole("tab", { name: /Picked Up · 2/ })).toBeVisible();
  });
});

test("sample field: fictional Drops around KAIST, picked up into the Sample collection only", async ({ page }) => {
  await fresh(page, "/explore");
  await setOrigin(page, "KAIST, Daejeon");
  await expect(page.getByRole("heading", { name: "Sample sounds" })).toBeVisible();
  await expect(page.getByText(/visible Drops at \d+ places/)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/02_explore_mobile.png`, fullPage: true });
  const aside = page.getByRole("complementary", { name: "Selected Drop" });
  await aside.getByRole("button", { name: /Pick up this/ }).click();
  const pick = page.getByRole("dialog", { name: "A sound left for you" });
  await expect(pick.getByText(/fictional sample Drop/)).toBeVisible();
  await pick.getByRole("button", { name: /Pick up/ }).last().click();
  await expect(pick.getByText(/saved to your Sample collection/)).toBeVisible();
});

test("mood kit v2: map stages, rendered orb pins with depth, place sheet mood mix, legacy feelings as Unspecified", async ({ page }) => {
  await fresh(page, "/explore");
  await setOrigin(page, "KAIST, Daejeon");
  const view = page.getByRole("group", { name: "View" });
  await expect(view.getByRole("button", { name: "Map" })).toHaveAttribute("aria-pressed", "true"); // Map is the default

  // near (300 m radius ≈ 0.6 km wide): place pins with song-count badge + name
  await page.getByRole("group", { name: "Distance range" }).getByRole("button", { name: "300 m" }).click();
  await expect(page.getByText(/NEAR · 0\.\d KM WIDE/)).toBeVisible();
  const pin = page.locator(".mm-near").first();
  await expect(pin.locator("img.orb-img")).toBeVisible();
  await expect(pin.locator(".mm-badge")).toHaveText(/^\d+$/);
  await expect(pin.locator(".mm-label")).not.toBeEmpty();
  const src = await pin.locator("img.orb-img").getAttribute("src");
  expect(src).toMatch(/^blob:/); // rendered by the app (colour layer + progressive blur + grain)
  expect(await pin.locator("img.orb-img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThanOrEqual(56);

  // far (3 km radius ≈ 6 km wide): zones only, no pins
  await page.getByRole("group", { name: "Distance range" }).getByRole("button", { name: "3.0 km" }).click();
  await expect(page.getByText(/FAR · \d+\.\d KM WIDE/)).toBeVisible();
  await expect(page.locator(".mm-zone-label").first()).toBeVisible();
  await expect.poll(async () => page.locator(".leaflet-moodPins-pane").evaluate((el) => getComputedStyle(el).opacity)).toBe("0");

  // Field view still works and uses the same rendered orbs
  await view.getByRole("button", { name: "Field" }).click();
  const orb = page.locator("svg .field-marker image").first();
  await expect(orb).toBeVisible();
  expect(await orb.getAttribute("href")).toMatch(/^blob:/);
  await view.getByRole("button", { name: "Map" }).click();

  const aside = page.getByRole("complementary", { name: "Selected Drop" });
  await expect(aside.getByText("Mood mix")).toBeVisible();
  await expect(aside.getByRole("img", { name: /^Mood mix:/ })).toBeVisible();
  // Geist Mono on titles, Geist on body text
  expect(await page.locator("h1").first().evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/Geist Mono/i);
  expect(await page.locator("body").evaluate((el) => getComputedStyle(el).fontFamily)).toMatch(/Geist/i);

  // A memory saved by an earlier version with "calm" is shown as Unspecified (data kept as stored).
  await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem("soundscape.demo.v2") ?? "null") ?? {
      version: 2, userId: "demo-e2e", soundmarks: [], playlists: [], usage: {}, saveKeys: {}, drops: [], pickups: {}, reported: [], events: [], sampleSeeded: false,
    };
    const now = new Date().toISOString();
    raw.soundmarks.push({
      id: "legacy-calm-1", collection: "personal", captureSource: "manual", correctedFromRecognition: false,
      track: { title: "Legacy Old Song", artist: "Old Artist", album: null, releaseDate: null, artworkUrl: null, songLink: null, spotifyUrl: null, appleMusicUrl: null, spotifyId: null, appleMusicId: null, isrc: null },
      memoryTitle: null, capturedAt: now, timezone: "Asia/Seoul", location: null, placeLabel: null, emotion: "calm", note: null,
      photoPath: null, pickup: null, identifiedAt: null, createdAt: now, updatedAt: now,
    });
    localStorage.setItem("soundscape.demo.v2", JSON.stringify(raw));
    localStorage.setItem("soundscape.collection", "personal");
  });
  await page.goto("/memory/legacy-calm-1");
  await expect(page.getByRole("heading", { name: "Legacy Old Song" })).toBeVisible();
  await expect(page.getByText("Unspecified").first()).toBeVisible();
  await expect(page.getByText(/\bCalm\b/)).toHaveCount(0);
});

test("playlists: more than three can be created — no paywall, no monthly counter", async ({ page }) => {
  await fresh(page, "/explore");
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
  await fresh(page, "/edition");
  await expect(page.getByRole("heading", { name: /Choose memories/ })).toBeVisible();
  const rows = page.locator("label:has(input[type=checkbox])");
  const firstTitle = (await rows.nth(0).locator("b").innerText()).trim();
  const secondTitle = (await rows.nth(1).locator("b").innerText()).trim();
  await page.getByRole("button", { name: "Clear" }).click();
  await rows.nth(0).locator("input").check();
  await page.getByRole("button", { name: /Next: title & art/ }).click();
  await page.getByLabel("Album title").fill("E2E Album Title");
  await page.getByRole("button", { name: "Preview my album" }).click();
  await expect(page.frameLocator("iframe[title='Memory Album preview']").getByText("E2E Album Title").first()).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Download album \(HTML\)/ }).click()]);
  const html = await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
  expect(html).toContain("E2E Album Title");
  expect(html).toContain(firstTitle.replace(/&/g, "&amp;"));
  if (secondTitle !== firstTitle) expect(html).not.toContain(secondTitle);
  expect(download.suggestedFilename()).toMatch(/\.html$/);
});

test("appearance: Night choice persists across reload without a flash of the other theme", async ({ page }) => {
  await fresh(page, "/explore");
  await page.getByRole("group", { name: "Appearance" }).first().getByRole("button", { name: /Night/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "night");
  // Capture the theme attribute at DOMContentLoaded (before React hydrates)
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => ((window as unknown as { __t: string | null }).__t = document.documentElement.getAttribute("data-theme")));
  });
  await page.reload();
  expect(await page.evaluate(() => (window as unknown as { __t: string | null }).__t)).toBe("night");
  await page.getByRole("group", { name: "Appearance" }).first().getByRole("button", { name: /Day/ }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "day");
});

test.describe("location denied", () => {
  test("capture saves as unplaced; Explore still works without permission", async ({ page }) => {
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

    await page.goto("/explore");
    await page.getByRole("button", { name: "Use my current location" }).click();
    await expect(page.getByText(/Location is blocked for this site/)).toBeVisible();
    await expect(page.getByLabel("Explore location")).toBeVisible();
  });
});

test("detect in demo mode records with the mic, then reports recognition unavailable with recovery paths", async ({ page }) => {
  await fresh(page);
  await page.getByRole("button", { name: "Detect a song" }).first().click();
  await expect(page.getByText(/Listening…/)).toBeVisible();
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
  await expect(page.getByText(/Listening…/)).toBeVisible();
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

test("research events export: new event names, no coordinates or notes", async ({ page }) => {
  await fresh(page, "/explore");
  await setOrigin(page, "KAIST, Daejeon");
  await page.getByRole("complementary", { name: "Selected Drop" }).getByRole("button", { name: /Pick up this/ }).click();
  await page.getByRole("dialog", { name: "A sound left for you" }).getByRole("button", { name: /Pick up/ }).last().click();
  await expect(page.getByText("Picked up.")).toBeVisible();
  await page.goto("/settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export JSON" }).click()]);
  const text = await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString("utf8"));
  const names = new Set((JSON.parse(text) as { events: { name: string }[] }).events.map((e) => e.name));
  for (const n of ["explore_opened", "location_changed", "pickup_completed"]) expect(names.has(n), n).toBe(true);
  expect(text).not.toMatch(/36\.37\d{2}/);
});

for (const width of [360, 390, 402, 768, 1280]) {
  test(`no horizontal overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width > 800 ? 900 : 820 });
    await fresh(page, "/explore");
    for (const p of ["/explore", "/capture", "/archive", "/archive/map", "/archive/collections", "/playlists/new", "/edition", "/products", "/settings", "/drop/sample-drop-p1", "/lab/mood"]) {
      await page.goto(p);
      await page.waitForLoadState("networkidle").catch(() => undefined);
      await page.waitForTimeout(300);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `${p} overflows by ${overflow}px`).toBeLessThanOrEqual(0);
    }
  });
}
