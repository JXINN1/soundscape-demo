import { describe, expect, it } from "vitest";
import { extensionFor, pickMimeType } from "@/lib/capture/recorderSupport";
import { blankTrack } from "@/lib/domain/drops";
import { emptyCriteria } from "@/lib/domain/matching";
import type { NewSoundmarkInput, PublishDropRequest } from "@/lib/domain/types";
import { normalizeAudd } from "@/lib/recognition/normalize";
import { DemoRepository, upgradeDemoState, type KeyValueStorage, type PhotoStore } from "@/lib/repo/demoRepo";

class MemStorage implements KeyValueStorage {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, v);
  }
}

class MemPhotos implements PhotoStore {
  map = new Map<string, Blob>();
  async put(k: string, b: Blob) {
    this.map.set(k, b);
  }
  async delete(k: string) {
    this.map.delete(k);
  }
  async url(k: string) {
    return this.map.has(k) ? `blob:${k}` : null;
  }
}

const repo = (storage = new MemStorage(), photos = new MemPhotos()) => new DemoRepository(storage, photos);

function input(over: Partial<NewSoundmarkInput> = {}): NewSoundmarkInput {
  return {
    clientRequestId: `req-${Math.random().toString(36).slice(2)}`,
    collection: "personal",
    captureSource: "manual",
    correctedFromRecognition: false,
    track: blankTrack("Paper Lanterns", "Mira Sol"),
    memoryTitle: null,
    capturedAt: "2026-10-20T10:00:00.000Z",
    timezone: "Asia/Seoul",
    location: { lat: 36.36912345, lng: 127.36398765, accuracy: 10, source: "device" },
    placeLabel: null,
    emotion: null,
    note: null,
    ...over,
  };
}

function publishReq(over: Partial<PublishDropRequest> = {}): PublishDropRequest {
  return {
    requestId: `drop-${Math.random().toString(36).slice(2)}`, kind: "moment", title: "A quiet walk", context: "heard_here",
    message: "public words", emotion: "sad", alias: "Mina", place: { catalogKey: null, name: "Bench by the pond", lat: 36.36912345, lng: 127.36398765 },
    items: [blankTrack("Anchor", "Novo Amor")], sourceSoundmarkId: null, photo: null, ...over,
  };
}

