"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { albumMix, canvasToBlob, renderFrame } from "@/lib/mood/album";
import { LABELS } from "@/lib/mood/renderer";
import { core, type MoodKey, type ThemeName } from "@/lib/mood/rules";
import { downloadBlob, shareImage } from "@/lib/share";
import { computeWrapped, memoriesOfYear, MONTH_LONG, MONTH_SHORT, WRAPPED_MIN_MEMORIES, type WrappedCommunity, type WrappedStats } from "@/lib/wrapped";
import { KAIST_FIELD } from "@/lib/fields/kaist";
import { useApp } from "../AppProvider";
import { Button, ButtonLink, cx, Icon, Spinner } from "../ui";

const pl = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const tone = (k: MoodKey | null | undefined, d: 1 | 2 | 3 | 4 = 3) => core(k ?? "unspecified", d);

/** Community numbers for the year: real in live mode; in the Preview only the listener's own (simulated) Drops. */
function useCommunity(year: number): WrappedCommunity | null | undefined {
  const { repo, account } = useApp();
  const fieldKey = KAIST_FIELD.key;
  const [c, setC] = useState<WrappedCommunity | null | undefined>(undefined);
  useEffect(() => {
    if (!repo) return;
    let live = true;
    Promise.all([repo.contributorBoard(fieldKey, "year"), repo.myContributorDrops(fieldKey, "year")])
      .then(([board, drops]) => {
        if (!live) return;
        const mine = drops.filter((d) => new Date(d.createdAt).getFullYear() === year);
        if (board.source === "live") {
          setC({ drops: mine.length, points: board.me?.points ?? 0, rank: board.me?.rank ?? null, credits: board.wallet.balance });
        } else {
          setC({ drops: mine.length, points: drops.reduce((n, d) => n + d.periodPoints, 0), rank: null, credits: board.wallet.balance });
        }
      })
      .catch(() => live && setC(null));
    return () => {
      live = false;
    };
  }, [repo, fieldKey, year, account?.userId]);
  return c;
}

