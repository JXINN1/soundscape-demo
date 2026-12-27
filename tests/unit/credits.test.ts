/**
 * Migration 0008 — working credits: closed periods settle automatically (top three + weekly milestones, once),
 * redemption turns credits into bonus recognitions that the quota spends only after the listener's own caps
 * (never past the global budget), invites reward both sides once the friend saves a first memory.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { periodBounds } from "@/lib/discovery/contributors";
import { createDb, USER_A, USER_B, USER_C, type TestDb } from "./helpers/pg";

const USER_D = "44444444-4444-4444-8444-444444444444"; // guest (anonymous)
const USER_E = "55555555-5555-4555-8555-555555555555";
const USER_F = "66666666-6666-4666-8666-666666666666";
const AT = "2026-12-24T03:00:00Z";

type Wallet = { balance: number; bonusRemaining: number; settlement: string; registered: boolean; history: { kind: string; source: string; credits: number; label: string }[] };
const rid = (tag: string) => `00000000-0000-4000-8000-${Buffer.from(tag).toString("hex").padStart(12, "0").slice(-12)}`;
const publish = (t: TestDb, req: string, alias: string) =>
  t.rpc<{ drop: { id: string } }>(
    `select public.publish_drop($1, 'moment', 'A walk', 'heard_here', null, 'calm', $2, null, 'Bench', 36.37112, 127.36488, $3::jsonb, null, null) as r`,
    [rid(req), alias, JSON.stringify([{ title: `Song ${req}`, artist: "Artist" }])],
  );
const pick = (t: TestDb, req: string, drop: string) =>
  t.rpc(`select public.pick_up_drop($1, $2, array[0], null, null) as r`, [rid(req), drop]);
const wallet = (t: TestDb, uid: string) => t.as(uid, () => t.rpc<Wallet>(`select public.my_credit_wallet('kaist') as r`));
const redeem = (t: TestDb, uid: string, n: number, req: string) =>
  t.as(uid, () => t.rpc<Wallet>(`select public.redeem_credits($1, $2::uuid) as r`, [n, rid(req)]));
const quota = (t: TestDb, uid: string) =>
  t.as(uid, () => t.rpc<{ allowed: boolean; reason: string | null; bonusUsed?: boolean; bonusRemaining?: number }>(`select public.consume_recognition_quota_v2() as r`));
const firstMemory = (t: TestDb, uid: string) =>
  t.db.query(`insert into public.soundmarks (user_id, client_request_id, collection, capture_source, title, artist, captured_at)
              values ($1, $2, 'personal', 'manual', 'First', 'Song', now())`, [uid, rid("sm-" + uid.slice(0, 4))]);

describe("credits and invites (0008)", () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createDb();
    await t.db.exec(`alter table auth.users add column is_anonymous boolean not null default false;
      insert into auth.users (id, is_anonymous) values ('${USER_D}', true), ('${USER_E}', false), ('${USER_F}', false);`);
    const a = (await t.as(USER_A, () => publish(t, "cr-a", "mina.k"))).drop.id;
    const b = (await t.as(USER_B, () => publish(t, "cr-b", "joon"))).drop.id;
    await t.as(USER_B, () => pick(t, "cr-p1", a));
    await t.as(USER_C, () => pick(t, "cr-p2", a));
    await t.as(USER_E, () => pick(t, "cr-p3", a)); // A: 3 points → milestone
    await t.as(USER_D, () => pick(t, "cr-p4", a)); // guest: no point
    await t.as(USER_E, () => pick(t, "cr-p5", b)); // B: 1 point
    // fixed dates: everything happened in the week of Dec 14 2026 (closed), settled on Dec 24 (month/year still open).
    // The automatic settlement in my_credit_wallet is held off (fresh settled_at) so the result never depends on today.
    await t.db.exec(`update public.pickup_facts set first_at = '2026-12-16T03:00:00Z';
      update public.drops set created_at = '2026-12-16T02:00:00Z' where content_source = 'community';
      insert into public.credit_settlements (field_key, settled_at) values ('kaist', now());
      select public._settle_contributor_credits('kaist', '${AT}');`);
  }, 120_000);
  afterAll(async () => {
    await t?.db.close();
  });

  it("settles a closed week once: top-three credits plus milestones; this week's points stay unpaid", async () => {
    const wa = await wallet(t, USER_A);
    expect(wa.settlement).toBe("live");
    expect(wa.balance).toBe(11); // 1st place (10) + 10-point milestone (1): Drop 2 + three listeners × 3 = 11 points
    expect(wa.history.map((h) => [h.source, h.credits])).toEqual(expect.arrayContaining([["rank", 10], ["milestone", 1]]));
    expect(wa.history.find((h) => h.source === "rank")?.label).toBe("Weekly · 1st place · week of Dec 14");
    expect(periodBounds("week", new Date("2026-12-16T03:00:00Z")).start).toBe("2026-12-13T15:00:00.000Z"); // Mon Dec 14 KST
    expect((await wallet(t, USER_B)).balance).toBe(5); // 2nd place (Drop 2 + picked up 1 + E's pickup 3 = 6), no milestone
    // forced re-settlement (and concurrent-style repeats) never pay twice
    await t.db.exec(`select public._settle_contributor_credits('kaist', '${AT}'); select public._settle_contributor_credits('kaist', '${AT}');`);
    expect((await wallet(t, USER_A)).balance).toBe(11);
    expect((await t.rows(`select count(*)::int as n from public.credit_ledger`))[0]).toEqual({ n: 4 }); // + E 3rd place
  });

  it("redeems into bonus recognitions; same request id is a no-op; balance and guests are enforced", async () => {
    const w = await redeem(t, USER_A, 5, "rd-1");
    expect([w.balance, w.bonusRemaining]).toEqual([6, 5]);
    expect((await redeem(t, USER_A, 5, "rd-1")).balance).toBe(6); // retry
    await expect(redeem(t, USER_A, 10, "rd-2")).rejects.toThrow(/insufficient_credits/);
    await expect(redeem(t, USER_A, 2, "rd-3")).rejects.toThrow(/invalid_amount/);
    await expect(redeem(t, USER_D, 1, "rd-4")).rejects.toThrow(/not_registered/);
    expect((await wallet(t, USER_D))).toMatchObject({ registered: false, balance: 0 });
    // clients can read only their own ledger rows and never write
    expect(await t.as(USER_B, () => t.rows(`select user_id from public.credit_ledger`))).toEqual([{ user_id: USER_B }]);
    await expect(t.as(USER_B, () => t.rows(`insert into public.credit_ledger (user_id, entry_key, kind, credits, label) values ('${USER_B}', 'x:1', 'rank', 50, 'free')`))).rejects.toThrow();
    await expect(t.as(USER_B, () => t.rows(`select public._settle_contributor_credits('kaist')`))).rejects.toThrow(/permission denied/);
  });

  it("spends bonus recognitions only after the daily cap, and never past the global budget", async () => {
    await t.db.exec(`update public.prototype_config set recognition_user_daily_cap = 1, recognition_min_interval_seconds = 0`);
    expect(await quota(t, USER_A)).toMatchObject({ allowed: true, bonusUsed: false, bonusRemaining: 5 });
    expect(await quota(t, USER_A)).toMatchObject({ allowed: true, bonusUsed: true, bonusRemaining: 4 });
    expect(await quota(t, USER_B)).toMatchObject({ allowed: true });
    expect(await quota(t, USER_B)).toMatchObject({ allowed: false, reason: "user_daily" }); // no bonus
    expect(await t.as(USER_A, () => t.rpc(`select public.recognition_status() as r`))).toMatchObject({ dailyUsed: 2, bonusRemaining: 4 });
    await t.db.exec(`update public.prototype_config set recognition_global_monthly_budget = 3`);
    expect(await quota(t, USER_A)).toMatchObject({ allowed: false, reason: "global_budget" });
    expect((await wallet(t, USER_A)).bonusRemaining).toBe(4); // not spent on a refused request
    await t.db.exec(`update public.prototype_config set recognition_user_daily_cap = 10, recognition_global_monthly_budget = 1000, recognition_min_interval_seconds = 6`);
  });

  it("invites: both get credits once the friend saves a first memory; one invite per new account", async () => {
    const inv = await t.as(USER_C, () => t.rpc<{ code: string; joined: number; rewardCredits: number }>(`select public.my_invite_code() as r`));
    expect(inv.code).toMatch(/^[a-z0-9]{8}$/);
    expect((await t.as(USER_C, () => t.rpc<{ code: string }>(`select public.my_invite_code() as r`))).code).toBe(inv.code); // stable
    const accept = (uid: string, code: string) => t.as(uid, () => t.rpc<{ status: string; rewarded?: boolean }>(`select public.accept_invite($1) as r`, [code]));
    expect(await accept(USER_C, inv.code)).toEqual({ status: "own_code" });
    expect(await accept(USER_F, "zzzzzzzz")).toEqual({ status: "unknown_code" });
    expect(await accept(USER_F, inv.code.toUpperCase())).toEqual({ status: "accepted", rewarded: false });
    expect(await accept(USER_F, inv.code)).toEqual({ status: "already_invited" });
    await expect(accept(USER_D, inv.code)).rejects.toThrow(/not_registered/);
    expect((await wallet(t, USER_F)).balance).toBe(0); // no memory yet
    await firstMemory(t, USER_F);
    const wf = await wallet(t, USER_F);
    expect(wf.balance).toBe(2);
    expect(wf.history[0].label).toMatch(/Welcome bonus/);
    expect((await wallet(t, USER_C)).balance).toBe(2);
    expect((await wallet(t, USER_C)).balance).toBe(2); // once
    expect(await t.as(USER_C, () => t.rpc(`select public.my_invite_code() as r`))).toMatchObject({ joined: 1, rewarded: 1 });
  });

  it("my_contributor_drops lists my own Drops with period and total points", async () => {
    await t.db.exec(`update public.pickup_facts set first_at = now() where user_id = '${USER_B}'`); // one point this week
    const mine = await t.as(USER_A, () => t.rpc<{ title: string; periodPoints: number; totalPoints: number }[]>(`select public.my_contributor_drops('kaist', 'week') as r`));
    expect(mine.map((d) => [d.title, d.periodPoints, d.totalPoints])).toEqual([["A walk", 1, 3]]);
    expect(await t.as(USER_E, () => t.rpc(`select public.my_contributor_drops('kaist', 'month') as r`))).toEqual([]);
    await expect(t.as(null, () => t.rpc(`select public.my_contributor_drops('kaist', 'week') as r`))).rejects.toThrow();
  });

  it("waitlist: public counts only, my own position, registered listeners only, bounded input", async () => {
    type W = { counts: Record<string, number>; mine: Record<string, { position: number }> };
    const join = (uid: string, product: string, note: string | null = null) =>
      t.as(uid, () => t.rpc<W>(`select public.join_waitlist($1, $2, '{"tracks": 12}'::jsonb) as r`, [product, note]));
    expect(await join(USER_A, "printed_album", "A5 please")).toMatchObject({ counts: { printed_album: 1 }, mine: { printed_album: { position: 1 } } });
    expect(await join(USER_B, "printed_album")).toMatchObject({ counts: { printed_album: 2 }, mine: { printed_album: { position: 2 } } });
    expect((await join(USER_A, "printed_album", "changed")).counts.printed_album).toBe(2); // update, not a second row
    await join(USER_B, "nfc_tag");
    const anon = await t.as(null, () => t.rpc<W>(`select public.waitlist_state() as r`));
    expect(anon).toEqual({ counts: { printed_album: 2, nfc_tag: 1 }, mine: {} });
    expect(JSON.stringify(anon)).not.toContain(USER_A);
    await expect(join(USER_D, "nfc_tag")).rejects.toThrow(/not_registered/);
    await expect(join(USER_A, "free_money")).rejects.toThrow();
    await expect(join(USER_A, "nfc_tag", "x".repeat(201))).rejects.toThrow();
    await expect(t.as(USER_A, () => t.rows(`select * from public.waitlist_entries`))).rejects.toThrow(/permission denied/);
    expect((await t.as(USER_B, () => t.rpc<W>(`select public.leave_waitlist('nfc_tag') as r`))).counts).toEqual({ printed_album: 2 });
  });
});

