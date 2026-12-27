import { expect, test, type Page } from "@playwright/test";

/**
 * Business & growth upgrade, demo mode (Preview): the working ranking loop with simulated sample listeners,
 * real-flow invites between two accounts of this browser, Soundscape Wrapped with a shareable card, keepsake
 * waitlist and the partners page. Screenshots go to test-results/screens (6x_*).
 */

const KAIST = { latitude: 36.37112, longitude: 127.36488 };
const SHOTS = "test-results/screens";
const TILE_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP4/+/ffwAJ+wP9BUMwUQAAAABJRU5ErkJggg==", "base64");
const PASSWORD = "listen-here-42";

async function signUp(page: Page, id = `tester${Math.floor(Math.random() * 1e6)}`) {
  await page.getByRole("tab", { name: "Create account" }).click();
  await page.getByLabel("ID").fill(id);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("tab", { name: "Create account" })).toHaveCount(0);
  return id;
}
async function fresh(page: Page, start = "/explore/contributors") {
  await page.route(/tile\.openstreetmap\.org/, (r) => r.fulfill({ body: TILE_PNG, contentType: "image/png", headers: { "access-control-allow-origin": "*" } }));
  await page.route(/open\.spotify\.com/, (r) => r.abort());
  await page.goto("/settings");
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
    indexedDB.deleteDatabase("soundscape-photos");
  });
  await page.reload();
  const id = await signUp(page);
  await page.goto(start);
  return id;
}
async function signOut(page: Page) {
  await page.goto("/settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Sign out" }).last().click();
  await expect(page.getByRole("tab", { name: "Sign in" })).toBeVisible();
}
async function saveMemory(page: Page, title: string, artist: string) {
  await page.goto("/capture");
  await page.getByRole("button", { name: "Choose a song" }).first().click();
  await page.getByLabel("Song title").fill(title);
  await page.getByLabel("Artist").fill(artist);
  await page.getByRole("button", { name: /^Continue/ }).click();
  await page.getByRole("group", { name: "How did this moment feel?" }).getByRole("button", { name: "Calm" }).click();
  await page.getByRole("button", { name: /Save Soundmark/ }).click();
  await expect(page.getByText(/Saved to My Archive/)).toBeVisible();
}
const settle = (page: Page) => expect(page.locator(".orb-ph")).toHaveCount(0, { timeout: 20_000 });
const credits = (page: Page) => page.getByRole("region", { name: "My Credits" }).locator("p").first();

test.describe("working ranking loop (Preview)", () => {
  test.use({ geolocation: KAIST, permissions: ["geolocation"] });

  test("Drop → sample listeners pick it up → points, rank and milestone move; credits become bonus recognitions", async ({ page }) => {
    await fresh(page);
    await expect(page.getByRole("button", { name: /^7th: .*\(you\), 3 points/ })).toBeVisible();
    await expect(page.getByRole("list", { name: "How it works" })).toBeVisible();
    await expect(page.getByLabel("This week's milestones")).toContainText("none yet"); // 3 points, first milestone at 10
    await expect(page.getByRole("list", { name: "How it works" })).toContainText("+2");

    // leave a Drop from a fresh memory
    await saveMemory(page, "Holocene", "Bon Iver");
    await page.getByRole("button", { name: "Drop on the shared field" }).click();
    const sheet = page.getByRole("dialog", { name: "Leave a Sound Drop" });
    await sheet.getByLabel("Title").fill("Pond at dusk");
    await sheet.getByRole("radio", { name: /Here, where this memory was saved/ }).check();
    await sheet.getByLabel("Public place name").fill("Pond bench");
    await sheet.getByRole("button", { name: "Preview what becomes public" }).click();
    await sheet.getByRole("button", { name: "Publish Drop" }).click();
    await expect(page.getByText("Dropped on the KAIST Shared Field")).toBeVisible();

    // ten minutes later (test data: the Drop is moved back in time in this browser's store)
    await page.evaluate(() => {
      const key = "soundscape.demo.v3:" + localStorage.getItem("soundscape.demo.account");
      const s = JSON.parse(localStorage.getItem(key)!);
      s.drops[0].createdAt = new Date(Date.now() - 10 * 60_000).toISOString();
      localStorage.setItem(key, JSON.stringify(s));
    });
    await page.goto("/explore/pickup");
    const card = page.getByRole("link", { name: /Top Contributors/ });
    await expect(card).toContainText(/\+\d+ new points?/); // since the last visit
    await card.click();
    const me = page.getByRole("button", { name: /\(you\), \d+ points/ });
    const label = (await me.getAttribute("aria-label"))!;
    const pts = Number(label.match(/(\d+) points/)![1]);
    expect(pts).toBeGreaterThanOrEqual(11); // 3 + Drop 2 + sample listeners 2–5 × 3
    expect(Number(label.match(/^(\d+)/)![1])).toBeLessThan(7); // moved up from #7
    await expect(page.getByLabel("This week's milestones")).toContainText("+1 C secured");
    await expect(page.getByRole("heading", { name: "My Drops" })).toHaveCount(0);
    // the breakdown adds up to the board's points; the board name follows the account and can be changed
    await expect(page.locator(".cb-me")).toContainText(new RegExp(`= ${pts} pts this week`));
    await page.getByRole("button", { name: "Change name" }).click();
    await page.getByLabel(/Board name/).fill("pond.walker");
    await page.getByRole("button", { name: "Save name" }).click();
    await expect(page.locator(".cb-me")).toContainText(/Shown on the board as\s*pond\.walker/);
    await expect(page.getByRole("button", { name: /^\d+\w\w: pond\.walker \(you\)/ })).toBeVisible();
    await settle(page);
    await page.screenshot({ path: `${SHOTS}/60_ranking_loop_390.png`, fullPage: true });

    // spend credits on bonus recognitions
    await expect(credits(page)).toContainText("25");
    await page.getByRole("button", { name: "3 bonus recognitions for 3 credits" }).click();
    await expect(credits(page)).toContainText("22");
    await expect(page.getByRole("region", { name: "My Credits" })).toContainText("3 bonus recognitions ready");
  });
});

