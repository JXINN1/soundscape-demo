/**
 * Contributor ranking model: Seoul calendar periods, reward table, and the Preview's preset board (fictional,
 * consistent numbers, different per period) with a simulated wallet that never touches recognition quota.
 */
import { describe, expect, it } from "vitest";
import {
  BOARD_PERIODS, PERIOD_REWARDS, periodBounds, periodLabel, pointsToNext, previewBoard, previewWalletStart, PREVIEW_CONTRIBUTORS,
} from "@/lib/discovery/contributors";
import { DemoRepository, type KeyValueStorage, type PhotoStore } from "@/lib/repo/demoRepo";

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
const NOW = new Date("2026-12-09T03:00:00Z"); // Wed Dec 9, 12:00 KST

describe("periods (Asia/Seoul)", () => {
  it("weeks start Monday 00:00 KST; months and years by the Seoul calendar", () => {
    expect(periodBounds("week", NOW)).toEqual({ start: "2026-12-06T15:00:00.000Z", end: "2026-12-13T15:00:00.000Z" });
    expect(periodBounds("month", NOW)).toEqual({ start: "2026-11-30T15:00:00.000Z", end: "2026-12-31T15:00:00.000Z" });
    expect(periodBounds("year", NOW)).toEqual({ start: "2025-12-31T15:00:00.000Z", end: "2026-12-31T15:00:00.000Z" });
    // 23:30 UTC on Sunday is already Monday in Seoul
    expect(periodBounds("week", new Date("2026-12-13T15:30:00Z")).start).toBe("2026-12-13T15:00:00.000Z");
    expect(periodLabel("week", "2026-12-06T15:00:00.000Z")).toBe("Dec 7 – 13");
    expect(periodLabel("month", "2026-11-30T15:00:00.000Z")).toBe("December 2026");
  });
  it("reward table", () => {
    expect(PERIOD_REWARDS).toEqual({ week: [10, 5, 3], month: [30, 20, 10], year: [100, 60, 30] });
  });
});

describe("Preview board (preset, fictional)", () => {
  it("12 contributors + You, consistent numbers, sorted, different order per period", () => {
    expect(PREVIEW_CONTRIBUTORS).toHaveLength(12);
    const orders = BOARD_PERIODS.map(({ id }) => {
      const b = previewBoard(id, "mina", previewWalletStart(NOW), NOW);
      expect(b.source).toBe("preview");
      expect(b.rows).toHaveLength(13);
      expect(b.rows.filter((r) => r.isMe)).toHaveLength(1);
      b.rows.forEach((r, i) => {
        expect(r.rank).toBe(i + 1);
        if (i) expect(r.points).toBeLessThanOrEqual(b.rows[i - 1].points);
        expect(r.pickupsReceived).toBeGreaterThanOrEqual(r.points);
        expect(r.collectors).toBeLessThanOrEqual(r.points);
        expect(r.drops).toBeGreaterThan(0);
      });
      expect(b.me?.displayName).toBe("mina");
      return b.rows.slice(0, 3).map((r) => r.contributorId).join();
    });
    expect(new Set(orders).size).toBe(3);
  });
  it("wallet starts at 25 credits: 28 earned − 3 redeemed", () => {
    const w = previewWalletStart(NOW);
    expect(w.balance).toBe(25);
    expect(w.history.reduce((n, h) => n + h.credits, 0)).toBe(25);
  });
  it("points to the next rank", () => {
    const b = previewBoard("week", "mina", previewWalletStart(NOW), NOW);
    expect(pointsToNext(b.rows, b.me)).toEqual({ gap: 2, target: 6 }); // You 3 · #6 has 4
    expect(pointsToNext(b.rows, { rank: 1, points: 9 })).toBeNull();
  });
  it("demo redemption is simulated in this browser only (per account) and refuses overspending", async () => {
    const st = new MemStorage();
    const r = new DemoRepository(st, photos);
    await r.signUpWithUsername("mina", "password-1");
    const before = await r.contributorBoard("kaist", "week");
    expect(before.wallet.balance).toBe(25);
    const after = await r.redeemCredits(1, "1 bonus recognition");
    expect(after.balance).toBe(24);
    expect(after.history[0]).toMatchObject({ kind: "redeemed", credits: -1 });
    expect((await r.contributorBoard("kaist", "month")).wallet.balance).toBe(24);
    await expect(r.redeemCredits(100, "x")).rejects.toMatchObject({ code: "insufficient_credits" });
    // nothing touched the recognition quota
    expect([...st.map.keys()].some((k) => /recogn|quota/i.test(k))).toBe(false);
  });
});

describe("live-site sample switch (NEXT_PUBLIC_RANKING_SAMPLE)", () => {
  it("serves the labelled preview board and simulates redemption per account, in this browser only", async () => {
    const mem = new Map<string, string>();
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const { sampleBoard, sampleRedeem } = await import("@/lib/repo/sampleBoard");
    const b = sampleBoard("week", "user-a", "jalen");
    expect(b.source).toBe("preview");
    expect(b.me?.displayName).toBe("jalen");
    expect(b.wallet.balance).toBe(25);
    expect(sampleRedeem("user-a", 5, "5 bonus recognitions").balance).toBe(20);
    expect(sampleBoard("week", "user-a", "jalen").wallet.balance).toBe(20);
    expect(sampleBoard("week", "user-b", "other").wallet.balance).toBe(25); // per account
    expect(() => sampleRedeem("user-a", 99, "x")).toThrow(/Not enough credits/);
    delete (globalThis as { localStorage?: unknown }).localStorage;
  });
});
