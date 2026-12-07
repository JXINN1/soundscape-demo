"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BOARD_PERIODS, PERIOD_REWARDS, periodLabel, pointsToNext, resetLabel, timeLeft, UPCOMING_REWARDS,
  type BoardContributor, type BoardPeriod, type ContributorBoard, type ContributorSong, type CreditWallet,
} from "@/lib/discovery/contributors";
import { emotionLabel } from "@/lib/domain/emotions";
import { core, moodKey, type Depth } from "@/lib/mood/rules";
import { RepoError } from "@/lib/repo/types";
import { useApp } from "../AppProvider";
import { Sheet } from "../Sheet";
import { TrackList } from "../tracks/TrackList";
import { BackButton, Button, cx, Icon, Notice, Orb, SongArt, Spinner } from "../ui";
import { useField } from "./FieldData";
import { goBack } from "./scrollMemory";

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const ordinal = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;
const nameOf = (c: { displayName: string | null; contributorId: string }) => c.displayName || `listener #${c.contributorId.slice(-4)}`;

/* ---------- data ---------- */

export function useContributorBoard(period: BoardPeriod) {
  const { repo, account } = useApp();
  const field = useField();
  const [board, setBoard] = useState<ContributorBoard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!repo) return;
    setError(null);
    try {
      setBoard(await repo.contributorBoard(field.fieldKey, period));
    } catch (e) {
      setError(e instanceof RepoError ? e.message : "Couldn't load the contributor ranking.");
    }
  }, [repo, field.fieldKey, period]);
  useEffect(() => {
    setBoard((b) => (b && b.period === period ? b : null));
    void load();
  }, [load, period, account?.userId]);
  return { board, error, reload: load, setBoard };
}

/* ---------- avatar ---------- */

/** Mood avatar: the contributor's feeling as an orb, with their initial. Deeper shade for the podium. */
export function ContributorAvatar({ c, size = 40, depth = 3 }: { c: Pick<BoardContributor, "emotion" | "displayName" | "contributorId">; size?: number; depth?: Depth }) {
  const initial = (c.displayName || "·").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 1).toUpperCase() || "·";
  return (
    <span className="cb-avatar" style={{ width: size, height: size }} aria-hidden>
      <Orb emotion={c.emotion} depth={depth} size={size} />
      <span className="cb-initial" style={{ fontSize: size * 0.36 }}>{initial}</span>
    </span>
  );
}

/* ---------- Pick up page card ---------- */

