/**
 * Multi-user Drop / Pickup behaviour at the database level (two different anonymous users + a signed-out visitor).
 * Runs once with PostGIS and once with the haversine fallback, and checks both return the same distances.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, USER_A, USER_B, USER_C, type TestDb } from "./helpers/pg";

interface DropJson {
  id: string;
  kind: string;
  title: string;
  message: string | null;
  emotion: string | null;
  isOwn: boolean;
  status: string;
  distanceM?: number;
  place: { name: string; lat: number; lng: number; catalogKey: string | null };
  items: { position: number; title: string; artist: string; spotifyUrl: string | null }[];
  [k: string]: unknown;
}

const POND = { lat: 36.3689, lng: 127.3639 };

async function privateSoundmark(t: TestDb, note: string) {
  const r = await t.rows<{ id: string }>(
    `insert into public.soundmarks (client_request_id, collection, capture_source, title, artist, identification_status,
       captured_at, lat, lng, accuracy_m, location_source, note, emotion)
     values ($1, 'personal', 'manual', 'Anchor', 'Novo Amor', 'identified', now(), 36.36912345, 127.36398765, 12, 'device', $2, 'calm')
     returning id`,
    [`req-${Math.random().toString(36).slice(2)}`, note],
  );
  return r[0].id;
}

function publish(t: TestDb, args: {
  req: string; kind?: string; title?: string; message?: string | null; items: unknown[]; catalog?: string | null;
  name?: string | null; lat?: number | null; lng?: number | null; source?: string | null; emotion?: string | null;
}) {
  return t.rpc<{ status: string; drop: DropJson }>(
    `select public.publish_drop($1, $2, $3, 'heard_here', $4, $5, 'Mina', $6, $7, $8, $9, $10::jsonb, $11, null) as r`,
    [args.req, args.kind ?? "moment", args.title ?? "A quiet walk", args.message ?? null, args.emotion ?? "calm",
     args.catalog ?? null, args.name ?? null, args.lat ?? null, args.lng ?? null, JSON.stringify(args.items), args.source ?? null],
  );
}

const PLAYLIST = [
  { title: "Anchor", artist: "Novo Amor", spotifyUrl: "https://open.spotify.com/track/abc" },
  { title: "Bloom", artist: "The Paper Kites", spotifyUrl: "https://evil.example/x" },
  { title: "Holocene", artist: "Bon Iver" },
];

for (const backend of ["postgis", "haversine"] as const) {
  describe(`shared Sound Field (${backend})`, () => {
    let t: TestDb;
    beforeAll(async () => {
      t = await createDb({ postgis: backend === "postgis" });
    }, 120_000);
    afterAll(async () => {
      await t?.db.close();
    });

    it(`reports the ${backend} backend`, async () => {
      expect(await t.rpc<string>(`select public.spatial_backend() as r`)).toBe(backend);
    });

    it("Test C — A publishes selected fields; B finds it nearby and picks it up; privacy holds", async () => {
      const smA = await t.as(USER_A, () => privateSoundmark(t, "PRIVATE NOTE of A"));
      const pub = await t.as(USER_A, () =>
        publish(t, { req: "drop-req-0001", message: "For a quiet walk.", items: [{ title: "Anchor", artist: "Novo Amor" }],
          name: "Bench by the water", lat: 36.36912345, lng: 127.36398765, source: smA }),
      );
      expect(pub.status).toBe("created");
      // precise capture coordinates are rounded to ~100 m for the public place
      expect(pub.drop.place.lat).toBe(36.369);
      expect(pub.drop.place.lng).toBe(127.364);
      const json = JSON.stringify(pub.drop);
      expect(json).not.toContain("PRIVATE NOTE");
      expect(json).not.toContain(USER_A);
      expect(json).not.toContain(smA);

      // signed-out visitor can browse
      const anonNearby = await t.as(null, () => t.rpc<DropJson[]>(`select public.nearby_drops($1, $2, 1000) as r`, [POND.lat, POND.lng]));
      expect(anonNearby.map((d) => d.id)).toContain(pub.drop.id);
      expect(anonNearby.find((d) => d.id === pub.drop.id)?.isOwn).toBe(false);

      const nearby = await t.as(USER_B, () => t.rpc<DropJson[]>(`select public.nearby_drops($1, $2, 500) as r`, [POND.lat, POND.lng]));
      const found = nearby.find((d) => d.id === pub.drop.id)!;
      expect(found.distanceM).toBeGreaterThan(10);
      expect(found.distanceM).toBeLessThan(120);

      const picked = await t.as(USER_B, () =>
        t.rpc<{ status: string; soundmarkIds: string[] }>(
          `select public.pick_up_drop('pickup-req-0001', $1, array[0], 'nostalgic', 'MY REFLECTION B') as r`,
          [pub.drop.id],
        ),
      );
      expect(picked.status).toBe("created");
      expect(picked.soundmarkIds).toHaveLength(1);

      const mine = await t.as(USER_B, () =>
        t.rows<{ title: string; note: string; lat: number | null; capture_source: string; source_place_name: string; emotion: string }>(
          "select title, note, lat, capture_source, source_place_name, emotion from public.soundmarks where id = $1",
          [picked.soundmarkIds[0]],
        ),
      );
      expect(mine[0]).toMatchObject({ title: "Anchor", note: "MY REFLECTION B", lat: null, capture_source: "pickup", emotion: "nostalgic" });
      expect(mine[0].source_place_name).toBe("Bench by the water");

      // A cannot see B's reflection anywhere
      expect(await t.as(USER_A, () => t.rows("select * from public.pickups"))).toHaveLength(0);
      expect(await t.as(USER_A, () => t.rows("select * from public.soundmarks where note = 'MY REFLECTION B'"))).toHaveLength(0);
      expect(JSON.stringify(await t.as(USER_A, () => t.rpc(`select public.my_drops() as r`)))).not.toContain("MY REFLECTION");
      // B cannot read A's source soundmark
      expect(await t.as(USER_B, () => t.rows("select * from public.soundmarks where id = $1", [smA]))).toHaveLength(0);
    });

    it("Test D — playlist Drop: pick 2 of 3 songs; retries do not duplicate; untrusted links dropped", async () => {
      const pub = await t.as(USER_A, () => publish(t, { req: "drop-req-0002", kind: "playlist", title: "For a quiet walk", items: PLAYLIST, catalog: "kaist-duck-pond" }));
      expect(pub.drop.items).toHaveLength(3);
      expect(pub.drop.items[0].spotifyUrl).toBe("https://open.spotify.com/track/abc");
      expect(pub.drop.items[1].spotifyUrl).toBeNull();
      const pick = () =>
        t.as(USER_B, () =>
          t.rpc<{ status: string; soundmarkIds: string[] }>(`select public.pick_up_drop('pickup-req-0002', $1, array[0, 2, 2], null, null) as r`, [pub.drop.id]),
        );
      const first = await pick();
      const again = await pick();
      expect(first.status).toBe("created");
      expect(again.status).toBe("existing");
      expect(again.soundmarkIds).toEqual(first.soundmarkIds);
      const titles = await t.as(USER_B, () =>
        t.rows<{ title: string }>("select title from public.soundmarks where id = any($1::uuid[]) order by title", [first.soundmarkIds]),
      );
      expect(titles.map((r) => r.title)).toEqual(["Anchor", "Holocene"]);
      await expect(
        t.as(USER_B, () => t.rpc(`select public.pick_up_drop('pickup-req-0003', $1, array[7], null, null) as r`, [pub.drop.id])),
      ).rejects.toThrow(/invalid_positions/);
      await expect(
        t.as(USER_B, () => t.rpc(`select public.pick_up_drop('pickup-req-0004', $1, '{}'::int[], null, null) as r`, [pub.drop.id])),
      ).rejects.toThrow(/choose_at_least_one_song/);
    });

    it("validates Drop shape and place", async () => {
      await expect(t.as(USER_A, () => publish(t, { req: "drop-bad-0001", kind: "playlist", items: PLAYLIST.slice(0, 2), catalog: "kaist-library" }))).rejects.toThrow(
        /playlist_needs_3_to_5_songs/,
      );
      await expect(t.as(USER_A, () => publish(t, { req: "drop-bad-0002", items: [], catalog: "nowhere-x" }))).rejects.toThrow(/unknown_catalog_place/);
      await expect(t.as(USER_A, () => publish(t, { req: "drop-bad-0003", items: [], name: "X" }))).rejects.toThrow(/place_coordinates_required/);
      await expect(t.as(null, () => publish(t, { req: "drop-bad-0004", items: [], catalog: "kaist-library" }))).rejects.toThrow(/permission denied/);
      const other = await t.as(USER_B, () => privateSoundmark(t, "B private"));
      await expect(t.as(USER_A, () => publish(t, { req: "drop-bad-0005", items: [], catalog: "kaist-library", source: other }))).rejects.toThrow(
        /invalid_source_soundmark/,
      );
      const same = await t.as(USER_A, () => publish(t, { req: "drop-req-0001", items: [], catalog: "kaist-library" }));
      expect(same.status).toBe("existing");
    });

    it("unidentified moment Drop can be picked up as an unidentified memory", async () => {
      const pub = await t.as(USER_A, () => publish(t, { req: "drop-req-0003", title: "Someone was busking", items: [], catalog: "kaist-outdoor-theater" }));
      const r = await t.as(USER_C, () =>
        t.rpc<{ soundmarkIds: string[] }>(`select public.pick_up_drop('pickup-req-0101', $1, '{}'::int[], null, 'Want to find this song') as r`, [pub.drop.id]),
      );
      const [row] = await t.as(USER_C, () =>
        t.rows<{ identification_status: string; memory_title: string }>("select identification_status, memory_title from public.soundmarks where id = $1", [r.soundmarkIds[0]]),
      );
      expect(row).toEqual({ identification_status: "unidentified", memory_title: "Someone was busking" });
    });

    it("Test E — withdrawal removes the Drop from discovery; recipients keep their songs and writing", async () => {
      const pub = await t.as(USER_A, () => publish(t, { req: "drop-req-0004", title: "Last light", message: "public story", items: [{ title: "Space Song", artist: "Beach House" }], catalog: "kaist-duck-pond" }));
      const picked = await t.as(USER_B, () =>
        t.rpc<{ soundmarkIds: string[] }>(`select public.pick_up_drop('pickup-req-0005', $1, array[0], null, 'kept') as r`, [pub.drop.id]),
      );
      await expect(t.as(USER_B, () => t.rpc(`select public.withdraw_drop($1) as r`, [pub.drop.id]))).rejects.toThrow(/not_found/);
      await t.as(USER_A, () => t.rpc(`select public.withdraw_drop($1) as r`, [pub.drop.id]));
      const nearby = await t.as(USER_C, () => t.rpc<DropJson[]>(`select public.nearby_drops($1, $2, 3000) as r`, [POND.lat, POND.lng]));
      expect(nearby.map((d) => d.id)).not.toContain(pub.drop.id);
      expect(await t.as(null, () => t.rpc(`select public.get_drop($1) as r`, [pub.drop.id]))).toBeNull();
      const own = await t.as(USER_A, () => t.rpc<DropJson>(`select public.get_drop($1) as r`, [pub.drop.id]));
      expect(own.status).toBe("withdrawn");
      await expect(
        t.as(USER_C, () => t.rpc(`select public.pick_up_drop('pickup-req-0006', $1, array[0], null, null) as r`, [pub.drop.id])),
      ).rejects.toThrow(/drop_unavailable/);
      const kept = await t.as(USER_B, () =>
        t.rows<{ title: string; note: string }>("select title, note from public.soundmarks where id = $1", [picked.soundmarkIds[0]]),
      );
      expect(kept[0]).toEqual({ title: "Space Song", note: "kept" });
    });

    it("reports are counted once per user and hide a Drop at the threshold", async () => {
      const pub = await t.as(USER_A, () => publish(t, { req: "drop-req-0005", items: [], catalog: "kaist-student-center" }));
      await t.db.exec(`update public.prototype_config set report_hide_threshold = 2`);
      await t.as(USER_B, () => t.rpc(`select public.report_drop($1, 'spam') as r`, [pub.drop.id]));
      await t.as(USER_B, () => t.rpc(`select public.report_drop($1, 'spam') as r`, [pub.drop.id]));
      expect(await t.as(null, () => t.rpc(`select public.get_drop($1) as r`, [pub.drop.id]))).not.toBeNull();
      await t.as(USER_C, () => t.rpc(`select public.report_drop($1, 'offensive') as r`, [pub.drop.id]));
      expect(await t.as(null, () => t.rpc(`select public.get_drop($1) as r`, [pub.drop.id]))).toBeNull();
      expect(await t.as(USER_B, () => t.rows("select * from public.reports").catch((e) => String(e)))).toMatch(/permission denied/);
      await t.db.exec(`update public.prototype_config set report_hide_threshold = 3`);
    });

    it("radius, emotion, kind and time filters bound the query", async () => {
      // ~5 km away is outside the KAIST Shared Field: public sharing is refused there (private capture is unaffected)
      await expect(t.as(USER_C, () => publish(t, { req: "drop-req-far1", items: [], name: "Far away", lat: 36.40, lng: 127.40 }))).rejects.toThrow(/outside_shared_field/);
      const r300 = await t.as(null, () => t.rpc<DropJson[]>(`select public.nearby_drops($1, $2, 300) as r`, [POND.lat, POND.lng]));
      expect(r300.every((d) => (d.distanceM ?? 0) <= 300)).toBe(true);
      const r3k = await t.as(null, () => t.rpc<DropJson[]>(`select public.nearby_drops($1, $2, 3000) as r`, [POND.lat, POND.lng]));
      expect(r3k.map((d) => d.place.name)).not.toContain("Far away");
      const playlistsOnly = await t.as(null, () => t.rpc<DropJson[]>(`select public.nearby_drops($1, $2, 3000, null, null, 'playlist') as r`, [POND.lat, POND.lng]));
      expect(playlistsOnly.length).toBeGreaterThan(0);
      expect(playlistsOnly.every((d) => d.kind === "playlist")).toBe(true);
      const future = await t.as(null, () => t.rpc<DropJson[]>(`select public.nearby_drops($1, $2, 3000, now() + interval '1 day') as r`, [POND.lat, POND.lng]));
      expect(future).toEqual([]);
      const sad = await t.as(null, () => t.rpc<DropJson[]>(`select public.nearby_drops($1, $2, 3000, null, 'sad') as r`, [POND.lat, POND.lng]));
      expect(sad).toEqual([]);
    });
  });
}

describe("PostGIS and fallback agree on distances", () => {
  it("returns the same rounded distances for the same data", async () => {
    const results: number[][] = [];
    for (const pg of [true, false]) {
      const t = await createDb({ postgis: pg });
      await t.as(USER_A, () => publish(t, { req: "drop-same-0001", items: [], catalog: "kaist-library" }));
      await t.as(USER_A, () => publish(t, { req: "drop-same-0002", items: [], name: "Gate", lat: 36.3741, lng: 127.3658 }));
      const r = await t.as(null, () => t.rpc<DropJson[]>(`select public.nearby_drops(36.3689, 127.3639, 3000) as r`));
      results.push(r.map((d) => d.distanceM!));
      await t.db.close();
    }
    expect(results[0].length).toBe(2);
    results[0].forEach((d, i) => expect(Math.abs(d - results[1][i])).toBeLessThanOrEqual(2));
  }, 120_000);
});
