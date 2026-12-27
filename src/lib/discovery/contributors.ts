/**
 * Contributor ranking & credit rewards.
 *
 * Contribution Points (rank) and Credits (spendable) are separate:
 *  - 1 Contribution Point = one valid pickup of a listener's community Drop by ANOTHER registered listener:
 *    one per (collector, Drop) — self-pickups, repeat collection of the same Drop (other songs of it, re-saves),
 *    guest sessions and curated starter songs never count. Computed from pickup_facts; contributors are shown by
 *    their opaque public handle and their latest public alias.
 *  - Periods are calendar weeks (Mon–Sun), months and years in Asia/Seoul time.
 *  - After a period closes, the top three earn Credits (table below); every listener also earns weekly milestone
 *    credits (3 points → +1, 10 points → +2). Invites: +2 each once a friend saves a first memory.
 *    1 Credit = 1 bonus music recognition, spent only after the listener's own daily/monthly cap (never past the
 *    beta's global budget). Live: settled automatically by my_credit_wallet (migration 0008), redeemed for real.
 *
 * The Preview (demo mode) shows a preset leaderboard — fictional contributors, clearly labelled — like the
 * starter songs preset the map, and simulates sample listeners picking up your own Drops so the loop can be tried.
 * It never touches Supabase, real metrics or recognition balances.
 */
import type { Emotion } from "@/lib/domain/types";

export type BoardPeriod = "week" | "month" | "year";
export const BOARD_PERIODS: { id: BoardPeriod; label: string; noun: string }[] = [
  { id: "week", label: "Weekly", noun: "week" },
  { id: "month", label: "Monthly", noun: "month" },
  { id: "year", label: "Yearly", noun: "year" },
];

/** Credits for 1st / 2nd / 3rd when a period closes. */
export const PERIOD_REWARDS: Record<BoardPeriod, [number, number, number]> = {
  week: [10, 5, 3],
  month: [30, 20, 10],
  year: [100, 60, 30],
};

export interface BoardContributor {
  rank: number;
  contributorId: string;
  displayName: string | null;
  /** contribution points in the period */
  points: number;
  /** Drops the contributor published in the period */
  drops: number;
  /** listeners who picked up one of their Drops, counted once per listener per Drop (+3 each) */
  pickupsReceived: number;
  /** songs they picked up themselves in the period (+1 each); live lines from 0010 and the Preview's own line */
  picked?: number;
  /** different listeners who picked up their Drops in the period */
  collectors: number;
  /** most common feeling of their public Drops — drives the mood avatar */
  emotion: Emotion | null;
  isMe?: boolean;
  /** Soundscape Crew pacer (fixed numbers, labelled, never rewarded) */
  crew?: boolean;
  /** place among real listeners only — decides credits when Crew is on the board */
  rewardRank?: number | null;
}

/** Weekly milestone credits for everyone (cumulative): reach the points, earn the credits when the week closes. */
export const WEEKLY_MILESTONES: { points: number; credits: number }[] = [
  { points: 10, credits: 1 },
  { points: 30, credits: 2 },
];
/** Activity points (migration 0009): what each real action is worth on the board. */
export const POINTS = { drop: 2, pickup: 1, pickedUp: 3 } as const;
/** Credits each side gets when an invited friend saves their first memory. */
export const INVITE_REWARD = 2;
export const REDEEM_AMOUNTS = [1, 3, 5, 10] as const;

export interface RewardEntry {
  id: string;
  at: string;
  kind: "earned" | "pending" | "redeemed";
  /** where it came from (live ledger) */
  source?: "rank" | "milestone" | "invite" | "redeem";
  credits: number;
  label: string;
}

export interface CreditWallet {
  balance: number;
  /** earned but not settled yet (e.g. this week's milestones, shown at reset) */
  pending: number;
  /** live = settled + redeemable for real · preview = simulated in this browser · paused = settlement switched off · guest = sign in to earn */
  settlement: "live" | "preview" | "paused" | "guest";
  history: RewardEntry[];
  /** bonus recognitions redeemed and not used yet */
  bonusRemaining: number;
}

