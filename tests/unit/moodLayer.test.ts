/**
 * Mood layer (0004): new feelings are accepted everywhere, legacy rows are untouched (shown as unspecified by
 * the app), unknown values are rejected, and the migration can be re-run. Domain rules from HANDOFF §2–3.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { dominantMood, moodMix, normalizeEmotion, orbHref, orbPin, variantFor } from "@/lib/domain/emotions";
import { createDb, USER_A, USER_B, type TestDb } from "./helpers/pg";

describe("mood rules (HANDOFF §2–3)", () => {
  it("most-recorded wins; ties → most recent; unspecified only when nothing else", () => {
    expect(dominantMood([])).toBeUndefined();
    expect(dominantMood([{ emotion: null, at: 1 }, { emotion: null, at: 2 }, { emotion: "sad", at: 0 }])).toBe("sad");
    expect(dominantMood([{ emotion: null, at: 1 }])).toBeNull();
    expect(dominantMood([{ emotion: "sad", at: 10 }, { emotion: "happy", at: 20 }])).toBe("happy");
    expect(dominantMood([{ emotion: "sad", at: 30 }, { emotion: "happy", at: 20 }])).toBe("sad");
    expect(dominantMood([{ emotion: "sad", at: 1, weight: 3 }, { emotion: "happy", at: 9 }])).toBe("sad");
    expect(dominantMood([{ emotion: "anger", at: "2026-11-01T00:00:00Z" }, { emotion: "romantic", at: "2026-11-02T00:00:00Z" }])).toBe("romantic");
  });

  it("mood mix is ordered by count", () => {
    expect(moodMix([{ emotion: "sad", at: 1 }, { emotion: null, at: 2, weight: 2 }, { emotion: "happy", at: 3, weight: 3 }])).toEqual([
      { emotion: "happy", count: 3 }, { emotion: null, count: 2 }, { emotion: "sad", count: 1 },
    ]);
  });

  it("legacy and unknown values read as unspecified", () => {
    expect(normalizeEmotion("calm")).toBeNull();
    expect(normalizeEmotion("bittersweet")).toBeNull();
    expect(normalizeEmotion("Angry")).toBeNull();
    expect(normalizeEmotion(undefined)).toBeNull();
    expect(normalizeEmotion("anger")).toBe("anger");
  });

  it("orb variant is stable per id and spread across 1–4; asset paths follow pins/{emotion}-{n}", () => {
    expect(variantFor("place-1", "sad")).toBe(variantFor("place-1", "sad"));
    const seen = new Set(Array.from({ length: 60 }, (_, i) => variantFor(`p${i}`, "happy")));
    expect([...seen].sort()).toEqual([1, 2, 3, 4]);
    expect(orbPin("anger", 2)).toEqual({ src: "/mood/pins/anger-2.png", srcSet: "/mood/pins/anger-2.png 1x, /mood/pins/anger-2@2x.png 2x, /mood/pins/anger-2@3x.png 3x" });
    expect(orbHref("sad", 1, 64, 1)).toBe("/mood/pins/sad-1.png");
    expect(orbHref("sad", 1, 64, 2)).toBe("/mood/pins/sad-1@2x.png");
    expect(orbHref("sad", 1, 64, 3)).toBe("/mood/pins/sad-1@3x.png");
    expect(orbHref("sad", 1, 160, 2)).toBe("/mood/master/sad-1.webp");
  });
});

describe("0004_mood_layer.sql", () => {
  let t: TestDb;
  let legacyId: string;

  beforeAll(async () => {
    t = await createDb({ migrations: ["0001_init.sql", "0002_field04_shared_world.sql", "0003_storage_photos.sql"] });
    legacyId = await t.as(USER_A, async () => {
      const r = await t.rows<{ id: string }>(
        `insert into public.soundmarks (client_request_id, collection, capture_source, title, artist, identification_status, captured_at, emotion)
         values ('legacy-mood-0001', 'personal', 'manual', 'Old', 'Song', 'identified', now(), 'calm') returning id`,
      );
      return r[0].id;
    });
    await t.apply(["0004_mood_layer.sql"]);
  }, 120_000);

  afterAll(async () => {
    await t?.db.close();
  });

  const insert = (req: string, emotion: string) =>
    t.as(USER_A, () =>
      t.rows(
        `insert into public.soundmarks (client_request_id, collection, capture_source, title, artist, identification_status, captured_at, emotion)
         values ($1, 'personal', 'manual', 'S', 'A', 'identified', now(), $2)`,
        [req, emotion],
      ),
    );

  it("keeps legacy rows exactly as stored", async () => {
    const r = await t.as(USER_A, () => t.rows<{ emotion: string }>("select emotion from public.soundmarks where id = $1", [legacyId]));
    expect(r[0].emotion).toBe("calm");
  });

  it("accepts the new feelings and rejects unknown values", async () => {
    for (const [i, e] of ["sad", "anger", "romantic", "happy", "nostalgic", "excited"].entries()) await insert(`mood-req-000${i}`, e);
    await expect(insert("mood-req-bad1", "angry")).rejects.toThrow();
  });

  it("Drops and pickups use the new feelings; pickups reject legacy ones", async () => {
    const pub = await t.as(USER_A, () =>
      t.rpc<{ drop: { id: string; emotion: string } }>(
        `select public.publish_drop('mood-drop-0001', 'moment', 'Evening', 'heard_here', null, 'romantic', null, null, 'Bench', 36.369, 127.364, '[{"title":"A","artist":"B"}]'::jsonb, null, null) as r`,
      ),
    );
    expect(pub.drop.emotion).toBe("romantic");
    const ok = await t.as(USER_B, () =>
      t.rpc<{ status: string }>(`select public.pick_up_drop('mood-pick-0001', $1, array[0], 'anger', null) as r`, [pub.drop.id]),
    );
    expect(ok.status).toBe("created");
    await expect(
      t.as(USER_B, () => t.rpc(`select public.pick_up_drop('mood-pick-0002', $1, array[0], 'calm', null) as r`, [pub.drop.id])),
    ).rejects.toThrow(/invalid_emotion/);
  });

  it("can be re-applied without errors", async () => {
    await t.apply(["0004_mood_layer.sql"]);
    const r = await t.as(USER_A, () => t.rows<{ n: number }>("select count(*)::int as n from public.soundmarks"));
    expect(r[0].n).toBe(7);
  });
});
