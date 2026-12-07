/**
 * Migration 0007 — field_contributor_board: 1 point per (other registered collector, Drop); self-pickups, repeat
 * saves, other songs of the same Drop, guests and curated picks never count; calendar periods in Asia/Seoul;
 * previous winners; the listener's pending credits; no minimum threshold.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { KAIST_SEED_DROPS } from "@/lib/fields/kaistSeed.generated";
import { periodBounds } from "@/lib/discovery/contributors";
import { createDb, USER_A, USER_B, USER_C, type TestDb } from "./helpers/pg";

const root = path.resolve(import.meta.dirname, "../..");
const strip = (s: string) => s.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
const seedSql = strip(readFileSync(path.join(root, "supabase/seed/kaist_beta_v1.sql"), "utf8"));
const USER_D = "44444444-4444-4444-8444-444444444444"; // a guest (anonymous) session
const USER_E = "55555555-5555-4555-8555-555555555555";

type Board = {
  start: string; end: string;
  rows: { rank: number; contributorId: string; displayName: string | null; points: number; drops: number; pickupsReceived: number; collectors: number; emotion: string | null }[];
  me: { rank: number | null; points: number; isMe: boolean } | null;
  previousWinners: { rank: number; points: number }[];
  rewards: { kind: string; credits: number; label: string }[];
};

const rid = (tag: string) => `00000000-0000-4000-8000-${Buffer.from(tag).toString("hex").padStart(12, "0").slice(-12)}`;
const publish = (t: TestDb, req: string, alias: string, emotion: string, songs: number) =>
  t.rpc<{ drop: { id: string } }>(
    `select public.publish_drop($1, $2, 'A walk', 'heard_here', 'public words', $3, $4, null, 'Bench', 36.37112, 127.36488, $5::jsonb, null, null) as r`,
    [rid(req), songs > 1 ? "playlist" : "moment", emotion, alias, JSON.stringify(Array.from({ length: songs }, (_, i) => ({ title: `Song ${req} ${i}`, artist: "Artist" })))],
  );
const pick = (t: TestDb, req: string, drop: string, positions: number[]) =>
  t.rpc<{ status: string }>(`select public.pick_up_drop($1, $2, $3::int[], null, null) as r`, [rid(req), drop, positions]);
const board = (t: TestDb, period: string, at?: string) =>
  t.rpc<Board>(`select public.field_contributor_board('kaist', $1, $2::timestamptz) as r`, [period, at ?? null]);

describe("field_contributor_board (0007)", () => {
  let t: TestDb;
  let dropA = "";
  let dropB = "";
  beforeAll(async () => {
    t = await createDb();
    await t.db.exec(`alter table auth.users add column is_anonymous boolean not null default false;
      insert into auth.users (id, is_anonymous) values ('${USER_D}', true), ('${USER_E}', false);`);
    await t.rows(seedSql);
    dropA = (await t.as(USER_A, () => publish(t, "cb-a1", "mina.k", "calm", 3))).drop.id; // a 3-song playlist
    dropB = (await t.as(USER_B, () => publish(t, "cb-b1", "joon", "excited", 1))).drop.id;
    await t.as(USER_A, () => pick(t, "cb-p1", dropA, [0])); // self → no point
    await t.as(USER_B, () => pick(t, "cb-p2", dropA, [0, 1])); // B → A: 1 point (two songs of one Drop)
    await t.as(USER_B, () => pick(t, "cb-p3", dropA, [2])); // same Drop again → still 1 point
    await t.as(USER_C, () => pick(t, "cb-p4", dropA, [0])); // C → A: +1
    await t.as(USER_D, () => pick(t, "cb-p5", dropA, [1])); // guest → no point
    await t.as(USER_E, () => pick(t, "cb-p6", dropB, [0])); // E → B: 1 point
    await t.as(USER_C, () => pick(t, "cb-p7", KAIST_SEED_DROPS[0].id, [0])); // curated → never counts
  }, 120_000);
  afterAll(async () => {
    await t?.db.close();
  });

  it("counts one point per other registered collector per Drop; ranks without a minimum", async () => {
    const b = await t.as(USER_C, () => board(t, "week"));
    expect(b.rows.map((r) => [r.rank, r.displayName, r.points, r.collectors, r.pickupsReceived, r.drops])).toEqual([
      [1, "mina.k", 2, 2, 4, 1], // B (3 songs of one Drop) + C; A's self-pickup and the guest don't count
      [2, "joon", 1, 1, 1, 1],
    ]);
    expect(b.rows[0].emotion).toBe("calm");
    expect(b.rows[0].contributorId).toMatch(/^c[0-9a-f]{10}$/); // opaque handle, never a user id
    expect(JSON.stringify(b)).not.toContain(USER_A);
    // C has no Drops: their own line is still there, unranked
    expect(b.me).toMatchObject({ rank: null, points: 0, isMe: true });
    expect((await t.as(USER_B, () => board(t, "month"))).me).toMatchObject({ rank: 2, points: 1 });
    expect((await t.as(null, () => board(t, "year"))).me).toBeNull(); // signed out: board only
  });

  it("uses calendar periods in Asia/Seoul (same bounds as the app)", async () => {
    const at = "2026-12-06T16:30:00Z"; // Mon Dec 7, 01:30 in Seoul
    for (const p of ["week", "month", "year"] as const) {
      const b = await t.as(null, () => board(t, p, at));
      const want = periodBounds(p, new Date(at));
      expect([new Date(b.start).toISOString(), new Date(b.end).toISOString()]).toEqual([want.start, want.end]);
    }
    expect(periodBounds("week", new Date(at)).start).toBe("2026-12-06T15:00:00.000Z"); // Mon 00:00 KST
  });

  it("previous winners and the listener's pending credits after a period closes", async () => {
    // move all pickups into last week, then look at this week
    const now = new Date();
    const lastWeek = new Date(Date.parse(periodBounds("week", now).start) - 2 * 86400_000).toISOString();
    await t.db.exec(`update public.pickup_facts set first_at = '${lastWeek}'`);
    const b = await t.as(USER_A, () => board(t, "week"));
    expect(b.rows).toEqual([]);
    expect(b.previousWinners.map((w) => [w.rank, w.points])).toEqual([[1, 2], [2, 1]]);
    expect(b.rewards).toContainEqual(expect.objectContaining({ kind: "pending", credits: 10, label: "Weekly · 1st place" }));
    const bB = await t.as(USER_B, () => board(t, "week"));
    expect(bB.rewards).toContainEqual(expect.objectContaining({ kind: "pending", credits: 5, label: "Weekly · 2nd place" }));
  });

  it("rejects an unknown period", async () => {
    await expect(t.as(null, () => board(t, "decade"))).rejects.toThrow(/invalid_period/);
  });
});
