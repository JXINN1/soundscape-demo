/**
 * Study accounts (ID + password): shared rules, and the demo implementation (this browser only) — hashed
 * passwords, one Archive per account, the first account adopting pre-account data, sign out / sign in.
 * The live implementation maps the same calls to Supabase Auth (see liveRepo.ts); its Supabase settings are
 * covered by the deploy guide, not here.
 */
import { describe, expect, it } from "vitest";
import { blankTrack } from "@/lib/domain/drops";
import type { NewSoundmarkInput } from "@/lib/domain/types";
import { DEMO_ACCOUNTS_KEY, DemoRepository, demoDataKey, type KeyValueStorage, type PhotoStore } from "@/lib/repo/demoRepo";
import { accountEmail } from "@/lib/repo/liveRepo";
import { credentialProblem, normalizeUsername } from "@/lib/repo/types";

class MemStorage implements KeyValueStorage {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}
const photos: PhotoStore = { put: async () => undefined, delete: async () => undefined, url: async () => null };
const input = (title: string): NewSoundmarkInput => ({
  clientRequestId: `req-${title}`, collection: "personal", captureSource: "manual", correctedFromRecognition: false,
  track: blankTrack(title, "Artist"), memoryTitle: null, capturedAt: "2026-12-04T10:00:00.000Z", timezone: "Asia/Seoul",
  location: null, placeLabel: null, emotion: "calm", note: null,
});
const titles = async (r: DemoRepository) => (await r.listSoundmarks("personal")).map((m) => m.track?.title).sort();

describe("ID / password rules", () => {
  it("IDs are normalised and checked; passwords need 8+ characters and must match", () => {
    expect(normalizeUsername("  Jalen.K ")).toBe("jalen.k");
    expect(credentialProblem("jalen.k", "longenough", "longenough")).toBeNull();
    expect(credentialProblem("jk", "longenough")).toMatch(/^ID/);
    expect(credentialProblem("has space", "longenough")).toMatch(/^ID/);
    expect(credentialProblem("_start", "longenough")).toMatch(/^ID/);
    expect(credentialProblem("한글아이디", "longenough")).toMatch(/^ID/);
    expect(credentialProblem("jalen", "short")).toMatch(/at least 8/);
    expect(credentialProblem("jalen", "longenough", "different1")).toMatch(/don't match/);
  });
  it("live accounts use an internal address that never receives mail", () => {
    expect(accountEmail("Jalen.K")).toMatch(/^jalen\.k@[a-z0-9.-]+\.[a-z]{2,}$/);
  });
});

describe("demo accounts (this browser)", () => {
  it("sign up → signed in; passwords are stored hashed, never as text", async () => {
    const st = new MemStorage();
    const r = new DemoRepository(st, photos);
    expect(await r.currentAccount()).toBeNull();
    const a = await r.signUpWithUsername("Mina_01", "correct horse");
    expect(a.username).toBe("mina_01");
    expect(await r.currentAccount()).toEqual(a);
    const stored = st.getItem(DEMO_ACCOUNTS_KEY)!;
    expect(stored).not.toContain("correct horse");
    expect(JSON.parse(stored).mina_01.hash).toMatch(/^[A-Za-z0-9+/=]{40,}$/);
    await expect(r.signUpWithUsername("mina_01", "another pass")).rejects.toMatchObject({ code: "username_taken" });
    await expect(r.signUpWithUsername("x", "correct horse")).rejects.toMatchObject({ code: "invalid_credentials_format" });
  });

  it("each account has its own Archive; sign out / sign in switches between them", async () => {
    const st = new MemStorage();
    const r = new DemoRepository(st, photos);
    await r.signUpWithUsername("mina", "password-1");
    await r.createSoundmark(input("Mina Song"), "demo");
    await r.signOut();
    expect(await r.currentAccount()).toBeNull();
    await r.signUpWithUsername("joon", "password-2");
    expect(await titles(r)).toEqual([]); // a new account starts empty
    await r.createSoundmark(input("Joon Song"), "demo");
    await r.signOut();
    await expect(r.signInWithUsername("mina", "wrong-password")).rejects.toMatchObject({ code: "wrong_credentials" });
    await expect(r.signInWithUsername("nobody", "password-1")).rejects.toMatchObject({ code: "wrong_credentials" });
    await r.signInWithUsername("MINA", "password-1");
    expect(await titles(r)).toEqual(["Mina Song"]);
    // a fresh repository on the same browser restores the signed-in account and its data
    const again = new DemoRepository(st, photos);
    expect((await again.currentAccount())?.username).toBe("mina");
    expect(await titles(again)).toEqual(["Mina Song"]);
    expect(JSON.parse(st.getItem(demoDataKey("joon"))!).soundmarks).toHaveLength(1);
  });

  it("the first account on a browser takes over memories saved before accounts; later accounts don't", async () => {
    const st = new MemStorage();
    const before = new DemoRepository(st, photos); // no account: the pre-account key, as in older versions
    await before.createSoundmark(input("Old Song"), "demo");
    const r = new DemoRepository(st, photos);
    await r.signUpWithUsername("first", "password-1");
    expect(await titles(r)).toEqual(["Old Song"]);
    await r.signOut();
    await r.signUpWithUsername("second", "password-2");
    expect(await titles(r)).toEqual([]);
  });
});