/** Compact entry on the Pick up page: rank + credits → /explore/contributors (keeps the Pick up URL for Back). */
export function TopContributorsCard() {
  const { board } = useContributorBoard("week");
  const leader = board?.rows[0] ?? null;
  const me = board?.me ?? null;
  return (
    <Link href="/explore/contributors" className="cb-card" aria-label="Top Contributors — open the ranking">
      <span className="cb-card-trophy" aria-hidden><Icon name="trophy" className="h-6 w-6" /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <b className="text-[15.5px] tracking-[-0.01em]">Top Contributors</b>
          {board?.source === "preview" && <span className="cb-preview-tag">Preview</span>}
        </span>
        <span className="block truncate text-[12.5px] text-muted">Share music. Earn credits. Make an impact.</span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
          <span className="mono"><span className="text-muted">My rank</span> <b>{!board ? "…" : me?.rank ? `#${me.rank}` : "—"}</b></span>
          <span className="mono"><span className="text-muted">Credits</span> <b>{!board ? "…" : `${board.wallet.balance} C`}</b></span>
          {leader && <span className="truncate text-muted">#1 this week · {nameOf(leader)}</span>}
        </span>
      </span>
      <Icon name="chevron" className="h-5 w-5 shrink-0 text-muted" />
    </Link>
  );
}

/* ---------- page ---------- */

export function ContributorBoardPage() {
  const router = useRouter();
  const { log } = useApp();
  const [period, setPeriod] = useState<BoardPeriod>("week");
  const { board, error, setBoard } = useContributorBoard(period);
  const [detail, setDetail] = useState<BoardContributor | null>(null);

  useEffect(() => log("place_opened", { from: "contributors" }), [log]);

  // Back to the Pick up view the person came from (its URL holds search, feeling, place and list), else Pick up
  const back = () => goBack(router, "/explore/pickup");

  return (
    <div className="cb-page">
      <div className="flex items-center justify-between gap-2">
        <BackButton onClick={back} label="Pick up" />
        {board?.source === "preview" && <span className="cb-preview-tag" title="Fictional contributors shown in the Preview">Preview data · sample contributors</span>}
      </div>

      <header className="cb-hero">
        <span className="cb-hero-icon" aria-hidden><Icon name="trophy" className="h-7 w-7" /></span>
        <div>
          <h1 className="text-[30px] leading-[1.05] tracking-[-0.03em]">Top Contributors</h1>
          <p className="mt-1 text-[14px] text-muted">Share music. Earn credits. Make an impact.</p>
        </div>
      </header>

      <div className="cb-tabs" role="tablist" aria-label="Ranking period">
        {BOARD_PERIODS.map((p) => (
          <button key={p.id} type="button" role="tab" aria-selected={period === p.id} className="cb-tab" onClick={() => setPeriod(p.id)}>
            {p.label}
          </button>
        ))}
      </div>

      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : !board ? (
        <div className="py-16"><Spinner label="Loading the ranking…" /></div>
      ) : (
        <div className="cb-grid">
          <div className="grid min-w-0 content-start gap-5">
            <p className="mono flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
              <b className="text-ink">{periodLabel(period, board.start)}</b>
              <span>Resets {resetLabel(board.end)}</span>
              <span className="cb-pill">{timeLeft(board.end)}</span>
            </p>
            <Podium rows={board.rows.slice(0, 3)} period={period} onOpen={setDetail} />
            <MyRank board={board} />
            <section aria-labelledby="cb-list-h" className="grid gap-2">
              <h2 id="cb-list-h" className="cb-h2">Ranking</h2>
              {board.rows.length === 0 ? (
                <p className="empty-note">No contributions yet this {BOARD_PERIODS.find((p) => p.id === period)!.noun}. Drop a song — the first listener who picks it up puts you on the board.</p>
              ) : (
                <ol className="cb-list">
                  {board.rows.map((r) => (
                    <li key={r.contributorId}>
                      <button type="button" className={cx("cb-row", r.isMe && "is-me")} onClick={() => setDetail(r)}
                        aria-label={`${ordinal(r.rank)}: ${nameOf(r)}${r.isMe ? " (you)" : ""}, ${plural(r.points, "point")}`}>
                        <span className={cx("cb-rank mono", r.rank <= 3 && "is-top")}>{r.rank}</span>
                        <ContributorAvatar c={r} size={40} depth={r.rank <= 3 ? 4 : 3} />
                        <span className="min-w-0 flex-1 text-left">
                          <b className="block truncate text-[14.5px]">{nameOf(r)}{r.isMe && <span className="cb-you">You</span>}</b>
                          <span className="block truncate text-[12px] text-muted">{plural(r.drops, "Drop")} · {plural(r.pickupsReceived, "pickup")} · {plural(r.collectors, "collector")}</span>
                        </span>
                        <span className="text-right">
                          <b className="mono block text-[16px]">{r.points}</b>
                          <span className="mono text-[10.5px] uppercase tracking-[0.08em] text-muted">pts</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <PreviousWinners rows={board.previousWinners} period={period} />
          </div>
          <aside className="grid min-w-0 content-start gap-5">
            <Wallet board={board} onWallet={(w) => setBoard({ ...board, wallet: w })} />
            <Rewards period={period} />
            <HowItWorks />
          </aside>
        </div>
      )}

      <ContributorDetail c={detail} board={board} onClose={() => setDetail(null)} />
    </div>
  );
}

/* ---------- podium ---------- */

function Podium({ rows, period, onOpen }: { rows: BoardContributor[]; period: BoardPeriod; onOpen: (c: BoardContributor) => void }) {
  if (rows.length === 0) return null;
  // visual order: 2nd · 1st · 3rd
  const order = [rows[1], rows[0], rows[2]].filter(Boolean) as BoardContributor[];
  return (
    <section className="cb-podium" aria-label="Top three">
      {order.map((r) => {
        const tone = core(moodKey(r.emotion), r.rank === 1 ? 4 : 3);
        return (
          <button key={r.contributorId} type="button" className={cx("cb-step", `is-${r.rank}`)} style={{ ["--tone" as string]: tone }} onClick={() => onOpen(r)}
            aria-label={`${ordinal(r.rank)} place: ${nameOf(r)}, ${plural(r.points, "point")}, earns ${PERIOD_REWARDS[period][r.rank - 1]} credits`}>
            <span className="cb-step-who">
              {r.rank === 1 && <span className="cb-crown" aria-hidden><Icon name="trophy" className="h-5 w-5" /></span>}
              <ContributorAvatar c={r} size={r.rank === 1 ? 76 : 58} depth={4} />
              <b className="mt-1.5 block max-w-full truncate text-[13.5px]">{nameOf(r)}</b>
              <span className="mono text-[12px] text-muted">{r.points} pts</span>
            </span>
            <span className="cb-step-block">
              <span className="cb-step-num mono">{r.rank}</span>
              <span className="cb-step-reward mono">+{PERIOD_REWARDS[period][r.rank - 1]} C</span>
            </span>
          </button>
        );
      })}
    </section>
  );
}

/* ---------- my rank ---------- */

function MyRank({ board }: { board: ContributorBoard }) {
  const me = board.me;
  if (!me) return <Notice tone="info">Sign in to see your rank and credits.</Notice>;
  const next = pointsToNext(board.rows, me);
  const above = next ? board.rows.find((r) => r.rank === next.target) : null;
  const pct = above ? Math.max(6, Math.min(100, Math.round((me.points / Math.max(1, above.points + 1)) * 100))) : 100;
  return (
    <section className="cb-me" aria-labelledby="cb-me-h" style={{ ["--tone" as string]: core(moodKey(me.emotion), 3) }}>
      <div className="flex items-center gap-3">
        <ContributorAvatar c={me} size={48} depth={3} />
        <div className="min-w-0 flex-1">
          <h2 id="cb-me-h" className="mono text-[11px] uppercase tracking-[0.1em] text-muted">My rank</h2>
          <p className="text-[22px] font-semibold tracking-[-0.02em]">{me.rank ? `#${me.rank}` : "Not ranked yet"} <span className="text-[14px] font-normal text-muted">· {plural(me.points, "point")}</span></p>
        </div>
      </div>
      <div className="cb-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Progress to the next rank">
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="text-[13px]">
        {me.rank === 1 ? "You're leading this period — keep dropping songs people want to keep."
          : next ? <>{plural(next.gap, "more point")} to reach <b>#{next.target}</b>{next.target <= 3 ? ` and earn ${PERIOD_REWARDS[board.period][next.target - 1]} credits` : ""}.</>
          : "Drop a song — when another listener picks it up you earn your first point."}
      </p>
      <dl className="cb-stats">
        <div><dt>Drops</dt><dd>{me.drops}</dd></div>
        <div><dt>Pickups</dt><dd>{me.pickupsReceived}</dd></div>
        <div><dt>Collectors</dt><dd>{me.collectors}</dd></div>
      </dl>
    </section>
  );
}

/* ---------- wallet ---------- */

const REDEEM_OPTIONS = [
  { credits: 1, label: "1 bonus recognition" },
  { credits: 5, label: "5 bonus recognitions" },
];

function Wallet({ board, onWallet }: { board: ContributorBoard; onWallet: (w: CreditWallet) => void }) {
  const { repo, toast } = useApp();
  const w = board.wallet;
  const [busy, setBusy] = useState<number | null>(null);
  const live = w.settlement === "disabled";
  const redeem = async (credits: number, label: string) => {
    if (!repo) return;
    setBusy(credits);
    try {
      onWallet(await repo.redeemCredits(credits, label));
      toast(`Redeemed ${credits} C — preview only, nothing was applied.`);
    } catch (e) {
      toast(e instanceof RepoError ? e.message : "Couldn't redeem.");
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="cb-wallet" aria-labelledby="cb-wallet-h">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="cb-wallet-h" className="mono text-[11px] uppercase tracking-[0.1em] opacity-70">My Credits</h2>
          <p className="mt-1 text-[40px] font-semibold leading-none tracking-[-0.04em]">{w.balance}<span className="ml-1 text-[18px] opacity-70">C</span></p>
        </div>
        <span className="cb-wallet-coin" aria-hidden><Icon name="coin" className="h-7 w-7" /></span>
      </div>
      <p className="mt-2 text-[12.5px] opacity-80">1 credit = 1 bonus music recognition, on top of your daily limit.</p>
      {live ? (
        <p className="mt-3 rounded-xl bg-white/10 px-3 py-2 text-[12.5px]">
          {w.pending > 0 ? <><b>{w.pending} C pending.</b> </> : null}Credits are settled after each period closes — settlement and redemption open after the beta.
        </p>
      ) : (
        <div className="mt-3 grid gap-2" role="group" aria-label="Redeem credits">
          {REDEEM_OPTIONS.map((o) => (
            <button key={o.credits} type="button" className="cb-redeem" disabled={busy !== null || w.balance < o.credits} onClick={() => void redeem(o.credits, o.label)}>
              <span>{o.label}</span>
              <b className="mono">{busy === o.credits ? "…" : `${o.credits} C`}</b>
            </button>
          ))}
          <p className="text-[11.5px] opacity-70">Preview: redeeming is simulated — no recognition request is made and your real limits don&apos;t change.</p>
        </div>
      )}
      <h3 className="mono mt-4 text-[11px] uppercase tracking-[0.1em] opacity-70">Reward history</h3>
      {w.history.length === 0 ? (
        <p className="mt-1 text-[12.5px] opacity-80">No rewards yet — finish a period in the top three.</p>
      ) : (
        <ul className="cb-history">
          {w.history.slice(0, 8).map((h) => (
            <li key={h.id}>
              <span className="min-w-0 flex-1 truncate">{h.label}</span>
              <span className="mono opacity-70">{new Date(h.at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "Asia/Seoul" })}</span>
              <b className={cx("mono", h.credits < 0 && "opacity-70")}>{h.credits > 0 ? "+" : ""}{h.credits} C{h.kind === "pending" ? " · pending" : ""}</b>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ---------- rewards ---------- */

function Rewards({ period }: { period: BoardPeriod }) {
  return (
    <section aria-labelledby="cb-rewards-h" className="grid gap-3">
      <h2 id="cb-rewards-h" className="cb-h2">Rewards</h2>
      <table className="cb-table">
        <thead><tr><th scope="col">Rank</th>{BOARD_PERIODS.map((p) => <th key={p.id} scope="col" className={cx(period === p.id && "is-on")}>{p.label}</th>)}</tr></thead>
        <tbody>
          {[0, 1, 2].map((i) => (
            <tr key={i}>
              <th scope="row">{ordinal(i + 1)}</th>
              {BOARD_PERIODS.map((p) => <td key={p.id} className={cx("mono", period === p.id && "is-on")}>{PERIOD_REWARDS[p.id][i]} C</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="meta">Top three earn credits after each period closes (Asia/Seoul time).</p>
      <h3 className="mono mt-1 text-[11px] uppercase tracking-[0.1em] text-muted">Upcoming rewards</h3>
      <ul className="grid gap-2">
        {UPCOMING_REWARDS.map((r) => (
          <li key={r.id} className="cb-upcoming">
            <Icon name="gift" className="h-5 w-5 shrink-0" />
            <span className="min-w-0 flex-1"><b className="block text-[13.5px]">{r.title}</b><span className="text-[12px] text-muted">{r.body}</span></span>
            <span className="cb-soon">Coming soon</span>
          </li>
        ))}
      </ul>
      <p className="meta">Examples of rewards being explored — no partnership is in place yet.</p>
    </section>
  );
}

function PreviousWinners({ rows, period }: { rows: BoardContributor[]; period: BoardPeriod }) {
  const noun = BOARD_PERIODS.find((p) => p.id === period)!.noun;
  return (
    <section aria-labelledby="cb-prev-h" className="grid gap-2">
      <h2 id="cb-prev-h" className="cb-h2">Last {noun}&apos;s winners</h2>
      {rows.length === 0 ? (
        <p className="meta">{period === "year" ? "This is the beta's first year — the first yearly winners are named when it closes." : `No winners last ${noun}.`}</p>
      ) : (
        <ol className="flex flex-wrap gap-2">
          {rows.map((r) => (
            <li key={r.contributorId} className="cb-prev">
              <ContributorAvatar c={r} size={28} depth={4} />
              <span className="mono text-[12px] text-muted">{ordinal(r.rank)}</span>
              <b className="max-w-[9rem] truncate text-[13px]">{nameOf(r)}</b>
              <span className="mono text-[12px] text-muted">{r.points} pts · +{PERIOD_REWARDS[period][r.rank - 1]} C</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function HowItWorks() {
  return (
    <details className="cb-how">
      <summary>How points work</summary>
      <ul>
        <li><b>1 point</b> each time another registered listener picks up one of your Drops (once per listener per Drop).</li>
        <li>Your own pickups, picking up the same Drop again, guest sessions and Soundscape Picks don&apos;t count.</li>
        <li>Weeks start Monday 00:00; months and years follow the calendar — all in Asia/Seoul time.</li>
        <li>Points rank you; <b>credits</b> are rewards you can spend. They&apos;re separate.</li>
        <li>Ties: more different collectors first, then whoever got there first.</li>
      </ul>
    </details>
  );
}

/* ---------- details ---------- */

function ContributorDetail({ c, board, onClose }: { c: BoardContributor | null; board: ContributorBoard | null; onClose: () => void }) {
  const field = useField();
  const liveSongs = useMemo(() => (c && board?.source === "live" ? field.entries.filter((e) => e.drop.contributorId === c.contributorId) : []), [c, board, field.entries]);
  const previewSongs: ContributorSong[] = (c && board?.songs?.[c.contributorId]) || [];
  return (
    <Sheet open={!!c} onClose={onClose} label={c ? `${nameOf(c)} — contributor` : "Contributor"}>
      {c && (
        <div className="grid gap-4">
          <div className="flex items-center gap-3">
            <ContributorAvatar c={c} size={64} depth={4} />
            <div className="min-w-0">
              <p className="mono text-[11px] uppercase tracking-[0.1em] text-muted">{ordinal(c.rank)} · {board ? periodLabel(board.period, board.start) : ""}</p>
              <h2 className="truncate text-[22px]">{nameOf(c)}{c.isMe && <span className="cb-you">You</span>}</h2>
              <p className="text-[13px] text-muted">{c.emotion ? `Mostly ${emotionLabel(c.emotion)}` : "Mixed feelings"} · #{c.contributorId.slice(-4)}</p>
            </div>
          </div>
          <dl className="cb-stats is-4">
            <div><dt>Points</dt><dd>{c.points}</dd></div>
            <div><dt>Drops</dt><dd>{c.drops}</dd></div>
            <div><dt>Pickups</dt><dd>{c.pickupsReceived}</dd></div>
            <div><dt>Collectors</dt><dd>{c.collectors}</dd></div>
          </dl>
          <section className="grid gap-2" aria-labelledby="cb-songs-h">
            <h3 id="cb-songs-h" className="cb-h2">Publicly shared songs</h3>
            {board?.source === "live" ? (
              <TrackList entries={liveSongs} label={`Songs shared by ${nameOf(c)}`} from="contributor_detail"
                empty={<p className="meta">Their public Drops aren&apos;t on the map right now.</p>} />
            ) : previewSongs.length ? (
              <ul className="grid gap-1.5">
                {previewSongs.map((s) => (
                  <li key={`${s.title}|${s.artist}`} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
                    <SongArt track={{ title: s.title, artist: s.artist, artworkUrl: null }} emotion={s.emotion} size={40} />
                    <span className="min-w-0 flex-1"><b className="block truncate text-[14px]">{s.title}</b><span className="block truncate text-[12px] text-muted">{s.artist} · {s.emotion ? emotionLabel(s.emotion) : "No feeling"} · {s.place}</span></span>
                  </li>
                ))}
                <li className="meta">Preview: sample songs of a sample contributor.</li>
              </ul>
            ) : (
              <p className="meta">No public songs.</p>
            )}
          </section>
          <Button variant="ghost" onClick={onClose}>Close</Button>
        </div>
      )}
    </Sheet>
  );
}
