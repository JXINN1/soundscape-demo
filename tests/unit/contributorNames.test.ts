/**
 * Migration 0010 — board names chosen by the listener (unique, 1–24 chars, guests can't), the points breakdown on
 * each line (drops ×2 + picked ×1 + received ×3 = points), and one new action raising week, month and year alike.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { KAIST_SEED_DROPS } from "@/lib/fields/kaistSeed.generated";
import { createDb, USER_A, USER_B, USER_C, type TestDb } from "./helpers/pg";

const root = path.resolve(import.meta.dirname, "../..");
const strip = (s: string) => s.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
const seedSql = strip(readFileSync(path.join(root, "supabase/seed/kaist_beta_v1.sql"), "utf8"));
const GUEST = "44444444-4444-4444-8444-444444444444";

type Line = { rank: number | null; displayName: string | null; points: number; drops: number; picked: number; pickupsReceived: number };
type Board = { rows: Line[]; me: Line | null };
const rid = (tag: string) => `00000000-0000-4000-8000-${Buffer.from(tag).toString("hex").padStart(12, "0").slice(-12)}`;
const publish = (t: TestDb, req: string, alias: string, songs: number) =>
  t.rpc<{ drop: { id: string } }>(
    `select public.publish_drop($1, $2, 'A walk', 'heard_here', 'public words', 'calm', $3, null, 'Bench', 36.37112, 127.36488, $4::jsonb, null, null) as r`,
    [rid(req), songs > 1 ? "playlist" : "moment", alias, JSON.stringify(Array.from({ length: songs }, (_, i) => ({ title: `Song ${req} ${i}`, artist: "Artist" })))],
  );
const pick = (t: TestDb, req: string, drop: string, positions: number[]) =>
  t.rpc(`select public.pick_up_drop($1, $2, $3::int[], null, null) as r`, [rid(req), drop, positions]);
const board = (t: TestDb, period: string) => t.rpc<Board>(`select public.field_contributor_board('kaist', $1, null) as r`, [period]);
const setName = (t: TestDb, name: string | null) => t.rpc<string | null>(`select public.set_contributor_name($1) as r`, [name]);

describe("contributor names and points breakdown (0010)", () => {
  let t: TestDb;
  let dropB = "";
  beforeAll(async () => {
    t = await createDb();
    await t.db.exec(`alter table auth.users add column is_anonymous boolean not null default false;
      insert into auth.users (id, is_anonymous) values ('${GUEST}', true);`);
    await t.rows(seedSql);
    // A: 2 Drops (one typed with an old alias), picks up 3 songs; B: 1 Drop, picks up one of A's
    const a1 = (await t.as(USER_A, () => publish(t, "nm-a1", "maxx11", 1))).drop.id;
    await t.as(USER_A, () => publish(t, "nm-a2", "maxx11", 1));
    dropB = (await t.as(USER_B, () => publish(t, "nm-b1", "joon", 3))).drop.id;
    await t.as(USER_A, () => pick(t, "nm-p1", dropB, [0, 1])); // +2 for A, +3 for B
    await t.as(USER_A, () => pick(t, "nm-p2", KAIST_SEED_DROPS[0].id, [0])); // map song: +1 for A
    await t.as(USER_B, () => pick(t, "nm-p3", a1, [0])); // +1 for B, +3 for A
  }, 120_000);
  afterAll(async () => {
    await t?.db.close();
  });

  it("each line carries the parts of its points", async () => {
    for (const period of ["week", "month", "year"]) {
      const me = (await t.as(USER_A, () => board(t, period))).me!;
      expect([me.drops, me.picked, me.pickupsReceived, me.points]).toEqual([2, 3, 1, 2 * 2 + 3 + 3]);
      expect(me.drops * 2 + me.picked + me.pickupsReceived * 3).toBe(me.points);
    }
  });

  it("shows the chosen name instead of the Drop alias, for everyone", async () => {
    expect((await t.as(USER_A, () => board(t, "week"))).me!.displayName).toBe("maxx11");
    expect(await t.as(USER_A, () => setName(t, "  jxin  "))).toBe("jxin");
    expect((await t.as(USER_A, () => board(t, "month"))).me!.displayName).toBe("jxin");
    const seenByC = await t.as(USER_C, () => board(t, "year"));
    expect(seenByC.rows.map((r) => r.displayName)).toContain("jxin");
    expect(seenByC.rows.map((r) => r.displayName)).not.toContain("maxx11");
  });

  it("names are unique ignoring case, limited, and need an account", async () => {
    await expect(t.as(USER_B, () => setName(t, "JXIN"))).rejects.toThrow(/name_taken/);
    await expect(t.as(USER_B, () => setName(t, "x".repeat(25)))).rejects.toThrow(/name_too_long/);
    await expect(t.as(GUEST, () => setName(t, "guest"))).rejects.toThrow(/account_required/);
    expect(await t.as(USER_B, () => setName(t, null))).toBeNull();
    expect((await t.as(USER_B, () => board(t, "week"))).me!.displayName).toBe("joon"); // falls back to the alias
  });

  it("a new Drop and a new pickup raise week, month and year by the same points", async () => {
    const before = await Promise.all(["week", "month", "year"].map((p) => t.as(USER_A, () => board(t, p))));
    await t.as(USER_A, () => publish(t, "nm-a3", "maxx11", 1)); // +2
    await t.as(USER_A, () => pick(t, "nm-p4", KAIST_SEED_DROPS[1].id, [0])); // +1
    const after = await Promise.all(["week", "month", "year"].map((p) => t.as(USER_A, () => board(t, p))));
    after.forEach((b, i) => expect(b.me!.points - before[i].me!.points).toBe(3));
  });
});