/** One of my own community Drops with the points it earned. */
export interface DropPerformance {
  dropId: string;
  title: string;
  placeName: string;
  emotion: Emotion | null;
  createdAt: string;
  status: "published" | "withdrawn";
  periodPoints: number;
  totalPoints: number;
  /** preview: points come from simulated sample listeners */
  simulated?: boolean;
}

export interface InviteInfo {
  code: string;
  /** friends who joined with the code / of whom rewarded (saved a first memory) */
  joined: number;
  rewarded: number;
  rewardCredits: number;
  maxRewarded: number;
  source: "live" | "preview";
}
export type InviteAcceptStatus = "accepted" | "unknown_code" | "own_code" | "already_invited" | "not_new";

/** Milestone progress for a week's points: credits secured so far and the next step. */
export function milestoneProgress(points: number) {
  const reached = WEEKLY_MILESTONES.filter((m) => points >= m.points);
  const next = WEEKLY_MILESTONES.find((m) => points < m.points) ?? null;
  return { earned: reached.reduce((n, m) => n + m.credits, 0), next, gap: next ? next.points - points : 0 };
}

export interface ContributorSong {
  title: string;
  artist: string;
  emotion: Emotion | null;
  place: string;
}

export interface ContributorBoard {
  source: "live" | "preview";
  /** live board with the labelled Soundscape Crew pacers merged in */
  crewIncluded?: boolean;
  /** preview: some of the listener's points come from simulated sample listeners */
  simulated?: boolean;
  period: BoardPeriod;
  start: string;
  end: string;
  rows: BoardContributor[];
  /** the signed-in listener's line (also when not ranked: rank null) */
  me: (Omit<BoardContributor, "rank"> & { rank: number | null }) | null;
  previousWinners: BoardContributor[];
  wallet: CreditWallet;
  /** preview only: the fictional contributors' public songs (live uses the field's own Drops) */
  songs?: Record<string, ContributorSong[]>;
}

/* ---------- periods (Asia/Seoul, UTC+9, no DST) ---------- */

const KST = 9 * 3600_000;

/** [start, end) of the calendar week (Mon), month or year containing `at`, in Asia/Seoul. ISO strings (UTC). */
export function periodBounds(period: BoardPeriod, at: Date = new Date()): { start: string; end: string } {
  const k = new Date(at.getTime() + KST); // wall clock in Seoul, read with getUTC*
  let s: Date;
  let e: Date;
  if (period === "week") {
    const dow = (k.getUTCDay() + 6) % 7; // Monday = 0
    s = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate() - dow));
    e = new Date(s.getTime() + 7 * 86400_000);
  } else if (period === "month") {
    s = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), 1));
    e = new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth() + 1, 1));
  } else {
    s = new Date(Date.UTC(k.getUTCFullYear(), 0, 1));
    e = new Date(Date.UTC(k.getUTCFullYear() + 1, 0, 1));
  }
  return { start: new Date(s.getTime() - KST).toISOString(), end: new Date(e.getTime() - KST).toISOString() };
}

/** The period before the one containing `at`. */
export function previousPeriod(period: BoardPeriod, at: Date = new Date()) {
  return periodBounds(period, new Date(Date.parse(periodBounds(period, at).start) - 1000));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const seoul = (iso: string) => new Date(Date.parse(iso) + KST);

/** "Dec 7 – 13", "December 2026", "2026" (Seoul calendar). */
export function periodLabel(period: BoardPeriod, startIso: string): string {
  const s = seoul(startIso);
  if (period === "week") {
    const e = new Date(s.getTime() + 6 * 86400_000);
    const a = `${MONTHS[s.getUTCMonth()]} ${s.getUTCDate()}`;
    return s.getUTCMonth() === e.getUTCMonth() ? `${a} – ${e.getUTCDate()}` : `${a} – ${MONTHS[e.getUTCMonth()]} ${e.getUTCDate()}`;
  }
  if (period === "month") return `${s.toLocaleString("en-US", { month: "long", timeZone: "UTC" })} ${s.getUTCFullYear()}`;
  return String(s.getUTCFullYear());
}

/** "Resets Mon, Dec 14 · 00:00 KST" */
export function resetLabel(endIso: string): string {
  const e = seoul(endIso);
  const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][e.getUTCDay()];
  return `${day}, ${MONTHS[e.getUTCMonth()]} ${e.getUTCDate()} · 00:00 KST`;
}

