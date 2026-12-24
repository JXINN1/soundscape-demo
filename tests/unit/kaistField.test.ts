/**
 * KAIST Shared Field at the database level (migration 0005 + seed): seed import & idempotency, curated ownership,
 * field authorization (publish / detail / pickup / activity), per-item pickup identity, privacy, and the chart
 * definitions — checked against the TypeScript mirror (computeCharts) on the SAME database state.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { computeCharts, type RankInput } from "@/lib/discovery/rankings";
import { KAIST_SEED_DROPS } from "@/lib/fields/kaistSeed.generated";
import type { Emotion } from "@/lib/domain/types";
import { createDb, USER_A, USER_B, USER_C, type TestDb } from "./helpers/pg";

const USER_D = "44444444-4444-4444-8444-444444444444";
const USER_E = "55555555-5555-4555-8555-555555555555";
const SECRET = "s".repeat(40);
const seedSql = readFileSync(path.resolve(import.meta.dirname, "../../supabase/seed/kaist_beta_v1.sql"), "utf8")
  .split("\n").filter((l) => !l.startsWith("--")).join("\n");
const dry = seedSql.replace("::jsonb, false)", "::jsonb, true)");

interface DropJson {
  id: string; kind: string; title: string; isOwn: boolean; contentSource: string; inField: boolean; fieldKey: string | null;
  place: { id: string; catalogKey: string | null; lat: number; lng: number; name: string }; items: { position: number; trackKey: string | null }[];
  [k: string]: unknown;
}
interface PickJson { status: string; soundmarkIds: string[]; created: number[]; existing: number[]; restored: number[] }

const SEED_POND_1 = KAIST_SEED_DROPS[0].id; // Through the Night — IU (Duck Pond)
const SEED_POND_2 = KAIST_SEED_DROPS[1].id; // Spring Day — BTS (Duck Pond)

function publish(t: TestDb, req: string, o: { kind?: string; items: unknown[]; catalog?: string | null; name?: string | null; lat?: number | null; lng?: number | null; emotion?: string | null; alias?: string }) {
  return t.rpc<{ status: string; drop: DropJson }>(
    `select public.publish_drop($1, $2, 'A walk', 'heard_here', 'public words', $3, $4, $5, $6, $7, $8, $9::jsonb, null, null) as r`,
    [req, o.kind ?? "moment", o.emotion ?? null, o.alias ?? "Mina", o.catalog ?? null, o.name ?? null, o.lat ?? null, o.lng ?? null, JSON.stringify(o.items)],
  );
}
const pick = (t: TestDb, req: string, drop: string, positions: number[]) =>
  t.rpc<PickJson>(`select public.pick_up_drop($1, $2, $3::int[], null, 'MY PRIVATE REFLECTION') as r`, [req, drop, positions]);

describe("KAIST Shared Field (database)", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createDb();
    await t.db.exec(`insert into auth.users (id) values ('${USER_D}'), ('${USER_E}')`);
  }, 120_000);
  afterAll(async () => {
    await t?.db.close();
  });

  it("seed: clients can't run the importer; dry-run writes nothing; apply creates 10 hubs / 55 Drops; re-run changes nothing", async () => {
    await expect(t.as(USER_A, () => t.rows(seedSql))).rejects.toThrow(/permission denied/);
    await expect(t.as(null, () => t.rows(seedSql))).rejects.toThrow(/permission denied/);
    const before = await t.rows<{ n: number }>(`select count(*)::int n from public.drops`);
    const d = (await t.rows<{ result: Record<string, Record<string, number>> }>(dry))[0].result;
    expect(d.drops).toEqual({ inserted: 55, updated: 0, unchanged: 0 });
    expect((await t.rows<{ n: number }>(`select count(*)::int n from public.drops`))[0].n).toBe(before[0].n);
    const a = (await t.rows<{ result: Record<string, Record<string, number> | number> }>(seedSql))[0].result;
    expect(a.drops).toEqual({ inserted: 55, updated: 0, unchanged: 0 });
    expect(a.hubs).toEqual({ inserted: 6, updated: 4, unchanged: 0 }); // 4 pre-existing catalog places keep their UUIDs
    const first = await t.rows<{ id: string; created_at: string }>(`select id, created_at::text from public.drops where content_source = 'curated' order by seed_key`);
    const again = (await t.rows<{ result: Record<string, Record<string, number>> }>(seedSql))[0].result;
    expect(again.drops).toEqual({ inserted: 0, updated: 0, unchanged: 55 });
    expect(again.hubs).toEqual({ inserted: 0, updated: 0, unchanged: 10 });
    expect(await t.rows(`select id, created_at::text from public.drops where content_source = 'curated' order by seed_key`)).toEqual(first);
    const per = await t.rows<{ n: number }>(`select count(*)::int n from public.drops d join public.places p on p.id = d.place_id where d.content_source = 'curated' group by p.id`);
    expect(per.map((x) => x.n).sort()).toEqual([5, 5, 5, 5, 5, 6, 6, 6, 6, 6]); // 5 per hub + one Calm pick at five hubs
    expect((await t.rows<{ n: number }>(`select count(distinct i.track_key)::int n from public.drop_items i join public.drops d on d.id = i.drop_id where d.content_source = 'curated'`))[0].n).toBe(55);
    // deterministic ids shared with demo mode
    expect(first.map((r) => r.id).sort()).toEqual(KAIST_SEED_DROPS.map((s) => s.id).sort());
  });

  it("seed re-run restores seed-owned text only and never resets real engagement", async () => {
    await t.db.exec(`update public.drops set title = 'tampered' where id = '${SEED_POND_2}'`);
    await t.as(USER_C, () => pick(t, "pick-seed-eng-1", SEED_POND_2, [0]));
    const facts = await t.rows(`select * from public.pickup_facts order by user_id, drop_id, position`);
    const r = (await t.rows<{ result: Record<string, Record<string, number>> }>(seedSql))[0].result;
    expect(r.drops).toEqual({ inserted: 0, updated: 1, unchanged: 54 });
    expect((await t.rows<{ title: string }>(`select title from public.drops where id = '${SEED_POND_2}'`))[0].title).toBe("Spring Day");
    expect(await t.rows(`select * from public.pickup_facts order by user_id, drop_id, position`)).toEqual(facts);
  });

  it("curated provenance can't be forged and curated rows have no owner", async () => {
    await expect(t.as(USER_A, () => t.rows(`insert into public.drops (user_id, request_id, place_id, kind, title, context, content_source, seed_key)
      select '${USER_A}', 'forge-0001', id, 'moment', 'x', 'heard_here', 'curated', 'forged-key' from public.places limit 1`))).rejects.toThrow(/permission denied/);
    const pub = await t.as(USER_A, () => publish(t, "req-a-0001", { items: [{ title: "Anchor", artist: "Novo Amor" }], catalog: "kaist-duck-pond" }));
    expect(pub.drop.contentSource).toBe("community");
    expect(pub.drop.isOwn).toBe(true);
    const seed = await t.as(USER_A, () => t.rpc<DropJson>(`select public.get_drop($1) as r`, [SEED_POND_1]));
    expect(seed.isOwn).toBe(false); // NULL editorial owner → false (COALESCE), never null/true
    expect(seed.contentSource).toBe("curated");
    // curated and community Drops at a hub share ONE place identity
    expect(pub.drop.place.id).toBe(seed.place.id);
    await expect(t.as(USER_A, () => t.rpc(`select public.withdraw_drop($1) as r`, [SEED_POND_1]))).rejects.toThrow(/not_found/);
  });

  it("publishing: any in-field pin (not snapped to a hub); outside the field refused; spoofed catalog keys refused", async () => {
    const free = await t.as(USER_B, () => publish(t, "req-b-pin1", { items: [], name: "Bench behind E3", lat: 36.37112, lng: 127.36488 }));
    expect([free.drop.place.lat, free.drop.place.lng]).toEqual([36.371, 127.365]);
    expect(free.drop.place.catalogKey).toBeNull();
    expect(free.drop.fieldKey).toBe("kaist");
    const edge = await t.as(USER_B, () => publish(t, "req-b-edge", { items: [], name: "East fence", lat: 36.3702, lng: 127.36966 }));
    expect([edge.drop.place.lat, edge.drop.place.lng]).toEqual([36.37, 127.369]); // rounded INTO the field, never out
    await expect(t.as(USER_B, () => publish(t, "req-b-out1", { items: [], name: "Seongsu", lat: 37.5446, lng: 127.0557 }))).rejects.toThrow(/outside_shared_field/);
    await expect(t.as(USER_B, () => publish(t, "req-b-out2", { items: [], name: "Just outside", lat: 36.37, lng: 127.36975 }))).rejects.toThrow(/outside_shared_field/);
    await expect(t.as(USER_B, () => publish(t, "req-b-fake", { items: [], catalog: "kaist-made-up" }))).rejects.toThrow(/unknown_catalog_place/);
    // a catalog venue outside every active field cannot be used for public sharing
    await t.db.exec(`insert into public.places (catalog_key, name, lat, lng, kind, approximate) values ('seoul-far', 'Far venue', 37.5, 127.0, 'catalog', true)`);
    await expect(t.as(USER_B, () => publish(t, "req-b-far1", { items: [], catalog: "seoul-far" }))).rejects.toThrow(/outside_shared_field/);
  });

  it("legacy outside-field Drops: hidden from public list/detail/pickup/activity, still visible to their owner", async () => {
    await t.db.exec(`insert into public.places (id, name, lat, lng, kind, approximate) values ('99999999-9999-4999-8999-999999999999', 'Seongsu cafe', 37.545, 127.056, 'user', true);
      insert into public.drops (id, user_id, request_id, place_id, kind, title, context) values
        ('88888888-8888-4888-8888-888888888888', '${USER_A}', 'legacy-0001', '99999999-9999-4999-8999-999999999999', 'moment', 'Old Seoul Drop', 'heard_here');
      insert into public.drop_items (drop_id, position, title, artist, track_key) values ('88888888-8888-4888-8888-888888888888', 0, 'Old', 'Song', 'meta:old|song');`);
    const LEG = "88888888-8888-4888-8888-888888888888";
    const field = await t.as(null, () => t.rpc<DropJson[]>(`select public.field_drops('kaist') as r`));
    expect(field.map((d) => d.id)).not.toContain(LEG);
    expect(await t.as(null, () => t.rpc(`select public.get_drop($1) as r`, [LEG]))).toBeNull();
    expect(await t.as(USER_B, () => t.rpc(`select public.get_drop($1) as r`, [LEG]))).toBeNull();
    const own = await t.as(USER_A, () => t.rpc<DropJson>(`select public.get_drop($1) as r`, [LEG]));
    expect(own.inField).toBe(false);
    expect((await t.as(USER_A, () => t.rpc<DropJson[]>(`select public.my_drops() as r`))).map((d) => d.id)).toContain(LEG);
    await expect(t.as(USER_B, () => pick(t, "pick-legacy-1", LEG, [0]))).rejects.toThrow(/drop_unavailable/);
    const nearby = await t.as(null, () => t.rpc<DropJson[]>(`select public.nearby_drops(37.545, 127.056, 3000) as r`));
    expect(nearby).toEqual([]);
  });

  it("pickup: per item, idempotent across request ids, partial playlists, concurrency, restore after removal", async () => {
    const pl = await t.as(USER_A, () => publish(t, "req-a-pl01", { kind: "playlist", catalog: "kaist-library",
      items: [{ title: "A", artist: "1" }, { title: "B", artist: "2" }, { title: "C", artist: "3" }] }));
    const P = pl.drop.id;
    const one = await t.as(USER_B, () => pick(t, "pick-b-0001", P, [1]));
    expect([one.status, one.created, one.existing]).toEqual(["created", [1], []]);
    const retry = await t.as(USER_B, () => pick(t, "pick-b-0001", P, [1]));
    expect(retry.status).toBe("existing");
    expect(retry.soundmarkIds).toEqual(one.soundmarkIds);
    const newId = await t.as(USER_B, () => pick(t, "pick-b-0002", P, [1]));
    expect([newId.status, newId.created, newId.existing]).toEqual(["existing", [], [1]]);
    const rest = await t.as(USER_B, () => pick(t, "pick-b-0003", P, [0, 1, 2]));
    expect([rest.created, rest.existing]).toEqual([[0, 2], [1]]);
    expect(rest.soundmarkIds).toHaveLength(3);
    const mine = await t.as(USER_B, () => t.rows<{ title: string; lat: number | null; source_position: number; source_place_name: string }>(
      `select title, lat, source_position, source_place_name from public.soundmarks where source_drop_id = $1 order by source_position`, [P]));
    expect(mine.map((m) => m.title)).toEqual(["A", "B", "C"]); // one saved item per position, no duplicates
    expect(mine.every((m) => m.lat === null)).toBe(true); // a pickup never claims a visit
    // two "concurrent" requests with different ids for the same item → one item, one fact
    const [c1, c2] = await t.as(USER_C, () => Promise.all([pick(t, "pick-c-con1", SEED_POND_1, [0]), pick(t, "pick-c-con2", SEED_POND_1, [0])]));
    expect([c1.created.length + c2.created.length, c1.soundmarkIds[0] === c2.soundmarkIds[0]]).toEqual([1, true]);
    expect((await t.rows<{ n: number }>(`select count(*)::int n from public.pickup_facts where user_id = '${USER_C}' and drop_id = '${SEED_POND_1}'`))[0].n).toBe(1);
    // remove from Archive, save again → restored, no second popularity fact, first time kept
    const f0 = await t.rows<{ first_at: string }>(`select first_at::text from public.pickup_facts where user_id = '${USER_C}' and drop_id = '${SEED_POND_1}'`);
    await t.as(USER_C, () => t.rows(`delete from public.soundmarks where id = $1`, [c1.soundmarkIds[0]]));
    const again = await t.as(USER_C, () => pick(t, "pick-c-again", SEED_POND_1, [0]));
    expect([again.created, again.restored]).toEqual([[], [0]]);
    expect(await t.rows(`select first_at::text from public.pickup_facts where user_id = '${USER_C}' and drop_id = '${SEED_POND_1}'`)).toEqual(f0);
  });

  it("privacy: public payloads never contain private notes, reflections, auth ids or raw activity", async () => {
    await t.as(USER_A, () => t.rows(`insert into public.soundmarks (client_request_id, collection, capture_source, title, artist, identification_status, captured_at, note)
      values ('priv-0001', 'personal', 'manual', 'Zebra', 'Zed', 'identified', now(), 'UNIQUE-PRIVATE-PHRASE-42')`));
    const field = JSON.stringify(await t.as(null, () => t.rpc(`select public.field_drops('kaist') as r`)));
    const charts = JSON.stringify(await t.as(null, () => t.rpc(`select public.field_charts('kaist') as r`)));
    for (const s of [field, charts]) {
      for (const secret of ["UNIQUE-PRIVATE-PHRASE-42", "MY PRIVATE REFLECTION", USER_A, USER_B, USER_C]) expect(s).not.toContain(secret);
    }
    for (const tbl of ["pickup_facts", "listen_events", "track_aliases", "contributor_handles", "activity_ingest"]) {
      await expect(t.as(USER_B, () => t.rows(`select * from public.${tbl}`)), tbl).rejects.toThrow(/permission denied/);
    }
  });

  it("activity ingest: secret-gated, validated, one per visitor/track/place/day", async () => {
    const rec = (secret: string, actor: string, drop: string, kind = "play_start") =>
      t.as(null, () => t.rpc<{ recorded: boolean; reason: string | null }>(`select public.record_listen_event($1, $2, $3, $4, 0) as r`, [secret, actor, kind, drop]));
    const v1 = `v1:${"a".repeat(32)}`;
    await expect(rec(SECRET, v1, SEED_POND_1)).rejects.toThrow(/activity_not_configured/);
    await expect(t.as(USER_A, () => t.rows(`select public.set_activity_ingest_secret($1)`, [SECRET]))).rejects.toThrow(/permission denied/);
    await t.rows(`select public.set_activity_ingest_secret($1)`, [SECRET]);
    await expect(rec("wrong-secret-xxxxxxxxxxxxxxxxxxxxxxxxx", v1, SEED_POND_1)).rejects.toThrow(/not_authorized/);
    await expect(rec(SECRET, "not-an-actor", SEED_POND_1)).rejects.toThrow(/invalid_actor/);
    expect(await rec(SECRET, v1, SEED_POND_1)).toEqual({ recorded: true, reason: null });
    expect(await rec(SECRET, v1, SEED_POND_1)).toEqual({ recorded: false, reason: "duplicate" });
    expect((await rec(SECRET, v1, SEED_POND_1, "external_open")).recorded).toBe(true); // opens are separate from plays
    expect((await rec(SECRET, `v1:${"b".repeat(32)}`, SEED_POND_1)).recorded).toBe(true);
    const c = await t.as(null, () => t.rpc<{ mostPlayed: { trackKey: string; value: number }[]; mostOpened: { value: number }[] }>(`select public.field_charts('kaist', null, '7d') as r`));
    expect(c.mostPlayed[0].value).toBe(2);
    expect(c.mostOpened[0].value).toBe(1);
  });

  it("charts: zero-data state, then known fixtures — and the TypeScript mirror gives the same answer", async () => {
    // zero community activity in a fresh window → no ranks, curated mood mix (not 'campus feelings')
    const empty = await t.as(null, () => t.rpc<{ trending: unknown[]; mostDropped: unknown[]; contributors: { ranked: unknown[] }; topFeeling: { basis: string; drops: number } }>(
      `select public.field_charts('kaist', 'kaist-east-gate', '7d', '2027-06-01T00:00:00Z') as r`));
    expect([empty.trending, empty.mostDropped, empty.contributors.ranked]).toEqual([[], [], []]);
    expect(empty.topFeeling).toMatchObject({ basis: "curated", drops: 5 });
    // A fresh view at a fixed 'now' with a fixture: self-pickups, the same song from two Drops, reposts, a withdrawn Drop
    const now = new Date("2026-12-20T03:00:00Z");
    const ago = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
    // Drops published earlier in this file carry the real clock time; keep them inside the fixed window whatever today is
    await t.db.exec(`update public.drops set created_at = '${ago(10)}' where content_source = 'community' and created_at > '${now.toISOString()}'`);
    await t.db.exec(`update public.pickup_facts set first_at = '${ago(10)}' where first_at > '${now.toISOString()}'`);
    const drops: Record<string, string> = {};
    const mk = async (u: string, req: string, items: { title: string; artist: string; spotifyId?: string; isrc?: string }[], at: number, emotion: Emotion | null, catalog = "kaist-auditorium") => {
      const r = await t.as(u, () => publish(t, req, { kind: items.length > 1 ? "playlist" : "moment", items, catalog, emotion }));
      await t.db.exec(`update public.drops set created_at = '${ago(at)}' where id = '${r.drop.id}'`);
      drops[req] = r.drop.id;
      return r.drop;
    };
    // D: same AudD song (Spotify id + ISRC) twice at the auditorium (a repost) and once at the pond → merges with the IU seed
    const iu = { title: "밤편지", artist: "아이유", spotifyId: KAIST_SEED_DROPS[0].item.spotifyId, isrc: "KRA381700001" };
    await mk(USER_D, "req-d-0001", [iu], 2, "sad");
    await mk(USER_D, "req-d-0002", [iu], 1, "sad");
    await mk(USER_D, "req-d-0003", [iu], 3, "nostalgic", "kaist-duck-pond");
    await mk(USER_E, "req-e-0001", [{ title: "Only ISRC", artist: "X", isrc: "kra381700001" }], 4, null); // ISRC alias → same recording
    const e2 = await mk(USER_E, "req-e-0002", [{ title: "Solo", artist: "E" }], 5, "happy");
    await mk(USER_E, "req-e-0003", [{ title: "Solo 2", artist: "E" }], 6, "happy");
    await mk(USER_E, "req-e-0004", [{ title: "Solo 3", artist: "E" }], 40, "excited"); // outside 30 days
    const keys = await t.rows<{ track_key: string }>(`select distinct i.track_key from public.drop_items i where i.drop_id in ('${drops["req-d-0001"]}', '${drops["req-e-0001"]}', '${SEED_POND_1}')`);
    expect(keys).toHaveLength(1); // seed (Spotify only) + AudD (Spotify + ISRC) + ISRC-only = one canonical identity
    // pickups: A, B, C collect E's Drops (≥3 collectors), E collects its own (self, excluded), withdraw one of E's Drops
    for (const [u, req, d] of [[USER_A, "xpick-a-0001", "req-e-0002"], [USER_B, "xpick-b-0001", "req-e-0002"], [USER_C, "xpick-c-0001", "req-e-0003"], [USER_E, "xpick-e-0001", "req-e-0002"], [USER_A, "xpick-a-0002", "req-d-0001"], [USER_A, "xpick-a-0003", "req-d-0003"]] as const) {
      await t.as(u, () => pick(t, req, drops[d], [0]));
    }
    await t.db.exec(`update public.pickup_facts set first_at = '${ago(1)}' where drop_id in (select id from public.drops where request_id like 'req-%')`);
    await t.as(USER_E, () => t.rpc(`select public.withdraw_drop($1) as r`, [e2.id]));

    const sqlCharts = await t.as(null, () => t.rpc<ReturnType<typeof computeCharts>>(`select public.field_charts('kaist', null, '30d', $1) as r`, [now.toISOString()]));
    // TS mirror on the same rows
    const rd = await t.rows<{ id: string; user_id: string | null; content_source: "community" | "curated"; status: "published" | "withdrawn"; place_id: string; catalog_key: string | null;
      name: string; field_key: string | null; created_at: string; emotion: Emotion | null; alias: string | null; editorial_order: number | null; visible: boolean }>(
      `select d.id, d.user_id, d.content_source, d.status, d.place_id, p.catalog_key, p.name, p.field_key, d.created_at, d.emotion, d.alias, d.editorial_order,
              public._drop_public_ok(d.id) visible from public.drops d join public.places p on p.id = d.place_id`);
    const items = await t.rows<{ drop_id: string; position: number; title: string; artist: string; artwork_url: string | null; spotify_id: string | null; spotify_url: string | null; track_key: string | null }>(`select * from public.drop_items`);
    const facts = await t.rows<{ user_id: string; drop_id: string; position: number; track_key: string | null; place_id: string; field_key: string | null; drop_owner: string | null; first_at: string }>(`select * from public.pickup_facts`);
    const events = await t.rows<{ actor: string; kind: "play_start" | "external_open"; track_key: string; place_id: string; field_key: string; day_key: string; created_at: string }>(`select actor, kind, track_key, place_id, field_key, day_key::text, created_at from public.listen_events`);
    const handles = new Map((await t.rows<{ user_id: string; public_id: string }>(`select user_id, public_id from public.contributor_handles`)).map((h) => [h.user_id, h.public_id]));
    const iso = (v: string) => new Date(v).toISOString();
    const input: RankInput = {
      drops: rd.map((d) => ({
        id: d.id, ownerId: d.user_id, contentSource: d.content_source, status: d.status, visible: d.visible, placeId: d.place_id, placeKey: d.catalog_key, placeName: d.name,
        fieldKey: d.field_key, createdAt: iso(d.created_at), emotion: (["sad", "anger", "romantic", "happy", "nostalgic", "excited"].includes(d.emotion ?? "") ? d.emotion : null), alias: d.alias, editorialOrder: d.editorial_order,
        items: items.filter((i) => i.drop_id === d.id).map((i) => ({ position: i.position, title: i.title, artist: i.artist, artworkUrl: i.artwork_url, spotifyId: i.spotify_id, spotifyUrl: i.spotify_url, trackKey: i.track_key })),
      })),
      facts: facts.map((f) => ({ userId: f.user_id, dropId: f.drop_id, position: f.position, trackKey: f.track_key, placeId: f.place_id, fieldKey: f.field_key, dropOwner: f.drop_owner, firstAt: iso(f.first_at) })),
      events: events.map((e) => ({ actor: e.actor, kind: e.kind, trackKey: e.track_key, placeId: e.place_id, fieldKey: e.field_key, day: e.day_key, at: iso(e.created_at) })),
      contributorIdOf: (o) => handles.get(o)!,
    };
    const ts = computeCharts(input, { fieldKey: "kaist", placeId: null, place: null, window: "30d", now });
    const shape = (c: typeof ts) => ({
      trending: c.trending.map((r) => [r.trackKey, r.value, r.item.dropId]),
      mostPickedUp: c.mostPickedUp.map((r) => [r.trackKey, r.value, r.item.dropId]),
      mostDropped: c.mostDropped.map((r) => [r.trackKey, r.value]),
      topFeeling: c.topFeeling,
      contributors: c.contributors,
    });
    expect(shape(sqlCharts)).toEqual(shape(ts));

    // the expectations themselves
    const iuKey = keys[0].track_key;
    // Most dropped: D@auditorium (the repost counts once) + D@pond + E@auditorium (ISRC-only alias) = 3; seeds never count
    expect(ts.mostDropped[0]).toMatchObject({ trackKey: iuKey, value: 3 });
    expect(ts.mostDropped[0].item.contentSource).toBe("curated"); // representative row = the editorial pick
    // Trending: A saved the same song from two Drops this week → counts once
    expect(ts.trending.find((r) => r.trackKey === iuKey)?.value).toBe(1);
    // the withdrawn Drop's song has no visible row, so it isn't listed (its pickups still count for its author)
    expect(ts.trending.some((r) => r.item.dropId === drops["req-e-0002"])).toBe(false);
    // Contributors: E — 3 Drops in 30 days (one later withdrawn, still in the denominator), A/B/C collected (E's self-pickup excluded)
    expect(ts.contributors.ranked).toHaveLength(1);
    expect(ts.contributors.ranked[0]).toMatchObject({ drops: 3, pickups: 3, collectors: 3, ratio: 1 });
    expect(ts.contributors.ranked[0].contributorId).toMatch(/^c[0-9a-f]{10}$/);
    expect(ts.contributors.newcomers).toBe(3); // A, B (2 Drops each) and D (only 1 other collector)
    expect(ts.topFeeling.basis).toBe("community");
    expect(ts.topFeeling.untagged).toBe(5); // community Drops published without a feeling (not in the percentages)
    expect(ts.topFeeling.mix).toEqual([{ emotion: "sad", count: 2 }, { emotion: "happy", count: 1 }, { emotion: "nostalgic", count: 1 }]); // the withdrawn Drop no longer counts
  });
});