describe("demo repository", () => {
  it("persists across reloads and keeps the same song as separate memories", async () => {
    const storage = new MemStorage();
    const r1 = repo(storage);
    await r1.ensureSession();
    const a = await r1.createSoundmark(input(), "demo");
    const b = await r1.createSoundmark(input({ note: "second time" }), "demo");
    expect(a.id).not.toBe(b.id);
    const pl = await r1.createPlaylist({ requestId: "req-pl-1", collection: "personal", title: "T", preset: "custom", criteria: emptyCriteria(), soundmarkIds: [a.id, b.id] });
    expect(pl.status).toBe("created");
    const r2 = repo(storage); // simulated reload
    expect((await r2.listSoundmarks("personal")).map((m) => m.id).sort()).toEqual([a.id, b.id].sort());
    expect((await r2.listPlaylists("personal"))[0].soundmarkIds).toEqual([a.id, b.id]);
  });

  it("a repeated save request is not duplicated", async () => {
    const r = repo();
    const i = input({ clientRequestId: "same-save-1" });
    expect((await r.createSoundmark(i, "demo")).id).toBe((await r.createSoundmark(i, "demo")).id);
    expect(await r.listSoundmarks("personal")).toHaveLength(1);
  });

  it("saves an unidentified moment and identifies it later (provider links cleared)", async () => {
    const r = repo();
    const m = await r.createSoundmark(input({ captureSource: "later", track: null, memoryTitle: "Busker by the station" }), "demo");
    expect(m.track).toBeNull();
    await expect(r.createSoundmark(input({ captureSource: "later" }), "demo")).rejects.toThrow();
    const done = await r.setSoundmarkTrack(m.id, "Found", "Someone");
    expect(done.track?.title).toBe("Found");
    expect(done.captureSource).toBe("manual");
    expect(done.identifiedAt).not.toBeNull();
    const rec = await r.createSoundmark(input({ captureSource: "recognized", track: { ...blankTrack("Wrong", "X"), spotifyUrl: "https://open.spotify.com/track/1" } }), "demo");
    const fixed = await r.setSoundmarkTrack(rec.id, "Right", "Y");
    expect(fixed.track?.spotifyUrl).toBeNull();
    expect(fixed.correctedFromRecognition).toBe(true);
  });

  it("stores photos separately and deletes them with the memory", async () => {
    const photos = new MemPhotos();
    const r = repo(new MemStorage(), photos);
    const m = await r.createSoundmark(input(), "demo");
    const path = await r.uploadMemoryPhoto(m.id, new Blob(["x"], { type: "image/jpeg" }));
    await r.updateSoundmark(m.id, { photoPath: path });
    expect(await r.resolvePhoto(path)).toBe(`blob:${path}`);
    await r.deleteSoundmark(m.id);
    expect(photos.map.size).toBe(0);
  });

  it("publishes a Drop with rounded public coordinates and only public fields", async () => {
    const r = repo();
    const m = await r.createSoundmark(input({ note: "PRIVATE" }), "demo");
    const { drop } = await r.publishDrop(publishReq({ sourceSoundmarkId: m.id }));
    expect(drop.place.lat).toBe(36.369);
    expect(drop.place.lng).toBe(127.364);
    expect(JSON.stringify(drop)).not.toContain("PRIVATE");
    expect(JSON.stringify(drop)).not.toContain(m.id);
    const near = await r.nearbyDrops({ origin: "community", lat: 36.3689, lng: 127.3639, radiusM: 300, since: null, emotion: null, kind: null });
    expect(near.map((d) => d.id)).toContain(drop.id);
    await expect(r.publishDrop(publishReq({ kind: "playlist", items: [blankTrack("A", "B")] }))).rejects.toThrow(/3–5/);
  });

  it("pickup: idempotent, selected songs only, no visit location; withdrawn Drops disappear but copies remain", async () => {
    const r = repo();
    const { drop } = await r.publishDrop(publishReq({ kind: "playlist", items: [blankTrack("A", "1"), blankTrack("B", "2"), blankTrack("C", "3")] }));
    const res = await r.pickUpDrop({ requestId: "pickup-1", drop, positions: [0, 2], emotion: "happy", reflection: "mine" });
    const again = await r.pickUpDrop({ requestId: "pickup-1", drop, positions: [0, 2], emotion: "happy", reflection: "mine" });
    expect(again.status).toBe("existing");
    expect(again.soundmarkIds).toEqual(res.soundmarkIds);
    const mine = (await r.listSoundmarks("personal")).filter((m) => res.soundmarkIds.includes(m.id));
    expect(mine.map((m) => m.track?.title).sort()).toEqual(["A", "C"]);
    expect(mine.every((m) => m.location === null && m.captureSource === "pickup" && m.pickup?.placeName === "Bench by the pond")).toBe(true);
    await r.withdrawDrop(drop.id);
    expect((await r.fieldDrops({ fieldKey: "kaist", emotion: null, kind: null })).map((d) => d.id)).not.toContain(drop.id);
    expect((await r.nearbyDrops({ origin: "community", lat: 36.369, lng: 127.364, radiusM: 3000, since: null, emotion: null, kind: null })).map((d) => d.id)).not.toContain(drop.id);
    expect((await r.listSoundmarks("personal")).filter((m) => res.soundmarkIds.includes(m.id))).toHaveLength(2);
    await expect(r.pickUpDrop({ requestId: "pickup-2", drop, positions: [1], emotion: null, reflection: null })).rejects.toThrow(/no longer/);
  });

  it("legacy fictional sample Drops are not part of the field: not listed, not openable, not collectable", async () => {
    const r = repo();
    const ds = await r.nearbyDrops({ origin: "sample", lat: 36.3707, lng: 127.3628, radiusM: 1000, since: null, emotion: null, kind: null });
    expect(ds.length).toBeGreaterThan(3); // the legacy research fixture still exists
    const field = await r.fieldDrops({ fieldKey: "kaist", emotion: null, kind: null });
    expect(field.some((d) => d.origin === "sample" || d.id.startsWith("sample-"))).toBe(false);
    expect(await r.getDrop(ds[0].id)).toBeNull();
    await expect(r.pickUpDrop({ requestId: "pick-sample", drop: ds[0], positions: ds[0].items.map((i) => i.position), emotion: null, reflection: null })).rejects.toThrow(/no longer available/);
    expect((await r.listSoundmarks("personal")).length).toBe(0);
    expect((await r.listSoundmarks("sample")).length).toBe(0);
  });

  it("upgrades previous (v1) demo data without losing memories or playlists", () => {
    const v1 = { version: 1, userId: "demo-x", soundmarks: [{ id: "a", track: blankTrack("Old", "Song") }], playlists: [{ id: "p", tier: "premium_demo" }], usage: { "personal:2026-10": 3 }, premiumDemo: true };
    const v2 = upgradeDemoState(v1)!;
    expect(v2.version).toBe(3);
    expect(v2.soundmarks[0]).toMatchObject({ id: "a", memoryTitle: null, photoPath: null, pickup: null });
    expect(v2.playlists).toHaveLength(1);
    expect(v2.drops).toEqual([]);
  });

  it("keeps personal and sample collections separate; sample reset never touches personal", async () => {
    const r = repo();
    await r.createSoundmark(input(), "demo");
    await r.ensureSampleSeeded();
    expect((await r.listSoundmarks("sample")).length).toBeGreaterThanOrEqual(18);
    await r.resetSampleCollection();
    expect((await r.listSoundmarks("personal")).length).toBe(1);
    await expect(r.createSoundmark(input({ captureSource: "sample" }), "demo")).rejects.toThrow();
    await expect(r.createSoundmark(input({ captureSource: "pickup" }), "demo")).rejects.toThrow();
  });
});