/** Whole days and hours left until `endIso`. */
export function timeLeft(endIso: string, now: Date = new Date()): string {
  const ms = Math.max(0, Date.parse(endIso) - now.getTime());
  const d = Math.floor(ms / 86400_000);
  const h = Math.floor((ms % 86400_000) / 3600_000);
  return d > 0 ? `${d}d ${h}h left` : `${h}h left`;
}

/** Points still needed to pass the listener ranked just above (null for #1 or when the board is empty). */
export function pointsToNext(rows: BoardContributor[], me: { rank: number | null; points: number } | null): { gap: number; target: number } | null {
  if (!me) return null;
  if (me.rank === 1) return null;
  const above = me.rank ? rows.find((r) => r.rank === me.rank! - 1) : rows[Math.min(2, rows.length - 1)];
  if (!above) return me.rank ? null : { gap: 1, target: 1 };
  return { gap: Math.max(1, above.points - me.points + 1), target: above.rank };
}

/** Credits a row would earn at reset: never for Crew; otherwise by its place among real listeners. */
export function rewardFor(r: Pick<BoardContributor, "crew" | "rewardRank" | "rank">, period: BoardPeriod): number | null {
  if (r.crew) return null;
  const rr = r.rewardRank ?? r.rank;
  return rr && rr <= 3 ? PERIOD_REWARDS[period][rr - 1] : null;
}

/* ---------- Soundscape Crew (live): fixed, labelled pacers on the real board ---------- */

/** On by default in live mode; NEXT_PUBLIC_RANKING_CREW=0 shows real listeners only. */
export const CREW_ENABLED = process.env.NEXT_PUBLIC_RANKING_CREW !== "0";

/** The starter entries' fixed numbers for a period. */
export function crewRows(period: BoardPeriod): BoardContributor[] {
  return PREVIEW_TABLES[period]
    .filter(([i]) => i >= 0)
    .map(([i, points, drops, pickupsReceived, collectors]) => {
      const f = PREVIEW_CONTRIBUTORS[i];
      return { rank: 0, contributorId: f.id, displayName: f.alias, points, drops, pickupsReceived, collectors, emotion: f.emotion, crew: true, rewardRank: null };
    });
}

export const crewSongs = (): Record<string, ContributorSong[]> => Object.fromEntries(PREVIEW_CONTRIBUTORS.map((f) => [f.id, f.songs]));

/**
 * Real listeners ranked among the Crew by points. A listener passes a Crew member only by beating their points
 * (ties stay with the Crew), then collectors decide; credits use the place among real listeners only.
 */
export function mergeCrew<M extends { contributorId: string; points: number; rank: number | null }>(
  period: BoardPeriod, real: BoardContributor[], me: M | null,
): { rows: BoardContributor[]; me: (M & { rewardRank: number | null }) | null } {
  const listeners = real.map((r, k) => ({ ...r, crew: false, rewardRank: k + 1, isMe: !!me && r.contributorId === me.contributorId, order: k }));
  const crew = crewRows(period).map((r, k) => ({ ...r, order: -100 + k }));
  const all = [...crew, ...listeners].sort((a, b) => b.points - a.points || Number(!!b.crew) - Number(!!a.crew) || b.collectors - a.collectors || a.order - b.order);
  const rows = all.map(({ order: _o, ...r }, k) => ({ ...r, rank: k + 1 }));
  const mine = me ? rows.find((r) => r.isMe) : undefined;
  return { rows, me: me ? { ...me, rank: mine ? mine.rank : null, rewardRank: mine?.rewardRank ?? null } : null };
}

