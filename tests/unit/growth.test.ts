/**
 * Business & growth upgrade: Wrapped year stats, Place Insights privacy floor, Preview ranking simulation,
 * milestones, the demo invite and waitlist flows.
 */
import { describe, expect, it } from "vitest";
import { buildSampleDrops } from "@/fixtures/sampleDrops";
import { fieldTotals, placeInsights } from "@/lib/business/insights";
import { milestoneProgress, previewBoard, previewRows, previewWalletStart } from "@/lib/discovery/contributors";
import { blankTrack } from "@/lib/domain/drops";
import type { PublicDrop, Soundmark } from "@/lib/domain/types";
import { computeWrapped } from "@/lib/wrapped";

const NOW = new Date("2026-12-24T03:00:00Z");
function sm(over: Partial<Soundmark> & { id: string }): Soundmark {
  return {
    collection: "personal", captureSource: "manual", correctedFromRecognition: false, track: blankTrack("Song", "Artist"), memoryTitle: null,
    capturedAt: "2026-06-01T03:00:00Z", timezone: "Asia/Seoul", location: { lat: 36.369, lng: 127.364, accuracy: 10, source: "device" },
    placeLabel: "KI Café", emotion: "calm", note: null, photoPath: null, pickup: null, identifiedAt: null,
    createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), ...over,
  };
}

describe("Soundscape Wrapped", () => {
  const ms = [
    sm({ id: "1", track: blankTrack("Holocene", "Bon Iver"), capturedAt: new Date(2026, 2, 3, 23, 30).toISOString(), placeLabel: "Duck Pond" }),
    sm({ id: "2", track: blankTrack("holocene ", "BON IVER"), capturedAt: new Date(2026, 2, 9, 22, 0).toISOString(), placeLabel: "Duck Pond" }),
    sm({ id: "3", track: blankTrack("Ditto", "NewJeans"), emotion: "happy", capturedAt: new Date(2026, 10, 1, 23, 0).toISOString(), placeLabel: "Library" }),
    sm({ id: "4", track: null, emotion: "nostalgic", capturedAt: new Date(2026, 10, 2, 1, 0).toISOString() }),
    sm({ id: "5", collection: "sample", capturedAt: new Date(2026, 4, 1).toISOString() }), // sample collection never counts
    sm({ id: "6", capturedAt: new Date(2025, 11, 31, 12).toISOString() }), // other year
  ];
  const w = computeWrapped(ms, 2026);

  it("counts only this year's personal memories, with case-insensitive song identity", () => {
    expect([w.memories, w.songs, w.artists, w.places, w.days]).toEqual([4, 2, 2, 3, 4]);
    expect(w.topSong).toMatchObject({ title: "holocene", count: 2, key: "calm" }); // newest wording (trimmed), 2 saves
    expect(w.topArtist?.count).toBe(2);
    expect(w.topPlace).toEqual({ name: "Duck Pond", count: 2 });
    expect(w.topFeeling).toEqual({ key: "calm", share: 0.5 });
    expect(w.feelings.map((f) => f.key)).toEqual(["calm", "nostalgic", "happy"]); // ties: most recent first
    expect(w.busiestMonth).toEqual({ month: 2, count: 2 }); // March (ties → first)
    expect(w.months[10]).toMatchObject({ count: 2 });
    expect(w.first?.title).toBe("Holocene");
  });

  it("names a listening persona from the main feeling and time of day", () => {
    expect(w.timeOfDay).toBe("midnight");
    expect(w.persona.title).toBe("The Midnight Drifter");
    expect(computeWrapped([], 2026)).toMatchObject({ memories: 0, topSong: null, topFeeling: null, busiestMonth: null });
  });
});

describe("Place Insights", () => {
  const base = buildSampleDrops(NOW).map((d) => ({ ...d, status: "published", inField: true })) as PublicDrop[];
  const at = (id: string, contributor: string, emotion: PublicDrop["emotion"], placeId = "p-cafe"): PublicDrop =>
    ({ ...base[0], id, contentSource: "community", contributorId: contributor, emotion, createdAt: "2026-12-20T11:00:00Z", place: { ...base[0].place, id: placeId, name: "Café" } });

  it("shows a place's community numbers only from the 3rd distinct listener on", () => {
    const two = placeInsights([at("a", "c1", "calm"), at("b", "c2", "calm"), at("c", "c2", "happy")]);
    expect(two[0]).toMatchObject({ name: "Café", community: null, contributors: 2 });
    const three = placeInsights([at("a", "c1", "calm"), at("b", "c2", "calm"), at("c", "c3", "happy")]);
    expect(three[0].community).toMatchObject({ drops: 3, contributors: 3, topFeeling: "calm", busiest: "evening" }); // 20:00 KST
    expect(three[0].community?.topFeelingShare).toBeCloseTo(2 / 3);
  });

  it("totals only visible Drops", () => {
    const t = fieldTotals([at("a", "c1", "calm"), { ...at("b", "c2", "calm"), status: "withdrawn" }]);
    expect(t).toMatchObject({ places: 1, communityDrops: 1, contributors: 1 });
  });
});

