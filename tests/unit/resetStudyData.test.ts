/**
 * supabase/maintenance/reset_study_data.sql — clears test activity before the study, keeps the 55 Picks and the
 * field, keeps non-guest accounts, and leaves the app working (browse, publish, pick up) afterwards.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { KAIST_SEED_DROPS } from "@/lib/fields/kaistSeed.generated";
import { createDb, USER_A, USER_B, type TestDb } from "./helpers/pg";

const root = path.resolve(import.meta.dirname, "../..");
const strip = (s: string) => s.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
const seedSql = strip(readFileSync(path.join(root, "supabase/seed/kaist_beta_v1.sql"), "utf8"));
const resetSql = strip(readFileSync(path.join(root, "supabase/maintenance/reset_study_data.sql"), "utf8"));
const SECRET = "s".repeat(40);
const CURATED = KAIST_SEED_DROPS[0].id;

const publish = (t: TestDb, req: string, name: string) =>
  t.rpc<{ drop: { id: string } }>(
    `select public.publish_drop($1, 'moment', 'A walk', 'heard_here', 'public words', null, 'Mina', null, $2, 36.37112, 127.36488, '[{"title":"Song","artist":"Artist"}]'::jsonb, null, null) as r`,
    [req, name],
  );
const pick = (t: TestDb, req: string, drop: string) =>
  t.rpc<{ status: string }>(`select public.pick_up_drop($1, $2, $3::int[], null, null) as r`, [req, drop, [0]]);
const runReset = async (t: TestDb) => (await t.db.exec(resetSql)).at(-1)!.rows[0] as Record<string, string | number>;
const count = async (t: TestDb, sql: string) => (await t.rows<{ n: number }>(`select (${sql})::int n`))[0].n;

describe("reset_study_data.sql", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createDb();
    // Supabase's auth.users has is_anonymous; USER_A plays a guest, USER_B the owner's email account
    await t.db.exec(`alter table auth.users add column is_anonymous boolean not null default false;
      update auth.users set is_anonymous = true where id = '${USER_A}';`);
    await t.rows(seedSql);
    await t.rows(`select public.set_activity_ingest_secret($1)`, [SECRET]);
  }, 120_000);
  afterAll(async () => {
    await t?.db.close();
  });

  it("removes test activity, keeps the Picks, hubs, settings and non-guest accounts; re-runnable", async () => {
    // test activity from a guest (A) and the owner (B)
    const a = await t.as(USER_A, () => publish(t, "reset-a-1", "Bench A"));
    await t.as(USER_B, () => publish(t, "reset-b-1", "Bench B"));
    await t.as(USER_B, () => pick(t, "reset-pick-1", a.drop.id));
    await t.as(USER_A, () => pick(t, "reset-pick-2", CURATED));
    await t.as(null, () => t.rows(`select public.record_listen_event($1, $2, 'play_start', $3, 0)`, [SECRET, `v1:${"c".repeat(32)}`, CURATED]));
    await t.as(USER_B, () => t.rows(`insert into public.soundmarks (client_request_id, collection, capture_source, title, artist, identification_status, captured_at, note)
      values ('reset-sm-1', 'personal', 'manual', 'Song', 'Artist', 'identified', now(), 'private')`));
    expect(await count(t, "select count(*) from public.drops where content_source <> 'curated'")).toBe(2);
    expect(await count(t, "select count(*) from public.pickups")).toBe(2);
    expect(await count(t, "select count(*) from public.listen_events")).toBe(1);
    const userPlaces = await count(t, "select count(*) from public.places where kind = 'user'");
    expect(userPlaces).toBeGreaterThan(0);
    const settingsBefore = await t.rows(`select * from public.prototype_config`);
    const catalogBefore = await count(t, "select count(*) from public.places where kind = 'catalog'");

    const left = (await runReset(t));
    expect(Object.fromEntries(Object.entries(left).map(([k, v]) => [k, Number(v)]))).toEqual({
      curated_drops: 55, listener_drops: 0, pickups: 0, pickup_facts: 0, listen_events: 0, memories: 0, guest_accounts: 0,
    });
    expect(await count(t, "select count(*) from public.drop_items di join public.drops d on d.id = di.drop_id where d.content_source = 'curated'")).toBe(55);
    expect(await count(t, "select count(*) from public.places where kind = 'catalog'")).toBe(catalogBefore); // hubs + venues kept
    expect(await count(t, "select count(*) from public.places where kind = 'user'")).toBe(0);
    expect(await count(t, `select count(*) from auth.users where id = '${USER_B}'`)).toBe(1); // owner account kept
    expect(await count(t, `select count(*) from auth.users where id = '${USER_A}'`)).toBe(0); // guest removed
    expect(await count(t, "select count(*) from public.activity_ingest where secret_sha256 is not null")).toBe(1);
    expect(await t.rows(`select * from public.prototype_config`)).toEqual(settingsBefore);

    // run again: nothing to do, same result
    const again = (await runReset(t));
    expect(Number(again.curated_drops)).toBe(55);
    expect(Number(again.listener_drops)).toBe(0);
  });

  it("the app still works after the reset: browse 55, publish, pick up, charts at zero", async () => {
    const field = await t.as(null, () => t.rpc<unknown[]>(`select public.field_drops('kaist') as r`));
    expect(field).toHaveLength(55);
    const d = await t.as(USER_B, () => publish(t, "reset-b-2", "Bench after"));
    expect((await t.as(USER_B, () => pick(t, "reset-pick-3", CURATED))).status).toBe("created");
    expect(d.drop.id).toBeTruthy();
    const c = await t.as(null, () => t.rpc<{ mostPlayed: unknown[] }>(`select public.field_charts('kaist', null, '7d') as r`));
    expect(c.mostPlayed).toEqual([]);
  });
});
