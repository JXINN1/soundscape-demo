/**
 * Runs the real migrations (0001 → 0002 → 0003) in an in-process Postgres with PostGIS and a minimal
 * stand-in for Supabase's auth schema, then exercises RLS and the RPCs as different anonymous users.
 * This verifies the SQL itself; it does not replace testing against a hosted Supabase project.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildSampleInputs } from "@/fixtures/sampleSoundmarks";
import { createDb, USER_A, USER_B, type TestDb } from "./helpers/pg";

let t: TestDb;

async function insertSoundmark(title: string | null, collection = "personal", source = "manual") {
  const r = await t.rows<{ id: string }>(
    `insert into public.soundmarks (client_request_id, collection, capture_source, title, artist, identification_status, captured_at, emotion)
     values ($1, $2, $3, $4, $5, $6, now(), 'calm') returning id`,
    [`req-${Math.random().toString(36).slice(2)}`, collection, source, title, title ? "Artist" : null, title ? "identified" : "unidentified"],
  );
  return r[0].id;
}

beforeAll(async () => {
  t = await createDb({ postgis: true });
}, 120_000);

afterAll(async () => {
  await t?.db.close();
});

describe("Supabase schema, RLS and RPCs", () => {
  it("lets a user insert and read only their own soundmarks", async () => {
    const idA = await t.as(USER_A, () => insertSoundmark("A's song"));
    await t.as(USER_B, () => insertSoundmark("B's song"));
    const seenByB = await t.as(USER_B, () => t.rows<{ title: string }>("select title from public.soundmarks"));
    expect(seenByB.map((r) => r.title)).toEqual(["B's song"]);
    await t.as(USER_B, () => t.db.query("update public.soundmarks set note = 'hacked' where id = $1", [idA]));
    await t.as(USER_B, () => t.db.query("delete from public.soundmarks where id = $1", [idA]));
    const aRow = await t.as(USER_A, () => t.rows<{ note: string | null }>("select note from public.soundmarks where id = $1", [idA]));
    expect(aRow).toHaveLength(1);
    expect(aRow[0].note).toBeNull();
  });

  it("rejects inserts that claim another user's id", async () => {
    await expect(
      t.as(USER_B, () =>
        t.db.query(
          `insert into public.soundmarks (user_id, client_request_id, collection, capture_source, title, artist, captured_at)
           values ($1, 'forged-req-1', 'personal', 'manual', 'x', 'y', now())`,
          [USER_A],
        ),
      ),
    ).rejects.toThrow(/row-level security/i);
  });

  it("anon role (no session) cannot read private tables", async () => {
    await expect(t.as(null, () => t.rows("select * from public.soundmarks"))).rejects.toThrow(/permission denied/i);
    await expect(t.as(null, () => t.rows("select * from public.pickups"))).rejects.toThrow(/permission denied/i);
    await expect(t.as(null, () => t.rows("select * from public.drops"))).rejects.toThrow(/permission denied/i);
  });

  it("song identity and provenance cannot be edited directly; only via the narrow RPC", async () => {
    const id = await t.as(USER_A, () => insertSoundmark("Fixed title"));
    await expect(t.as(USER_A, () => t.db.query("update public.soundmarks set title = 'changed' where id = $1", [id]))).rejects.toThrow(
      /permission denied/i,
    );
    await t.as(USER_A, () => t.db.query("update public.soundmarks set note = 'ok', emotion = 'sad', memory_title = 'Title' where id = $1", [id]));
  });

  it("saves an unidentified moment and identifies it later (owner only)", async () => {
    const id = await t.as(USER_A, () =>
      t.rows<{ id: string }>(
        `insert into public.soundmarks (client_request_id, collection, capture_source, title, artist, identification_status, captured_at, memory_title)
         values ('later-req-0001', 'personal', 'later', null, null, 'unidentified', now(), 'Rainy café') returning id`,
      ).then((r) => r[0].id),
    );
    // inconsistent status is rejected
    await expect(
      t.as(USER_A, () =>
        t.db.query(
          `insert into public.soundmarks (client_request_id, collection, capture_source, title, artist, identification_status, captured_at)
           values ('later-req-0002', 'personal', 'later', null, null, 'identified', now())`,
        ),
      ),
    ).rejects.toThrow(/identification/);
    await expect(t.as(USER_B, () => t.rpc(`select public.set_soundmark_track($1, 'X', 'Y') as r`, [id]))).rejects.toThrow(/not_found/);
    await t.as(USER_A, () => t.rpc(`select public.set_soundmark_track($1, 'Found It', 'Someone') as r`, [id]));
    const [row] = await t.as(USER_A, () =>
      t.rows<{ title: string; capture_source: string; identification_status: string }>(
        "select title, capture_source, identification_status from public.soundmarks where id = $1",
        [id],
      ),
    );
    expect(row).toEqual({ title: "Found It", capture_source: "manual", identification_status: "identified" });
  });

  it("clients cannot fabricate pickups or sample provenance", async () => {
    await expect(t.as(USER_A, () => insertSoundmark("bad", "personal", "pickup"))).rejects.toThrow(/row-level security|pickup_provenance/i);
    await expect(t.as(USER_A, () => insertSoundmark("bad", "personal", "sample"))).rejects.toThrow(/sample_provenance/);
    await expect(t.as(USER_A, () => insertSoundmark("bad", "sample", "recognized"))).rejects.toThrow(/sample_provenance/);
  });

  it("no monthly playlist limit any more; idempotent retries still create once", async () => {
    const id = await t.as(USER_B, () => insertSoundmark("Playlist source"));
    const create = (req: string) =>
      t.as(USER_B, () =>
        t.rpc<{ status: string; usage?: { count: number } }>(
          `select public.create_memory_playlist($1, 'personal', 'Calm Moments', 'feeling_place', '{}'::jsonb, $2::uuid[]) as r`,
          [req, [id]],
        ),
      );
    for (const k of ["request-0001", "request-0002", "request-0003", "request-0004", "request-0005"]) {
      expect((await create(k)).status).toBe("created");
    }
    const retry = await create("request-0001");
    expect(retry.status).toBe("existing");
    const pl = await t.as(USER_B, () => t.rows("select id from public.memory_playlists where collection = 'personal'"));
    expect(pl).toHaveLength(5);
  });

  it("playlists can be renamed and reordered by their owner only", async () => {
    const a = await t.as(USER_B, () => insertSoundmark("One"));
    const b = await t.as(USER_B, () => insertSoundmark("Two"));
    const created = await t.as(USER_B, () =>
      t.rpc<{ playlist: { id: string } }>(
        `select public.create_memory_playlist('request-order', 'personal', 'T', 'custom', '{}'::jsonb, $1::uuid[]) as r`,
        [[a, b]],
      ),
    );
    const pid = created.playlist.id;
    const updated = await t.as(USER_B, () =>
      t.rpc<{ title: string; soundmark_ids: string[] }>(`select public.update_memory_playlist($1, 'Renamed', $2::uuid[]) as r`, [pid, [b, a]]),
    );
    expect(updated.title).toBe("Renamed");
    expect(updated.soundmark_ids).toEqual([b, a]);
    await expect(t.as(USER_A, () => t.rpc(`select public.update_memory_playlist($1, 'X', $2::uuid[]) as r`, [pid, [a]]))).rejects.toThrow(
      /not_found/,
    );
  });

  it("empty results and foreign soundmarks are rejected", async () => {
    const foreign = await t.as(USER_A, () => insertSoundmark("A only"));
    const empty = await t.as(USER_A, () =>
      t.rpc<{ status: string }>(`select public.create_memory_playlist('request-empty', 'personal', 't', 'custom', '{}'::jsonb, '{}'::uuid[]) as r`),
    );
    expect(empty.status).toBe("empty");
    await expect(
      t.as(USER_B, () =>
        t.rpc(`select public.create_memory_playlist('request-steal', 'personal', 't', 'custom', '{}'::jsonb, $1::uuid[]) as r`, [[foreign]]),
      ),
    ).rejects.toThrow(/invalid_soundmarks/);
  });

  it("clients cannot insert playlists or usage directly", async () => {
    await expect(
      t.as(USER_A, () =>
        t.db.query(
          `insert into public.memory_playlists (user_id, collection, title, preset, criteria, soundmark_ids, request_id, tier)
           values ($1, 'personal', 't', 'custom', '{}', '{}'::uuid[], 'direct-insert', 'free')`,
          [USER_A],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
    await expect(t.as(USER_A, () => t.db.query(`update public.monthly_usage set generation_count = 0`))).rejects.toThrow(/permission denied/i);
    await expect(t.as(USER_A, () => t.rpc(`select public._usage_json('${USER_A}', 'personal') as r`))).rejects.toThrow(/permission denied/i);
  });

  it("seeds and resets only the caller's sample collection", async () => {
    const fixtures = buildSampleInputs(new Date()).map((f) => ({
      client_request_id: f.clientRequestId, title: f.track?.title, artist: f.track?.artist, album: f.track?.album,
      captured_at: f.capturedAt, timezone: f.timezone, lat: f.location?.lat ?? null, lng: f.location?.lng ?? null,
      accuracy_m: f.location?.accuracy ?? null, location_source: f.location?.source ?? null,
      place_label: f.placeLabel, emotion: f.emotion, note: f.note,
    }));
    expect(await t.as(USER_A, () => t.rpc<boolean>(`select public.seed_sample_collection($1::jsonb) as r`, [JSON.stringify(fixtures)]))).toBe(true);
    expect(await t.as(USER_A, () => t.rpc<boolean>(`select public.seed_sample_collection($1::jsonb) as r`, [JSON.stringify(fixtures)]))).toBe(false);
    const counts = await t.as(USER_A, () =>
      t.rows<{ collection: string; n: number }>("select collection, count(*)::int as n from public.soundmarks group by collection order by 1"),
    );
    expect(counts.find((c) => c.collection === "sample")?.n).toBe(fixtures.length);
    const personalBefore = counts.find((c) => c.collection === "personal")?.n;
    await t.as(USER_A, () => t.db.query(`select public.reset_sample_collection($1::jsonb)`, [JSON.stringify(fixtures)]));
    const after = await t.as(USER_A, () =>
      t.rows<{ collection: string; n: number }>("select collection, count(*)::int as n from public.soundmarks group by collection order by 1"),
    );
    expect(after.find((c) => c.collection === "personal")?.n).toBe(personalBefore);
    expect(await t.as(USER_B, () => t.rows("select id from public.soundmarks where collection = 'sample'"))).toHaveLength(0);
  });

  it("recognition budget comes from trusted config; a client-supplied cap is ignored", async () => {
    await t.db.exec(
      `update public.prototype_config set recognition_user_daily_cap = 2, recognition_user_monthly_cap = 3,
         recognition_global_monthly_budget = 4, recognition_min_interval_seconds = 0`,
    );
    const call = (uid: string) => t.as(uid, () => t.rpc<{ allowed: boolean; reason: string | null }>(`select public.consume_recognition_quota_v2() as r`));
    const legacy = (uid: string) => t.as(uid, () => t.rpc<{ allowed: boolean; reason: string | null }>(`select public.consume_recognition_quota(100000) as r`));
    expect((await call(USER_A)).allowed).toBe(true);
    expect((await legacy(USER_A)).allowed).toBe(true); // legacy signature still counts against the same trusted limits
    const third = await legacy(USER_A);
    expect(third).toMatchObject({ allowed: false, reason: "user_daily" });
    expect((await call(USER_B)).allowed).toBe(true);
    expect((await call(USER_B)).allowed).toBe(true);
    expect(await call(USER_B)).toMatchObject({ allowed: false, reason: "global_budget" }); // 4 used across users
    const status = await t.as(USER_A, () => t.rpc<{ dailyUsed: number; dailyCap: number; globalAvailable: boolean }>(`select public.recognition_status() as r`));
    expect(status).toMatchObject({ dailyUsed: 2, dailyCap: 2, globalAvailable: false });
    await t.db.exec(
      `update public.prototype_config set recognition_user_daily_cap = 10, recognition_user_monthly_cap = 15,
         recognition_global_monthly_budget = 1000, recognition_min_interval_seconds = 6`,
    );
  });

  it("rapid repeat recognition requests are refused (minimum interval)", async () => {
    await t.db.exec(`delete from public.recognition_usage; delete from public.recognition_monthly; delete from public.recognition_global;`);
    const first = await t.as(USER_B, () => t.rpc<{ allowed: boolean }>(`select public.consume_recognition_quota_v2() as r`));
    const second = await t.as(USER_B, () => t.rpc<{ allowed: boolean; reason: string }>(`select public.consume_recognition_quota_v2() as r`));
    expect(first.allowed).toBe(true);
    expect(second).toMatchObject({ allowed: false, reason: "too_soon" });
  });

  it("events are private per user; anonymous public events are restricted", async () => {
    await t.as(USER_A, () =>
      t.db.query(
        `insert into public.research_events (session_id, collection, app_mode, event_name, props)
         values ('session-aaaa', 'personal', 'live', 'memory_opened', '{}')`,
      ),
    );
    expect(await t.as(USER_B, () => t.rows("select id from public.research_events"))).toHaveLength(0);
    await expect(
      t.as(USER_A, () =>
        t.db.query(
          `insert into public.research_events (session_id, collection, app_mode, event_name) values ('session-aaaa', 'personal', 'live', 'purchase_completed')`,
        ),
      ),
    ).rejects.toThrow(/check constraint/);
    await t.as(null, () => t.db.query(`select public.log_public_event('session-anon1', 'explore_opened', '{}'::jsonb)`));
    await expect(t.as(null, () => t.db.query(`select public.log_public_event('session-anon1', 'soundmark_saved', '{}'::jsonb)`))).rejects.toThrow(
      /event_not_allowed/,
    );
  });

  it("uses the PostGIS spatial backend when the extension is available", async () => {
    expect(await t.rpc<string>(`select public.spatial_backend() as r`)).toBe("postgis");
  });
});