export function WrappedStory({ year }: { year: number }) {
  const { data, dataLoading, theme: appTheme, log, toast } = useApp();
  const all = useMemo(() => data?.soundmarks ?? [], [data]);
  const stats = useMemo(() => computeWrapped(all, year), [all, year]);
  const community = useCommunity(year);
  const [i, setI] = useState(0);
  const [cardUrl, setCardUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<"share" | "save" | null>(null);
  const cardBlob = useRef<Blob | null>(null);
  const theme: ThemeName = appTheme === "night" ? "night" : "day";

  // the shareable year card (rendered once the numbers are in)
  useEffect(() => {
    if (stats.memories < WRAPPED_MIN_MEMORIES || community === undefined) return;
    let live = true;
    const ms = memoriesOfYear(all, year);
    renderFrame("card", {
      title: `My ${year}`, range: String(year), songs: stats.songs, places: stats.places, mix: albumMix(ms),
      wrapped: {
        year, persona: stats.persona.title, memories: stats.memories, songs: stats.songs, places: stats.places,
        topFeeling: stats.topFeeling, topSong: stats.topSong ? { title: stats.topSong.title, artist: stats.topSong.artist } : null,
        topPlace: stats.topPlace?.name ?? null, months: stats.months.map((m) => ({ count: m.count, key: m.key })),
        community: community ? { drops: community.drops, points: community.points, rank: community.rank } : null,
      },
    }, theme)
      .then((cv) => canvasToBlob(cv, "image/png"))
      .then((b) => {
        if (!live) return;
        cardBlob.current = b;
        setCardUrl((u) => {
          if (u) URL.revokeObjectURL(u);
          return URL.createObjectURL(b);
        });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [all, year, stats, community, theme]);

  const slides = useMemo(() => buildSlides(stats, community), [stats, community]);
  const n = slides.length;
  const go = useCallback((d: number) => setI((x) => Math.max(0, Math.min(n - 1, x + d))), [n]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [go]);

  if (dataLoading && !data) return <div className="py-20"><Spinner label="Gathering your year…" /></div>;
  if (stats.memories < WRAPPED_MIN_MEMORIES) {
    return (
      <div className="wr-empty">
        <Icon name="sparkle" className="h-8 w-8" />
        <h1 className="text-[28px] tracking-[-0.03em]">Your {year} Wrapped is almost ready</h1>
        <p className="text-muted">It needs at least {WRAPPED_MIN_MEMORIES} memories from {year} — you have {stats.memories}. Capture a few songs where they happen and come back.</p>
        <ButtonLink href="/capture">Capture a song</ButtonLink>
      </div>
    );
  }

  const share = async () => {
    if (!cardBlob.current) return;
    setBusy("share");
    const r = await shareImage(cardBlob.current, `Soundscape_Wrapped_${year}.png`, { title: `My ${year} in Soundscape`, text: `${stats.persona.title} — my ${year} in songs, places and feelings.` });
    setBusy(null);
    log("album_exported", { format: "wrapped_share", outcome: r, memories: stats.memories });
    if (r === "downloaded") toast("Saved the image — post it from your photos.");
  };
  const save = () => {
    if (!cardBlob.current) return;
    setBusy("save");
    downloadBlob(cardBlob.current, `Soundscape_Wrapped_${year}_${theme}.png`);
    log("album_exported", { format: "wrapped_png", memories: stats.memories });
    setBusy(null);
  };

  const s = slides[i];
  return (
    <div className="wr-wrap">
      <div className="wr-stage">
        <section className="wr-story" style={s.style} aria-roledescription="story" aria-label={`Soundscape Wrapped ${year}`}>
          <div className="wr-progress" aria-hidden>
            {slides.map((x, k) => <span key={x.id} className={cx(k < i && "is-done", k === i && "is-on")} />)}
          </div>
          <div className="wr-slide" key={s.id} role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${n}: ${s.label}`}>
            {s.body}
            {s.id === "persona" && (
              <div className="wr-share">
                {cardUrl ? <img src={cardUrl} alt={`Wrapped ${year} share card`} className="wr-card" /> : <div className="wr-card is-loading"><Spinner label="Drawing your card…" /></div>}
                <div className="grid gap-2">
                  <Button onClick={() => void share()} disabled={!cardUrl || busy !== null}><Icon name="share" className="h-4 w-4" /> {busy === "share" ? "Opening…" : "Share my Wrapped"}</Button>
                  <Button variant="secondary" onClick={save} disabled={!cardUrl || busy !== null}><Icon name="download" className="h-4 w-4" /> Save image</Button>
                  <PrintYear year={year} memories={stats.memories} />
                </div>
              </div>
            )}
          </div>
          <button type="button" className="wr-tap is-prev" onClick={() => go(-1)} aria-label="Previous" disabled={i === 0} />
          <button type="button" className="wr-tap is-next" onClick={() => go(1)} aria-label="Next" disabled={i === n - 1} />
        </section>
        <div className="wr-nav">
          <Button variant="ghost" small onClick={() => go(-1)} disabled={i === 0}><Icon name="back" className="h-4 w-4" /> Back</Button>
          <span className="mono text-[12px] text-muted" aria-live="polite">{i + 1} / {n}</span>
          {i < n - 1 ? <Button small onClick={() => go(1)}>Next <Icon name="arrow" className="h-4 w-4" /></Button> : <Button small variant="secondary" onClick={() => setI(0)}>Replay</Button>}
        </div>
      </div>
    </div>
  );
}

interface Slide { id: string; label: string; style: CSSProperties; body: ReactNode }

function bg(a: MoodKey | null | undefined, b: MoodKey | null | undefined): CSSProperties {
  return { ["--w1" as string]: tone(a, 3), ["--w2" as string]: tone(b ?? a, 2), ["--w3" as string]: tone(a, 1) };
}

function buildSlides(s: WrappedStats, c: WrappedCommunity | null | undefined): Slide[] {
  const k1 = s.feelings[0]?.key ?? "unspecified";
  const k2 = s.feelings[1]?.key ?? k1;
  const out: Slide[] = [
    {
      id: "intro", label: "Your year", style: bg(k1, k2),
      body: (
        <>
          <p className="wr-eyebrow">Soundscape Wrapped</p>
          <h1 className="wr-huge">Your<br />{s.year}</h1>
          <p className="wr-lead">{pl(s.memories, "moment")} kept. {pl(s.songs, "song")}. {pl(s.places, "place")}. {pl(s.days, "day")} with music worth remembering.</p>
        </>
      ),
    },
    {
      id: "feelings", label: "Feelings", style: bg(k1, k2),
      body: s.topFeeling ? (
        <>
          <p className="wr-eyebrow">How it felt</p>
          <h2 className="wr-big">Mostly<br />{LABELS[s.topFeeling.key]}</h2>
          <p className="wr-lead">{Math.round(s.topFeeling.share * 100)}% of the moments you tagged felt {LABELS[s.topFeeling.key].toLowerCase()}.</p>
          <div className="wr-bar" role="img" aria-label={s.feelings.map((f) => `${LABELS[f.key]} ${Math.round(f.share * 100)}%`).join(", ")}>
            {s.feelings.map((f) => <span key={f.key} style={{ flexGrow: f.count, background: tone(f.key, 4) }} />)}
          </div>
          <ul className="wr-legend">
            {s.feelings.slice(0, 5).map((f) => <li key={f.key}><span style={{ background: tone(f.key, 4) }} />{LABELS[f.key]} <b className="mono">{Math.round(f.share * 100)}%</b></li>)}
          </ul>
        </>
      ) : (
        <>
          <p className="wr-eyebrow">How it felt</p>
          <h2 className="wr-big">Untold<br />feelings</h2>
          <p className="wr-lead">You didn&apos;t tag feelings this year. Next time, add one when you save a song — your Wrapped will glow in its colours.</p>
        </>
      ),
    },
    {
      id: "song", label: "Song of the year", style: bg(s.topSong?.key ?? k1, k1),
      body: (
        <>
          <p className="wr-eyebrow">Your song of the year</p>
          <h2 className="wr-big wr-clamp">{s.topSong?.title ?? "—"}</h2>
          <p className="wr-lead">{s.topSong ? <>{s.topSong.artist}{s.topSong.count > 1 ? ` · saved ${s.topSong.count} times` : ""}</> : "Identify a song next time to see it here."}</p>
          {s.topArtist && s.topArtist.count > 1 && <p className="wr-small">Artist you kept coming back to: <b>{s.topArtist.name}</b> ({pl(s.topArtist.count, "memory", "memories")}).</p>}
          {s.topSong && (
            <a className="wr-link" href={`https://open.spotify.com/search/${encodeURIComponent(`${s.topSong.title} ${s.topSong.artist}`)}`} target="_blank" rel="noreferrer">
              <Icon name="music" className="h-4 w-4" /> Play it again
            </a>
          )}
        </>
      ),
    },
    {
      id: "places", label: "Places", style: bg(k2, k1),
      body: (
        <>
          <p className="wr-eyebrow">Where it happened</p>
          <h2 className="wr-big wr-clamp">{s.topPlace?.name ?? `${s.places} places`}</h2>
          <p className="wr-lead">{s.topPlace ? `Your most musical place — ${pl(s.topPlace.count, "memory", "memories")} there, out of ${pl(s.places, "place")} this year.` : "Add places to your memories to map your year."}</p>
          <div className="wr-months" role="img" aria-label={s.months.map((m) => `${MONTH_SHORT[m.month]} ${m.count}`).join(", ")}>
            {s.months.map((m) => {
              const max = Math.max(1, ...s.months.map((x) => x.count));
              return (
                <span key={m.month} className="wr-month">
                  <span className="wr-month-bar" style={{ height: `${m.count ? Math.max(8, (m.count / max) * 100) : 3}%`, background: m.count ? tone(m.key, 4) : undefined }} />
                  <span className="mono">{MONTH_SHORT[m.month][0]}</span>
                </span>
              );
            })}
          </div>
          {s.busiestMonth && <p className="wr-small">Busiest month: <b>{MONTH_LONG[s.busiestMonth.month]}</b> ({pl(s.busiestMonth.count, "memory", "memories")}).</p>}
        </>
      ),
    },
    {
      id: "community", label: "Your music on the map", style: bg(k1, "happy"),
      body: c && (c.drops > 0 || c.points > 0) ? (
        <>
          <p className="wr-eyebrow">Your music on the map</p>
          <h2 className="wr-big">{c.points}</h2>
          <p className="wr-lead">{c.points === 1 ? "listener kept a song you left" : "listeners kept songs you left"} — from {pl(c.drops, "Drop")}.</p>
          <dl className="wr-facts">
            <div><dt>Rank this year</dt><dd>{c.rank ? `#${c.rank}` : "—"}</dd></div>
            <div><dt>Credits</dt><dd>{c.credits} C</dd></div>
            <div><dt>Picked up by you</dt><dd>{s.pickedUp}</dd></div>
          </dl>
          <Link className="wr-link" href="/explore/contributors"><Icon name="trophy" className="h-4 w-4" /> See the ranking</Link>
        </>
      ) : (
        <>
          <p className="wr-eyebrow">Your music on the map</p>
          <h2 className="wr-big">Leave a song<br />behind</h2>
          <p className="wr-lead">{s.pickedUp > 0 ? `You picked up ${pl(s.pickedUp, "song")} other people left. ` : ""}Share a memory as a Drop and the people who pass by can keep it — every one is a point and credits for you.</p>
          <Link className="wr-link" href="/capture"><Icon name="pin" className="h-4 w-4" /> Leave a Drop</Link>
        </>
      ),
    },
    {
      id: "persona", label: "Your listening persona", style: bg(k1, k2),
      body: (
        <>
          <p className="wr-eyebrow">Your {s.year} listening persona</p>
          <h2 className="wr-big wr-persona">{s.persona.title}</h2>
          <p className="wr-lead">{s.persona.line}</p>
        </>
      ),
    },
  ];
  return out;
}

/** Wrapped → keepsake: pre-order (waitlist, no payment) a printed album of the year. */
function PrintYear({ year, memories }: { year: number; memories: number }) {
  const { repo, toast, log } = useApp();
  const [pos, setPos] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!repo) return;
    let live = true;
    repo.waitlist().then((s) => live && setPos(s.mine.printed_album?.position ?? null)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [repo]);
  if (pos) return <ButtonLink href="/products" variant="ghost">Printed album: you&apos;re #{pos}</ButtonLink>;
  const join = async () => {
    if (!repo) return;
    setBusy(true);
    try {
      const s = await repo.joinWaitlist("printed_album", null, { from: "wrapped", year, memories });
      setPos(s.mine.printed_album?.position ?? null);
      log("premium_interest", { product: "printed_album", from: "wrapped" });
      toast(`You're on the list for a printed ${year} album — nothing was charged.`);
    } catch {
      toast("Couldn't join the waitlist.");
    } finally {
      setBusy(false);
    }
  };
  return <Button variant="ghost" onClick={() => void join()} disabled={busy}><Icon name="album" className="h-4 w-4" /> Print my {year} (₩19,900)</Button>;
}