describe("AudD normalisation", () => {
  it("success with null result is no match, not an error or fake song", () => {
    expect(normalizeAudd({ status: "success", result: null }, 200)).toEqual({ status: "no_match" });
    expect(normalizeAudd({ status: "success", result: [] }, 200)).toEqual({ status: "no_match" });
  });

  it("maps provider errors", () => {
    expect(normalizeAudd({ status: "error", error: { error_code: 900, error_message: "x" } }, 200)).toMatchObject({ code: "provider_auth" });
    expect(normalizeAudd({ status: "error", error: { error_code: 901 } }, 200)).toMatchObject({ code: "provider_quota" });
    expect(normalizeAudd({ status: "error", error: { error_code: 300 } }, 200)).toMatchObject({ code: "bad_audio" });
    expect(normalizeAudd(null, 429)).toMatchObject({ code: "provider_quota" });
  });

  it("keeps verified provider fields and drops anything untrusted", () => {
    const r = normalizeAudd(
      {
        status: "success",
        result: {
          artist: "Artist", title: "Title", album: "Album", release_date: "2020-01-01", song_link: "https://lis.tn/abc",
          apple_music: { url: "https://music.apple.com/us/album/x/1?i=2", artwork: { url: "https://is1-ssl.mzstatic.com/image/{w}x{h}bb.jpg" }, playParams: { id: "12345" } },
          spotify: { id: "4uLU6hMCjMI75M1A2tKUQC", external_urls: { spotify: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" }, external_ids: { isrc: "usabc1234567" } },
        },
      },
      200,
    );
    expect(r.status).toBe("matched");
    if (r.status !== "matched") return;
    expect(r.track.artworkUrl).toBe("https://is1-ssl.mzstatic.com/image/300x300bb.jpg");
    expect(r.track.isrc).toBe("USABC1234567");
    const evil = normalizeAudd({ status: "success", result: { artist: "A", title: "T", song_link: "javascript:alert(1)", spotify: { external_urls: { spotify: "https://evil.example/x" } } } }, 200);
    if (evil.status !== "matched") throw new Error("expected match");
    expect(evil.track.songLink).toBeNull();
    expect(evil.track.spotifyUrl).toBeNull();
  });
});

describe("recorder support", () => {
  it("picks the first supported MIME type and a matching extension", () => {
    expect(pickMimeType((t) => t.startsWith("audio/mp4"))).toBe("audio/mp4;codecs=mp4a.40.2");
    expect(pickMimeType(() => false)).toBeNull();
    expect(extensionFor("audio/webm;codecs=opus")).toBe("webm");
    expect(extensionFor("audio/mp4")).toBe("m4a");
  });
});