/** Board names: 1–24 characters, spaces collapsed; starter names are kept for the starter entries. */
export const BOARD_NAME_MAX = 24;
export function boardNameProblem(raw: string): string | null {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) return null;
  if (name.length > BOARD_NAME_MAX) return `Up to ${BOARD_NAME_MAX} characters.`;
  if (PREVIEW_CONTRIBUTORS.some((f) => f.alias.toLowerCase() === name.toLowerCase())) return "That name is already on the board.";
  return null;
}

/* ---------- Preview (demo mode): preset leaderboard ---------- */

interface Fixture {
  id: string;
  alias: string;
  emotion: Emotion;
  songs: ContributorSong[];
}

/** 12 fictional contributors (aliases, feelings and the public songs they "dropped"). */
export const PREVIEW_CONTRIBUTORS: Fixture[] = [
  { id: "cpv01duckpd", alias: "duckpond.diaries", emotion: "nostalgic", songs: [
    { title: "Spring Day", artist: "BTS", emotion: "nostalgic", place: "Duck Pond" },
    { title: "Rewrite The Stars", artist: "Zac Efron, Zendaya", emotion: "romantic", place: "Duck Pond" },
    { title: "Through the Night", artist: "IU", emotion: "nostalgic", place: "Academic Cultural Complex (E9)" }] },
  { id: "cpv02owle9x", alias: "nightowl_e9", emotion: "calm", songs: [
    { title: "Weightless", artist: "Marconi Union", emotion: "calm", place: "Academic Cultural Complex (E9)" },
    { title: "Holocene", artist: "Bon Iver", emotion: "calm", place: "Academic Cultural Complex (E9)" }] },
  { id: "cpv03lofilb", alias: "lofi.labrat", emotion: "sad", songs: [
    { title: "Liability", artist: "Lorde", emotion: "sad", place: "Auditorium (E15)" },
    { title: "Someone Like You", artist: "Adele", emotion: "sad", place: "Chang Young Shin Student Center (N13-1)" }] },
  { id: "cpv04sunsw9", alias: "sunset.w9", emotion: "romantic", songs: [
    { title: "Golden Hour", artist: "JVKE", emotion: "romantic", place: "Outdoor Theater (W9)" },
    { title: "Sunset Lover", artist: "Petit Biscuit", emotion: "happy", place: "Outdoor Theater (W9)" }] },
  { id: "cpv05junrun", alias: "jun.runs.e17", emotion: "excited", songs: [
    { title: "Can't Hold Us", artist: "Macklemore & Ryan Lewis", emotion: "excited", place: "East Stadium (E17)" },
    { title: "Mr. Brightside", artist: "The Killers", emotion: "excited", place: "East Stadium (E17)" }] },
  { id: "cpv06cafew2", alias: "cafe_w2_regular", emotion: "happy", songs: [
    { title: "Sunday Morning", artist: "Maroon 5", emotion: "happy", place: "International Center cafés (W2-1)" },
    { title: "Banana Pancakes", artist: "Jack Johnson", emotion: "calm", place: "International Center cafés (W2-1)" }] },
  { id: "cpv07rainyn", alias: "rainy.n13", emotion: "sad", songs: [
    { title: "Rain", artist: "Taeyeon", emotion: "sad", place: "Chang Young Shin Student Center (N13-1)" }] },
  { id: "cpv08yunabt", alias: "yuna.beats", emotion: "excited", songs: [
    { title: "Hype Boy", artist: "NewJeans", emotion: "excited", place: "Main Gate (E1)" },
    { title: "Super Shy", artist: "NewJeans", emotion: "happy", place: "East Gate (N0)" }] },
  { id: "cpv09gatee1", alias: "gate.e1.walker", emotion: "calm", songs: [
    { title: "River Flows In You", artist: "Yiruma", emotion: "calm", place: "Main Gate (E1)" }] },
  { id: "cpv10midtrm", alias: "midterm.survivor", emotion: "anger", songs: [
    { title: "Numb", artist: "Linkin Park", emotion: "anger", place: "Auditorium (E15)" },
    { title: "Believer", artist: "Imagine Dragons", emotion: "anger", place: "Lyu Keun Chul Sports Complex (N3)" }] },
  { id: "cpv11seoysn", alias: "seoyeon.sings", emotion: "romantic", songs: [
    { title: "Love Poem", artist: "IU", emotion: "romantic", place: "Duck Pond" }] },
  { id: "cpv12n3cool", alias: "n3.cooldown", emotion: "happy", songs: [
    { title: "Good Days", artist: "SZA", emotion: "happy", place: "Lyu Keun Chul Sports Complex (N3)" }] },
];

