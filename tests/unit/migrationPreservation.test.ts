/**
 * Test J — data migration. Builds a database with ONLY 0001 (the currently deployed schema), writes data the
 * way the previous app did, then applies 0002 + 0003 and checks that users, Soundmarks, playlists, research
 * records and the old RPC entry points survive.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, USER_A, USER_B, type TestDb } from "./helpers/pg";

let t: TestDb;
let smId: string;
let playlistId: string;

beforeAll(async () => {
  t = await createDb({ postgis: true, migrations: ["0001_init.sql"] });
  smId = await t.as(USER_A, async () => {
    const r = await t.rows<{ id: string }>(
      `insert into public.soundmarks (client_request_id, collection, capture_source, title, artist, captured_at, lat, lng, location_source, emotion, note)
       values ('legacy-req-0001', 'personal', 'recognized', 'Old Song', 'Old Artist', now() - interval '20 days', 37.5, 127.0, 'device', 'calm', 'old note')
       returning id`,
    );
    return r[0].id;
  });
  playlistId = await t.as(USER_A, async () => {
    const r = await t.rpc<{ playlist: { id: string } }>(
      `select public.create_memory_playlist('legacy-pl-0001', 'personal', 'Old list', 'custom', '{}'::jsonb, $1::uuid[]) as r`,
      [[smId]],
    );
    return r.playlist.id;
  });
  await t.as(USER_A, () => t.db.query(`select public.set_premium_demo(true)`));
  await t.as(USER_A, () =>
    t.db.query(`insert into public.research_events (session_id, collection, app_mode, event_name) values ('legacy-sess1', 'personal', 'live', 'premium_demo_enabled')`),
  );
  await t.apply(["0002_field04_shared_world.sql", "0003_storage_photos.sql"]);
}, 120_000);

afterAll(async () => {
  await t?.db.close();
});

describe("0001 → 0002 migration preserves existing data", () => {
  it("keeps soundmark ids, owners, tracks and interprets them as identified", async () => {
    const rows = await t.as(USER_A, () =>
      t.rows<{ id: string; title: string; capture_source: string; identification_status: string; note: string }>(
        "select id, title, capture_source, identification_status, note from public.soundmarks",
      ),
    );
    expect(rows).toEqual([{ id: smId, title: "Old Song", capture_source: "recognized", identification_status: "identified", note: "old note" }]);
    expect(await t.as(USER_B, () => t.rows("select id from public.soundmarks"))).toHaveLength(0);
  });

  it("keeps playlists, their references and the retired premium_demo tier", async () => {
    const pls = await t.as(USER_A, () => t.rows<{ id: string; soundmark_ids: string[]; tier: string }>("select id, soundmark_ids, tier from public.memory_playlists"));
    expect(pls).toEqual([{ id: playlistId, soundmark_ids: [smId], tier: "free" }]);
  });

  it("keeps research events and accepts new event names", async () => {
    const ev = await t.as(USER_A, () => t.rows<{ event_name: string }>("select event_name from public.research_events"));
    expect(ev.map((e) => e.event_name)).toContain("premium_demo_enabled");
    await t.as(USER_A, () =>
      t.db.query(`insert into public.research_events (session_id, collection, app_mode, event_name) values ('new-session1', 'personal', 'live', 'pickup_completed')`),
    );
  });

  it("the existing user can keep working: edit, new playlists beyond 3, recognition quota", async () => {
    await t.as(USER_A, () => t.db.query("update public.soundmarks set memory_title = 'Then' where id = $1", [smId]));
    for (const k of ["after-pl-0001", "after-pl-0002", "after-pl-0003", "after-pl-0004"]) {
      const r = await t.as(USER_A, () =>
        t.rpc<{ status: string }>(`select public.create_memory_playlist($1, 'personal', 'New', 'custom', '{}'::jsonb, $2::uuid[]) as r`, [k, [smId]]),
      );
      expect(r.status).toBe("created");
    }
    const q = await t.as(USER_A, () => t.rpc<{ allowed: boolean }>(`select public.consume_recognition_quota(40) as r`));
    expect(q.allowed).toBe(true);
  });

  it("0002 can be re-applied without errors or data loss", async () => {
    await t.apply(["0002_field04_shared_world.sql"]);
    expect(await t.as(USER_A, () => t.rows("select id from public.soundmarks"))).toHaveLength(1);
  });
});