describe("Preview ranking simulation", () => {
  it("without own activity the preset board is unchanged (#7 with 3 points this week)", () => {
    expect(previewRows("week", "me").find((r) => r.isMe)).toMatchObject({ rank: 7, points: 3 });
  });
  it("sample listeners' pickups move the listener up and re-rank everyone", () => {
    // one Drop (+2) and two sample listeners picking it up (+6): 3 + 8 = 11 points, past #1 (9)
    const boost = { points: 8, drops: 1, pickupsReceived: 2, collectors: 2, picked: 0 };
    const rows = previewRows("week", "me", boost);
    const me = rows.find((r) => r.isMe)!;
    expect(me).toMatchObject({ points: 11, rank: 1, drops: 2, pickupsReceived: 2, picked: 1 });
    expect(me.drops * 2 + (me.picked ?? 0) + me.pickupsReceived * 3).toBe(me.points);
    expect(rows.map((r) => r.rank)).toEqual(rows.map((_, i) => i + 1));
    expect(previewBoard("week", "me", previewWalletStart(NOW), NOW, boost).rows[0].isMe).toBe(true);
    // equal points: the starter entry keeps the place (same as the live board) — 7 ties #2, so #3; 8 passes it
    expect(previewRows("week", "me", { points: 4, drops: 2, pickupsReceived: 0, collectors: 0 }).find((r) => r.isMe)?.rank).toBe(3);
    expect(previewRows("week", "me", { points: 5, drops: 1, pickupsReceived: 1, collectors: 1 }).find((r) => r.isMe)?.rank).toBe(2);
  });
  it("weekly milestones: 10 points → 1 C, 30 points → 2 C more", () => {
    expect(milestoneProgress(0)).toMatchObject({ earned: 0, gap: 10 });
    expect(milestoneProgress(10)).toMatchObject({ earned: 1, gap: 20 });
    expect(milestoneProgress(31)).toMatchObject({ earned: 3, next: null, gap: 0 });
  });
});

describe("starter entries on the live board", () => {
  const real = (id: string, points: number, collectors = points) =>
    ({ rank: 0, contributorId: id, displayName: id, points, drops: 1, pickupsReceived: points, collectors, emotion: null });
  it("keeps the 12 fixed starter rows (yearly #1 at 74); a listener passes one only by beating its points", async () => {
    const { crewRows, mergeCrew, rewardFor } = await import("@/lib/discovery/contributors");
    const crew = crewRows("year");
    expect(crew).toHaveLength(12);
    expect(crew.every((r) => r.crew)).toBe(true);
    expect(crew.at(-1)).toMatchObject({ displayName: "seoyeon.sings", points: 6 });
    expect(crew[0]).toMatchObject({ displayName: "nightowl_e9", points: 74 });

    // 6 points ties seoyeon → stays below her (13th); 7 points passes her (12th); 44 points (e.g. 7 Drops + 30 pickups) → 6th
    let m = mergeCrew("year", [real("me", 6)], { contributorId: "me", points: 6, rank: 1 });
    expect(m.me).toMatchObject({ rank: 13, rewardRank: 1 });
    m = mergeCrew("year", [real("me", 7)], { contributorId: "me", points: 7, rank: 1 });
    expect(m.me).toMatchObject({ rank: 12, rewardRank: 1 });
    expect(mergeCrew("year", [real("me", 44, 0)], { contributorId: "me", points: 44, rank: 1 }).me).toMatchObject({ rank: 6 }); // ties #5 (44) → just below
    expect(mergeCrew("year", [real("me", 45, 0)], { contributorId: "me", points: 45, rank: 1 }).me).toMatchObject({ rank: 5 });
    expect(m.rows[12]).toMatchObject({ displayName: "seoyeon.sings", rank: 13 });
    expect(m.rows.find((r) => r.isMe)).toMatchObject({ crew: false, rank: 12 });

    // credits follow the place among real listeners; Crew never earns
    m = mergeCrew("year", [real("a", 80), real("b", 20), real("c", 3), real("d", 2)], { contributorId: "c", points: 3, rank: 3 });
    expect(m.rows[0]).toMatchObject({ contributorId: "a", rank: 1, rewardRank: 1 });
    expect(rewardFor(m.rows[0], "year")).toBe(100);
    expect(rewardFor(m.rows[1], "year")).toBeNull(); // starter entry
    expect(m.me).toMatchObject({ rewardRank: 3 });
    expect(rewardFor(m.rows.find((r) => r.contributorId === "d")!, "year")).toBeNull(); // 4th listener
    // no points yet: not ranked
    expect(mergeCrew("week", [], { contributorId: "x", points: 0, rank: null }).me).toMatchObject({ rank: null, rewardRank: null });
  });
});

describe("waitlist offline sign-ups", () => {
  it("adds only valid, configured offline sign-ups and keeps them visible as such", async () => {
    const { offlineSignups, withOffline } = await import("@/lib/business/catalog");
    expect(offlineSignups(undefined)).toEqual({});
    expect(offlineSignups("not json")).toEqual({});
    const off = offlineSignups('{"printed_album":31,"nfc_tag":47,"free_money":9,"partner_featured":-2}');
    expect(off).toEqual({ printed_album: 31, nfc_tag: 47 });
    const s = withOffline({ counts: { printed_album: 1 }, mine: { printed_album: { position: 1, since: "x" } }, source: "live" }, off);
    expect(s.counts).toEqual({ printed_album: 32, nfc_tag: 47 });
    expect(s.mine.printed_album?.position).toBe(32);
    expect(s.offline).toEqual(off);
  });
});