/** the Preview's own listener ("You") */
export const PREVIEW_ME_ID = "cpvYOU00000";

/**
 * Per period: [contributor index (-1 = You), points, drops, pickups received, collectors] in rank order.
 * Numbers are modest and consistent (points ≤ pickups received; collectors ≤ points), and the order differs
 * between weeks, months and the year.
 */
const PREVIEW_TABLES: Record<BoardPeriod, [number, number, number, number, number][]> = {
  week: [
    [3, 9, 3, 11, 7], [0, 7, 2, 8, 6], [4, 6, 3, 6, 5], [1, 5, 2, 6, 5], [7, 4, 2, 5, 4], [2, 4, 1, 4, 4],
    [-1, 3, 1, 0, 0], [5, 3, 2, 3, 3], [9, 2, 1, 2, 2], [6, 2, 1, 2, 2], [10, 1, 1, 1, 1], [8, 1, 1, 1, 1], [11, 1, 1, 1, 1],
  ],
  month: [
    [0, 28, 7, 33, 19], [1, 24, 6, 27, 17], [3, 19, 6, 23, 14], [2, 17, 5, 19, 13], [4, 15, 5, 17, 11], [5, 12, 4, 14, 10],
    [7, 11, 4, 12, 9], [6, 9, 3, 10, 8], [-1, 8, 2, 1, 1], [9, 7, 3, 7, 6], [8, 5, 2, 5, 5], [11, 4, 2, 4, 4], [10, 2, 1, 2, 2],
  ],
  year: [
    [1, 74, 19, 86, 41], [0, 66, 17, 79, 38], [2, 58, 16, 64, 33], [5, 51, 14, 57, 30], [3, 44, 13, 50, 27], [4, 39, 12, 43, 24],
    [7, 33, 10, 36, 21], [6, 27, 9, 30, 18], [9, 21, 8, 23, 15], [8, 18, 7, 19, 13], [-1, 14, 3, 2, 2], [11, 11, 5, 12, 9], [10, 6, 3, 6, 5],
  ],
};

/** previous period's top three: contributor indexes and points */
const PREVIEW_PREVIOUS: Record<BoardPeriod, [number, number][]> = {
  week: [[1, 8], [3, 6], [0, 5]],
  month: [[1, 31], [0, 26], [2, 20]],
  year: [], // the beta's first year: no earlier year to show
};

/** The listener's own additions in the Preview: simulated sample listeners picking up their Drops. */
export interface PreviewBoost { points: number; drops: number; pickupsReceived: number; collectors: number; picked?: number }
const NO_BOOST: PreviewBoost = { points: 0, drops: 0, pickupsReceived: 0, collectors: 0, picked: 0 };

export function previewRows(period: BoardPeriod, myName: string, boost: PreviewBoost = NO_BOOST): BoardContributor[] {
  const rows = PREVIEW_TABLES[period].map(([i, points, drops, pickupsReceived, collectors], idx) => {
    const f = i >= 0 ? PREVIEW_CONTRIBUTORS[i] : null;
    return {
      rank: 0,
      contributorId: f ? f.id : PREVIEW_ME_ID,
      displayName: f ? f.alias : myName,
      points: f ? points : points + boost.points,
      drops: f ? drops : drops + boost.drops,
      pickupsReceived: f ? pickupsReceived : pickupsReceived + boost.pickupsReceived,
      collectors: f ? collectors : collectors + boost.collectors,
      // your own starting line follows the points rule: Drops ×2 + songs picked up ×1 + received ×3
      ...(f ? {} : { picked: points - drops * 2 - pickupsReceived * 3 + (boost.picked ?? 0) }),
      emotion: f ? f.emotion : ("calm" as const),
      isMe: !f,
      // ties keep the preset order; once the listener's own points move them, they reached it last
      order: !f && boost.points > 0 ? Number.MAX_SAFE_INTEGER : idx,
    };
  });
  // ties: the preset order (as on the live board, where ties stay with the starter entry)
  rows.sort((a, b) => b.points - a.points || a.order - b.order);
  return rows.map(({ order: _o, ...r }, k) => ({ ...r, rank: k + 1 }));
}