test.describe("invite a friend (Preview, two accounts in this browser)", () => {
  test.use({ geolocation: KAIST, permissions: ["geolocation"] });

  test("friend signs up from the link, saves a first memory → both get +2 C once", async ({ page }) => {
    const inviter = await fresh(page);
    const link = (await page.getByLabel("Your invite link").textContent())!.trim();
    expect(link).toMatch(/\/invite\/[a-z0-9]{8}$/);
    await settle(page);
    await page.getByRole("region", { name: "Invite a friend" }).or(page.locator(".invite-card")).first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${SHOTS}/61_invite_card_390.png` });
    await signOut(page);

    await page.goto("/" + link.split("/").slice(1).join("/"));
    await expect(page.getByRole("note")).toContainText("A friend invited you");
    await expect(page.getByRole("tab", { name: "Create account" })).toHaveAttribute("aria-selected", "true");
    await page.screenshot({ path: `${SHOTS}/62_invite_signup_390.png` });
    const friend = `friend${Math.floor(Math.random() * 1e5)}`;
    await page.getByLabel("ID").fill(friend);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByLabel("Confirm password").fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByText("Invite applied.")).toBeVisible();
    await saveMemory(page, "Ditto", "NewJeans");
    await page.goto("/explore/contributors");
    await expect(credits(page)).toContainText("27");
    await expect(page.getByRole("region", { name: "My Credits" })).toContainText("Welcome bonus");
    await page.reload();
    await expect(credits(page)).toContainText("27"); // once

    await signOut(page);
    await page.getByLabel("ID").fill(inviter);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("tab", { name: "Sign in" })).toHaveCount(0);
    await page.goto("/explore/contributors");
    await expect(credits(page)).toContainText("27");
    await expect(page.getByRole("region", { name: "My Credits" })).toContainText("a friend saved their first memory");
    await expect(page.locator(".invite-card")).toContainText("1 joined · 1 rewarded");
    // the inviter can't use their own link
    await page.goto("/" + link.split("/").slice(1).join("/"));
    await expect(page.getByText(/That.s your own invite link/)).toBeVisible();
  });
});

test.describe("Soundscape Wrapped", () => {
  test("year story from my memories, shareable 1080×1920 card", async ({ page }) => {
    await fresh(page, "/settings");
    await page.evaluate(() => {
      const key = "soundscape.demo.v3:" + localStorage.getItem("soundscape.demo.account");
      const data = JSON.parse(localStorage.getItem(key) ?? "{}");
      const y = new Date().getFullYear();
      const t = (title: string, artist: string) => ({ title, artist, album: null, releaseDate: null, artworkUrl: null, songLink: null, spotifyUrl: null, appleMusicUrl: null, spotifyId: null, appleMusicId: null, isrc: null });
      const rows: [string, string, string, string, number, number, number][] = [
        ["Holocene", "Bon Iver", "calm", "Duck Pond", 2, 3, 23], ["Holocene", "Bon Iver", "calm", "Duck Pond", 3, 14, 22],
        ["Spring Day", "BTS", "nostalgic", "Creative Learning Bldg (E11)", 3, 20, 18], ["Ditto", "NewJeans", "nostalgic", "KAIST Main Gate", 11, 1, 8],
        ["Hype Boy", "NewJeans", "excited", "Sports Complex", 8, 9, 19], ["Rain", "Taeyeon", "sad", "Library (E9)", 10, 12, 23],
        ["Love wins all", "IU", "romantic", "Tteul (Yard)", 5, 9, 21], ["Weightless", "Marconi Union", "calm", "Duck Pond", 11, 18, 23],
      ];
      data.soundmarks = rows.map(([title, artist, emotion, place, m, d, h], i) => {
        const at = new Date(y, m, d, h, 15).toISOString();
        return { id: `wr-${i}`, collection: "personal", captureSource: "manual", correctedFromRecognition: false, track: t(title, artist), memoryTitle: null,
          capturedAt: at, timezone: "Asia/Seoul", location: { lat: 36.37, lng: 127.362 + i * 0.001, accuracy: 15, source: "device" }, placeLabel: place,
          emotion, note: null, photoPath: null, pickup: null, identifiedAt: null, createdAt: at, updatedAt: at };
      });
      localStorage.setItem(key, JSON.stringify(data));
    });
    await page.goto("/wrapped");
    const story = page.getByRole("region", { name: /Soundscape Wrapped \d{4}/ }).or(page.locator(".wr-story"));
    await expect(page.getByRole("group", { name: /^1 of 6: Your year/ })).toBeVisible();
    await expect(story.first()).toContainText("8 moments kept");
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${SHOTS}/63_wrapped_intro_390.png` });
    await page.getByRole("button", { name: "Next", exact: true }).last().click();
    await expect(page.getByRole("group", { name: /^2 of 6: Feelings/ })).toContainText("Mostly");
    await expect(page.getByRole("group", { name: /^2 of 6/ })).toContainText("Calm");
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${SHOTS}/64_wrapped_feelings_390.png` });
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("group", { name: /^3 of 6: Song of the year/ })).toContainText("Holocene");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("group", { name: /^4 of 6: Places/ })).toContainText("Duck Pond");
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${SHOTS}/65_wrapped_places_390.png` });
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    const last = page.getByRole("group", { name: /^6 of 6: Your listening persona/ });
    await expect(last).toContainText("The Midnight Drifter");
    await expect(last.getByRole("img", { name: /Wrapped \d{4} share card/ })).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${SHOTS}/66_wrapped_persona_390.png` });
    const [png] = await Promise.all([page.waitForEvent("download"), last.getByRole("button", { name: "Save image" }).click()]);
    expect(png.suggestedFilename()).toMatch(/^Soundscape_Wrapped_\d{4}_(day|night)\.png$/);
    await png.saveAs(`${SHOTS}/wrapped_card.png`);
    // the Archive points to it
    await page.goto("/archive");
    if (new Date().getMonth() === 11) await expect(page.getByRole("link", { name: /Open your Soundscape Wrapped/ })).toBeVisible();
  });
});

test.describe("keepsakes and partners", () => {
  test("pre-order and waitlist with contact details and previews; cancel asks first; partners page", async ({ page }) => {
    await fresh(page, "/products");
    const album = page.getByRole("article", { name: "Printed Memory Album" });
    await expect(album).toContainText("₩19,900");
    await expect(album).not.toContainText(/Pre-launch|#\d|waiting/);
    await album.getByRole("button", { name: "Pre-order" }).click();
    const sheet = page.getByRole("dialog", { name: /Printed Memory Album/ });
    await expect(sheet.getByLabel(/Printed album preview/)).toBeVisible();
    await sheet.getByRole("button", { name: "Place pre-order" }).click();
    await expect(sheet.getByRole("alert")).toContainText("Enter a name");
    await sheet.getByLabel("Your name").fill("Jiwoo Kim");
    await sheet.getByLabel("Email or phone").fill("not-a-contact");
    await sheet.getByRole("button", { name: "Place pre-order" }).click();
    await expect(sheet.getByRole("alert")).toContainText("email address or a phone number");
    await sheet.getByLabel("Email or phone").fill("010-1234-5678");
    await page.screenshot({ path: `${SHOTS}/67_preorder_sheet_390.png` });
    await sheet.getByRole("button", { name: "Place pre-order" }).click();
    await expect(sheet.getByRole("status")).toContainText("Pre-order received");
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(album.getByRole("status")).toHaveText(/You're on the waitlist/);
    // cancelling asks first; "Keep it" keeps it
    await album.getByRole("button", { name: "Cancel pre-order" }).click();
    const confirm = page.getByRole("dialog", { name: "Cancel your pre-order?" });
    await confirm.getByRole("button", { name: "Keep it" }).click();
    await expect(album.getByRole("status")).toHaveText(/You're on the waitlist/);
    await album.getByRole("button", { name: "Cancel pre-order" }).click();
    await page.getByRole("dialog", { name: "Cancel your pre-order?" }).getByRole("button", { name: "Cancel pre-order" }).click();
    await expect(album.getByRole("button", { name: "Pre-order" })).toBeVisible();

    // NFC tag: choose a style, join
    const nfc = page.getByRole("article", { name: "NFC Memory Tag" });
    await nfc.getByRole("button", { name: "Join the waitlist" }).click();
    const ns = page.getByRole("dialog", { name: /NFC Memory Tag/ });
    await ns.getByRole("radio", { name: /Card/ }).click();
    await expect(ns.getByRole("radio", { name: /Card/ })).toHaveAttribute("aria-checked", "true");
    await ns.getByRole("button", { name: "More" }).click();
    await ns.getByLabel("Your name").fill("Jiwoo Kim");
    await ns.getByLabel("Email or phone").fill("jiwoo@example.com");
    await page.screenshot({ path: `${SHOTS}/68_nfc_sheet_390.png` });
    await ns.getByRole("button", { name: "Join the waitlist" }).click();
    await expect(ns.getByRole("status")).toContainText("You're on the waitlist");
    await ns.getByRole("button", { name: "Done" }).click();
    await page.reload();
    await expect(page.getByRole("article", { name: "NFC Memory Tag" }).getByRole("status")).toHaveText(/You're on the waitlist/);

    // partners
    await page.goto("/partners");
    await expect(page.getByRole("heading", { level: 1, name: "Turn the music people love into visits." })).toBeVisible();
    const report = page.getByRole("article", { name: /Sample Place Insights report/ }).first();
    await report.getByRole("tab", { name: "Time of day" }).click();
    await expect(report.getByRole("table", { name: /weekday/ })).toBeVisible();
    await report.getByRole("button", { name: "Last 3 months" }).click();
    await expect(report).toContainText("512");
    const fp = page.getByRole("article", { name: /Featured Pick preview/ }).first();
    await fp.getByRole("tab", { name: "Song page" }).click();
    await expect(fp).toContainText("Picked by Your café");
    const plans = page.locator("#offers article.offer");
    await expect(plans.nth(0)).toHaveAccessibleName("Place Insights");
    await expect(plans.nth(1)).toHaveAccessibleName("Featured Pick");
    await expect(page.locator("#offers")).not.toContainText(/Pre-launch|#\d/);
    await settle(page);
    await page.screenshot({ path: `${SHOTS}/69_partners_390.png`, fullPage: true });
    const featured = page.getByRole("article", { name: "Featured Pick" });
    await featured.getByRole("button", { name: "Join the waitlist" }).click();
    const fs = page.getByRole("dialog", { name: /Featured Pick/ });
    await fs.getByLabel("Company or place name").fill("Café Lumen");
    await expect(fs).toContainText("Picked by Café Lumen"); // the preview uses your name
    await fs.getByLabel("Email or phone").fill("hello@cafelumen.kr");
    await fs.getByRole("checkbox", { name: /sponsor/ }).check();
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({ path: `${SHOTS}/70_partner_sheet_1440.png` });
    await fs.getByRole("button", { name: "Join the waitlist" }).click();
    await expect(fs.getByRole("status")).toContainText("Café Lumen");
    await fs.getByRole("button", { name: "Done" }).click();
    await expect(featured.getByRole("status")).toHaveText(/You're on the waitlist/);
    await featured.getByRole("button", { name: "Leave waitlist" }).click();
    await page.getByRole("dialog", { name: "Leave waitlist?" }).getByRole("button", { name: "Leave waitlist" }).click();
    await expect(featured.getByRole("button", { name: "Join the waitlist" })).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/71_partners_1440.png`, fullPage: true });
  });
});

test.describe("desktop", () => {
  test("ranking v2 and Wrapped at 1440", async ({ page }) => {
    await fresh(page);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect(page.getByRole("button", { name: /^1st place: / })).toBeVisible();
    await settle(page);
    await page.screenshot({ path: `${SHOTS}/72_ranking_v2_1440.png`, fullPage: true });
  });
});