export function previewPrevious(period: BoardPeriod): BoardContributor[] {
  return PREVIEW_PREVIOUS[period].map(([i, points], r) => {
    const f = PREVIEW_CONTRIBUTORS[i];
    return { rank: r + 1, contributorId: f.id, displayName: f.alias, points, drops: 0, pickupsReceived: points, collectors: 0, emotion: f.emotion };
  });
}

/**
 * The Preview listener's starting wallet: 28 C earned in earlier periods − 3 C redeemed = 25 C. Dates are relative
 * to `now` so the history always reads as recent.
 */
export function previewWalletStart(now: Date = new Date()): CreditWallet {
  const wk = (n: number) => periodBounds("week", new Date(now.getTime() - n * 7 * 86400_000)).start;
  const mo = (n: number) => {
    const s = seoul(periodBounds("month", now).start);
    return new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() - n, 1) - KST).toISOString();
  };
  const endOf = (p: BoardPeriod, start: string) => periodBounds(p, new Date(Date.parse(start) + 3600_000)).end;
  const history: RewardEntry[] = [
    { id: "pv-r3", at: new Date(Date.parse(endOf("week", wk(2))) + 5 * 3600_000).toISOString(), kind: "redeemed", credits: -3, label: "3 bonus recognitions" },
    { id: "pv-e4", at: endOf("week", wk(3)), kind: "earned", credits: 3, label: `Weekly · 3rd place · ${periodLabel("week", wk(3))}` },
    { id: "pv-e3", at: endOf("month", mo(2)), kind: "earned", credits: 10, label: `Monthly · 3rd place · ${periodLabel("month", mo(2))}` },
    { id: "pv-e2", at: endOf("week", wk(6)), kind: "earned", credits: 5, label: `Weekly · 2nd place · ${periodLabel("week", wk(6))}` },
    { id: "pv-e1", at: endOf("week", wk(9)), kind: "earned", credits: 10, label: `Weekly · 1st place · ${periodLabel("week", wk(9))}` },
  ];
  return { balance: 25, pending: 0, settlement: "preview", history, bonusRemaining: 0 };
}

export function previewBoard(period: BoardPeriod, myName: string, wallet: CreditWallet, now: Date = new Date(), boost: PreviewBoost = NO_BOOST): ContributorBoard {
  const { start, end } = periodBounds(period, now);
  const rows = previewRows(period, myName, boost);
  const meRow = rows.find((r) => r.isMe)!;
  return {
    source: "preview",
    period, start, end, rows,
    me: { ...meRow },
    previousWinners: previewPrevious(period),
    wallet,
    songs: Object.fromEntries([
      ...PREVIEW_CONTRIBUTORS.map((f) => [f.id, f.songs] as const),
      [PREVIEW_ME_ID, [{ title: "Weightless", artist: "Marconi Union", emotion: "calm", place: "Duck Pond" } as ContributorSong]],
    ]),
  };
}

/** Example future rewards — not real partnerships. */
export const UPCOMING_REWARDS: { id: string; title: string; body: string; cost: string }[] = [
  { id: "music", title: "Music platform benefit", body: "A streaming trial or playlist feature for top contributors.", cost: "Coming soon" },
  { id: "concert", title: "Concert tickets", body: "A draw for campus and local live shows.", cost: "Coming soon" },
  { id: "festival", title: "Festival discounts", body: "Discount codes for music festivals.", cost: "Coming soon" },
];
