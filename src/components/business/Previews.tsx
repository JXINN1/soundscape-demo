"use client";

import { useMemo, useState } from "react";
import { core, type MoodKey } from "@/lib/mood/rules";
import { cx, Icon } from "../ui";

/* ======================================================================================
   Sample Place Insights report — interactive, clearly marked as a sample (illustrative data)
   ====================================================================================== */

type Range = "week" | "month" | "quarter";
const RANGES: { id: Range; label: string }[] = [
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
  { id: "quarter", label: "Last 3 months" },
];
type Tab = "moods" | "time" | "songs" | "audience";
const TABS: { id: Tab; label: string }[] = [
  { id: "moods", label: "Moods" },
  { id: "time", label: "Time of day" },
  { id: "songs", label: "Top songs" },
  { id: "audience", label: "Audience" },
];

const SAMPLE: Record<Range, {
  kept: number; listeners: number; peak: string; delta: number;
  moods: [MoodKey, number, number][]; // feeling, %, change vs previous period
  hours: number[]; // 08:00 … 23:00
  week: number[][]; // 7 days × 4 dayparts
  songs: [string, string, MoodKey, number, "up" | "down" | "flat"][];
  returning: number; perVisit: number; fromPicks: number;
}> = {
  week: {
    kept: 46, listeners: 31, peak: "19:00", delta: 12,
    moods: [["calm", 36, 4], ["nostalgic", 24, -2], ["happy", 22, 3], ["romantic", 18, -5]],
    hours: [1, 2, 3, 2, 4, 5, 3, 2, 3, 4, 6, 8, 7, 5, 3, 1],
    week: [[1, 2, 3, 2], [1, 3, 2, 3], [2, 2, 4, 3], [1, 3, 3, 4], [2, 4, 5, 6], [3, 5, 6, 5], [2, 4, 4, 2]],
    songs: [["Your Pick #1", "picked by you", "calm", 9, "up"], ["A listener's Drop", "trending", "happy", 7, "up"], ["Your Pick #3", "picked by you", "nostalgic", 6, "flat"], ["A listener's Drop", "new this week", "romantic", 4, "up"], ["Your Pick #2", "picked by you", "calm", 3, "down"]],
    returning: 38, perVisit: 1.5, fromPicks: 41,
  },
  month: {
    kept: 184, listeners: 97, peak: "20:00", delta: 18,
    moods: [["calm", 33, 2], ["happy", 26, 5], ["nostalgic", 23, -1], ["romantic", 18, -6]],
    hours: [3, 5, 8, 7, 10, 12, 9, 7, 9, 12, 16, 21, 19, 14, 8, 4],
    week: [[3, 6, 8, 6], [3, 7, 7, 8], [4, 6, 9, 8], [4, 8, 9, 10], [5, 10, 12, 15], [7, 12, 14, 13], [6, 10, 9, 6]],
    songs: [["Your Pick #1", "picked by you", "calm", 31, "up"], ["A listener's Drop", "trending", "happy", 24, "up"], ["Your Pick #3", "picked by you", "nostalgic", 19, "flat"], ["A listener's Drop", "most replayed", "calm", 15, "down"], ["Your Pick #2", "picked by you", "romantic", 12, "up"]],
    returning: 44, perVisit: 1.9, fromPicks: 46,
  },
  quarter: {
    kept: 512, listeners: 236, peak: "20:00", delta: 27,
    moods: [["calm", 31, 1], ["happy", 27, 4], ["nostalgic", 24, 2], ["romantic", 18, -7]],
    hours: [9, 14, 21, 19, 27, 33, 25, 20, 26, 33, 44, 58, 52, 39, 22, 11],
    week: [[9, 16, 22, 17], [9, 19, 20, 22], [11, 17, 24, 22], [12, 22, 25, 27], [14, 27, 33, 41], [19, 33, 38, 36], [16, 27, 25, 17]],
    songs: [["Your Pick #1", "picked by you", "calm", 88, "up"], ["A listener's Drop", "trending", "happy", 63, "up"], ["Your Pick #3", "picked by you", "nostalgic", 54, "flat"], ["A listener's Drop", "most replayed", "calm", 41, "flat"], ["Your Pick #2", "picked by you", "romantic", 37, "up"]],
    returning: 49, perVisit: 2.2, fromPicks: 52,
  },
};
const MOOD_LABEL: Record<MoodKey, string> = { calm: "Calm", happy: "Happy", nostalgic: "Nostalgic", romantic: "Romantic", sad: "Sad", excited: "Excited", anger: "Anger", unspecified: "Mixed" };
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PARTS = ["Morning", "Afternoon", "Evening", "Night"];

export function InsightsReport({ compact = false, placeName = "Your café" }: { compact?: boolean; placeName?: string }) {
  const [range, setRange] = useState<Range>("month");
  const [tab, setTab] = useState<Tab>("moods");
  const [hover, setHover] = useState<number | null>(null);
  const d = SAMPLE[range];
  const maxH = Math.max(...d.hours);
  const maxW = Math.max(...d.week.flat());
  return (
    <article className={cx("ir", compact && "is-compact")} aria-label="Sample Place Insights report (illustrative data)">
      <header className="ir-head">
        <div className="min-w-0">
          <p className="ir-eyebrow">Place Insights · {placeName}</p>
          <b className="ir-title">How your place sounded</b>
        </div>
        <span className="ir-sample">Sample report</span>
      </header>
      <div className="ir-ranges" role="group" aria-label="Report period">
        {RANGES.map((r) => <button key={r.id} type="button" className="chip" aria-pressed={range === r.id} onClick={() => setRange(r.id)}>{r.label}</button>)}
      </div>
      <dl className="ir-kpis">
        <div><dt>Songs kept here</dt><dd>{d.kept}<span className="ir-up">▲ {d.delta}%</span></dd></div>
        <div><dt>Listeners</dt><dd>{d.listeners}</dd></div>
        <div><dt>Peak hour</dt><dd>{d.peak}</dd></div>
        <div><dt>Top feeling</dt><dd><span className="ir-dot" style={{ background: core(d.moods[0][0], 4) }} />{MOOD_LABEL[d.moods[0][0]]}</dd></div>
      </dl>
      <div className="ir-tabs" role="tablist" aria-label="Report sections">
        {TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="ir-tab" onClick={() => setTab(t.id)}>{t.label}</button>)}
      </div>
      <div className="ir-panel" role="tabpanel" aria-label={TABS.find((t) => t.id === tab)!.label}>
        {tab === "moods" && (
          <div className="ir-moods">
            <div className="ir-moodbar" aria-hidden>{d.moods.map(([k, p]) => <span key={k} style={{ flexGrow: p, background: core(k, 4) }} />)}</div>
            <ul>
              {d.moods.map(([k, p, ch]) => (
                <li key={k}>
                  <span className="ir-dot" style={{ background: core(k, 4) }} />
                  <span className="flex-1">{MOOD_LABEL[k]}</span>
                  <b className="mono">{p}%</b>
                  <span className={cx("mono ir-change", ch > 0 ? "is-up" : ch < 0 ? "is-down" : "")}>{ch > 0 ? `+${ch}` : ch}</span>
                </li>
              ))}
            </ul>
            <p className="ir-insight"><Icon name="sparkle" className="h-4 w-4 shrink-0" /> {MOOD_LABEL[d.moods[0][0]]} songs lead at your place — a calm evening playlist would match how visitors feel.</p>
          </div>
        )}
        {tab === "time" && (
          <div className="grid gap-4">
            <div>
              <div className="ir-hours" onMouseLeave={() => setHover(null)}>
                {d.hours.map((h, i) => (
                  <button key={i} type="button" className={cx("ir-hour", hover === i && "is-on")} style={{ height: `${Math.max(6, (h / maxH) * 100)}%` }}
                    onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} aria-label={`${8 + i}:00 — ${h} songs kept`} />
                ))}
              </div>
              <div className="mono flex justify-between text-[10.5px] text-muted"><span>08:00</span><span>{hover !== null ? `${8 + hover}:00 · ${d.hours[hover]} kept` : "hover a bar"}</span><span>23:00</span></div>
            </div>
            <div className="ir-heat" role="table" aria-label="Songs kept by weekday and time of day">
              <span />{PARTS.map((p) => <span key={p} className="ir-heat-h">{p}</span>)}
              {d.week.map((row, i) => (
                <div key={DAYS[i]} className="contents" role="row">
                  <span className="ir-heat-h">{DAYS[i]}</span>
                  {row.map((v, j) => <span key={j} className="ir-cell" title={`${DAYS[i]} ${PARTS[j]}: ${v}`} style={{ opacity: 0.18 + (v / maxW) * 0.82 }} />)}
                </div>
              ))}
            </div>
          </div>
        )}
        {tab === "songs" && (
          <ol className="ir-songs">
            {d.songs.map(([t, sub, k, n, trend], i) => (
              <li key={i}>
                <span className="mono ir-rank">{i + 1}</span>
                <span className="ir-orb" style={{ background: `radial-gradient(circle at 35% 30%, ${core(k, 1)}, ${core(k, 4)})` }} />
                <span className="min-w-0 flex-1"><b className="block truncate">{t}</b><span className="block truncate text-[12px] text-muted">{sub}</span></span>
                <b className="mono">{n}</b>
                <span className={cx("mono ir-change", trend === "up" ? "is-up" : trend === "down" ? "is-down" : "")}>{trend === "up" ? "▲" : trend === "down" ? "▼" : "—"}</span>
              </li>
            ))}
          </ol>
        )}
        {tab === "audience" && (
          <div className="ir-aud">
            <div><b className="ir-big">{d.returning}%</b><span>returning listeners</span><div className="ir-meter"><span style={{ width: `${d.returning}%` }} /></div></div>
            <div><b className="ir-big">{d.perVisit}</b><span>songs kept per visit</span><div className="ir-meter"><span style={{ width: `${(d.perVisit / 3) * 100}%` }} /></div></div>
            <div><b className="ir-big">{d.fromPicks}%</b><span>of pickups from your Picks</span><div className="ir-meter"><span style={{ width: `${d.fromPicks}%` }} /></div></div>
          </div>
        )}
      </div>
      {!compact && <p className="ir-foot">Sample with illustrative numbers. Your report uses only anonymous, aggregated activity at your place — never individual listeners, notes or photos.</p>}
    </article>
  );
}

/* ======================================================================================
   Featured Pick preview — interactive map + how the Picks appear across the app
   ====================================================================================== */

const PICKS: [string, string, MoodKey][] = [
  ["Ditto", "NewJeans", "nostalgic"],
  ["Holocene", "Bon Iver", "calm"],
  ["Love wins all", "IU", "romantic"],
  ["Supernova", "aespa", "happy"],
];
type View = "map" | "list" | "card";

export function FeaturedPickPreview({ brand = "Your café", compact = false }: { brand?: string; compact?: boolean }) {
  const [view, setView] = useState<View>("map");
  const [open, setOpen] = useState(true);
  const [sel, setSel] = useState(0);
  const name = brand.trim() || "Your café";
  const pins = useMemo(() => [[118, 70], [262, 58], [300, 150], [80, 170], [210, 196]] as [number, number][], []);
  return (
    <article className={cx("fp", compact && "is-compact")} aria-label="Featured Pick preview (illustrative)">
      <div className="fp-views" role="tablist" aria-label="Where your Picks appear">
        {([["map", "On the map"], ["list", "In Pick up"], ["card", "Song page"]] as [View, string][]).map(([id, l]) => (
          <button key={id} type="button" role="tab" aria-selected={view === id} className="ir-tab" onClick={() => setView(id)}>{l}</button>
        ))}
      </div>
      {view === "map" && (
        <div className="fp-map">
          <svg viewBox="0 0 380 240" role="img" aria-label={`Map with ${name} highlighted`}>
            <rect width="380" height="240" fill="var(--fp-ground)" />
            <path d="M0 120 H380 M190 0 V240 M0 40 L380 210" stroke="var(--fp-road)" strokeWidth="10" fill="none" />
            <ellipse cx="300" cy="64" rx="56" ry="34" fill="var(--fp-park)" />
            <circle cx="88" cy="196" r="26" fill="var(--fp-water)" />
            {[[30, 20, 70, 40], [230, 140, 60, 50], [40, 140, 70, 28], [250, 180, 90, 44], [110, 160, 60, 50]].map(([x, y, w, h], i) => <rect key={i} x={x} y={y} width={w} height={h} rx="6" fill="var(--fp-block)" />)}
            {pins.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="6" fill={core(PICKS[i % 4][2], 3)} opacity="0.75" />)}
            <g className="fp-pin" onClick={() => setOpen((o) => !o)} role="button" tabIndex={0} aria-label={`${name} Picks`} onKeyDown={(e) => e.key === "Enter" && setOpen((o) => !o)}>
              <circle cx="190" cy="120" r="26" fill="url(#fpGlow)" />
              <circle cx="190" cy="120" r="13" fill="#141210" />
              <text x="190" y="125" textAnchor="middle" fontSize="13" fill="#ffe7a3">★</text>
            </g>
            <defs>
              <radialGradient id="fpGlow"><stop offset="0" stopColor="#f2b93b" stopOpacity="0.9" /><stop offset="1" stopColor="#f2b93b" stopOpacity="0" /></radialGradient>
            </defs>
          </svg>
          {open && (
            <div className="fp-pop" role="group" aria-label={`Songs picked by ${name}`}>
              <p className="fp-pop-h"><span className="fp-badge">Picked by {name}</span></p>
              <ul>
                {PICKS.map(([t, a, k], i) => (
                  <li key={t}>
                    <button type="button" className={cx("fp-song", sel === i && "is-on")} onClick={() => setSel(i)}>
                      <span className="ir-orb" style={{ background: `radial-gradient(circle at 35% 30%, ${core(k, 1)}, ${core(k, 4)})` }} />
                      <span className="min-w-0 flex-1 text-left"><b className="block truncate">{t}</b><span className="block truncate text-[11.5px] text-muted">{a}</span></span>
                      <Icon name="plus" className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="fp-hint">Tap the ★ pin — visitors near you see your Picks first and keep them in their Archive.</p>
        </div>
      )}
      {view === "list" && (
        <ul className="fp-list">
          {PICKS.slice(0, 3).map(([t, a, k], i) => (
            <li key={t} className={cx(i === 0 && "is-feat")}>
              <span className="ir-orb" style={{ background: `radial-gradient(circle at 35% 30%, ${core(k, 1)}, ${core(k, 4)})` }} />
              <span className="min-w-0 flex-1"><b className="block truncate">{t}</b><span className="block truncate text-[12px] text-muted">{a} · {MOOD_LABEL[k]} · <span className="fp-badge is-small">Picked by {name}</span></span></span>
              <span className="fp-keep">Keep</span>
            </li>
          ))}
          <li className="fp-more">+ listener Drops nearby</li>
        </ul>
      )}
      {view === "card" && (
        <div className="fp-card" style={{ ["--fp-tone" as string]: core(PICKS[sel][2], 2) }}>
          <span className="fp-badge">Picked by {name}</span>
          <b className="fp-card-t">{PICKS[sel][0]}</b>
          <span className="text-muted">{PICKS[sel][1]} · {MOOD_LABEL[PICKS[sel][2]]}</span>
          <p className="text-[13px]">“Our evening favourite — best with a window seat.” <span className="text-muted">— {name}</span></p>
          <div className="flex flex-wrap gap-2"><span className="fp-keep">Save to Archive</span><span className="fp-keep is-ghost">Open on Spotify</span><span className="fp-keep is-ghost">Directions</span></div>
        </div>
      )}
      {!compact && <p className="ir-foot">Preview of how a Featured Pick appears. Songs and note are examples — you choose your own.</p>}
    </article>
  );
}

/* ======================================================================================
   Sponsored reward preview — how a sponsor appears on the ranking
   ====================================================================================== */

export function SponsorPreview({ brand = "Your café" }: { brand?: string }) {
  const name = brand.trim() || "Your café";
  return (
    <div className="sp-prev" aria-label="Sponsored reward preview (illustrative)">
      <span className="cb-sponsor-badge mono">This week&apos;s reward · sponsored</span>
      <b className="block text-[16px] tracking-[-0.01em]">Top 3 listeners get a free drink at {name}</b>
      <div className="sp-podium" aria-hidden>
        {[2, 1, 3].map((r) => <span key={r} className={`is-${r}`}><i className="mono">{r}</i><em>☕</em></span>)}
      </div>
      <span className="text-[12.5px] text-muted">Shown on the ranking, the winners&apos; reward history and your place on the map.</span>
    </div>
  );
}

/* ======================================================================================
   Keepsake previews — a flip-through printed album and an interactive NFC tag
   ====================================================================================== */

export interface AlbumPreviewData {
  title: string;
  subtitle?: string | null;
  coverUrl?: string | null;
  range?: string | null;
  stats?: { songs: number; places: number; memories: number };
  tracks: { title: string; artist: string; key: MoodKey; place?: string | null; at?: string }[];
}

const SAMPLE_TRACKS: AlbumPreviewData["tracks"] = PICKS.map(([title, artist, key], i) => ({ title, artist, key, place: ["Duck Pond", "Library", "Main Gate", "Café street"][i], at: new Date(2026, 8 + i, 3 + i * 5).toISOString() }));
const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");

/** Tiny deterministic "scan to listen" code (decorative). */
function QrMark({ seed, size = 34 }: { seed: string; size?: number }) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const cells: [number, number][] = [];
  for (let y = 0; y < 7; y++) for (let x = 0; x < 7; x++) {
    const corner = (x < 2 && y < 2) || (x > 4 && y < 2) || (x < 2 && y > 4);
    if (corner || ((h >>> ((x * 7 + y) % 31)) & 1)) cells.push([x, y]);
  }
  return (
    <svg viewBox="0 0 7 7" width={size} height={size} aria-hidden className="bk-qrm">
      {cells.map(([x, y]) => <rect key={`${x}${y}`} x={x} y={y} width="1" height="1" fill="currentColor" />)}
    </svg>
  );
}

type Spread = { id: string; label: string; left: React.ReactNode; right: React.ReactNode };

export function AlbumBookPreview({ album }: { album: AlbumPreviewData | null }) {
  const a: AlbumPreviewData = album && album.tracks.length ? album : { title: album?.title ?? "My Memory Album", subtitle: album?.subtitle ?? "Songs, places and feelings", coverUrl: album?.coverUrl ?? null, range: album?.range ?? "Sep – Dec 2026", stats: album?.stats ?? { songs: 4, places: 4, memories: 4 }, tracks: SAMPLE_TRACKS };
  const key = a.tracks[0]?.key ?? "calm";
  const [page, setPage] = useState(0);
  const [finish, setFinish] = useState<"matte" | "gloss">("matte");
  const [tilt, setTilt] = useState({ x: 0, y: 0 });
  const pages = Math.max(24, Math.ceil((a.tracks.length * 2 + 8) / 4) * 4);
  const mix = useMemo(() => {
    const n = new Map<MoodKey, number>();
    for (const t of a.tracks) n.set(t.key, (n.get(t.key) ?? 0) + 1);
    return [...n.entries()].sort((x, y) => y[1] - x[1]);
  }, [a.tracks]);

  const cover = (
    <div className={cx("bk2-cover", finish === "gloss" && "is-gloss")} style={{ ["--bk-a" as string]: core(key, 1), ["--bk-b" as string]: core(key, 4) }}>
      {a.coverUrl ? <img src={a.coverUrl} alt="" /> : (
        <>
          <span className="bk2-cover-art" />
          <span className="bk2-cover-band"><b>{a.title}</b>{a.range && <span>{a.range}</span>}</span>
        </>
      )}
    </div>
  );
  const spreads: Spread[] = [
    {
      id: "intro", label: "Title page & tracklist",
      left: (
        <div className="bk2-pg bk2-title" style={{ ["--bk-b" as string]: core(key, 2) }}>
          <span className="bk2-eyebrow">soundscape · memory album</span>
          <b className="bk2-h">{a.title}</b>
          {a.subtitle && <span className="bk2-sub">{a.subtitle}</span>}
          {a.stats && <span className="bk2-stats"><b>{a.stats.memories}</b> memories · <b>{a.stats.songs}</b> songs · <b>{a.stats.places}</b> places</span>}
          <span className="bk2-mix">{mix.map(([k, n]) => <i key={k} style={{ flexGrow: n, background: core(k, 4) }} />)}</span>
        </div>
      ),
      right: (
        <div className="bk2-pg">
          <span className="bk2-eyebrow">Tracklist</span>
          <ol className="bk2-tl">
            {a.tracks.slice(0, 8).map((t, i) => (
              <li key={i}><span className="mono">{String(i + 1).padStart(2, "0")}</span><i style={{ background: core(t.key, 4) }} /><span className="min-w-0 flex-1 truncate">{t.title}<em> · {t.artist}</em></span><QrMark seed={t.title + t.artist} size={16} /></li>
            ))}
          </ol>
          {a.tracks.length > 8 && <span className="bk2-more">+ {a.tracks.length - 8} more</span>}
        </div>
      ),
    },
    ...a.tracks.slice(0, 4).map((t, i) => ({
      id: `m${i}`, label: `Memory ${i + 1}: ${t.title}`,
      left: (
        <div className="bk2-pg bk2-art" style={{ ["--bk-a" as string]: core(t.key, 1), ["--bk-b" as string]: core(t.key, 4) }}>
          <span className="bk2-orb" />
          <span className="bk2-num mono">{String(i + 1).padStart(2, "0")}</span>
        </div>
      ),
      right: (
        <div className="bk2-pg bk2-mem">
          <span className="bk2-eyebrow">{fmtDate(t.at)}{t.place ? ` · ${t.place}` : ""}</span>
          <b className="bk2-h">{t.title}</b>
          <span className="bk2-sub">{t.artist}</span>
          <span className="bk2-chip"><i style={{ background: core(t.key, 4) }} />{MOOD_LABEL[t.key]}</span>
          <span className="bk2-scan"><QrMark seed={t.title + t.artist} />Scan to listen</span>
        </div>
      ),
    })),
    {
      id: "back", label: "Back cover",
      left: (
        <div className="bk2-pg bk2-colophon">
          <span className="bk2-eyebrow">Every place has a soundtrack.</span>
          <span className="bk2-sub">Printed from your Soundscape Archive · {pages} pages · lay-flat binding</span>
        </div>
      ),
      right: (
        <div className="bk2-pg bk2-back" style={{ ["--bk-a" as string]: core(key, 2), ["--bk-b" as string]: core(key, 4) }}>
          <b>soundscape.</b>
          <span className="bk2-mix">{mix.map(([k, n]) => <i key={k} style={{ flexGrow: n, background: core(k, 4) }} />)}</span>
        </div>
      ),
    },
  ];
  const total = spreads.length + 1;
  const go = (d: number) => setPage((p) => Math.max(0, Math.min(total - 1, p + d)));
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setTilt({ x: ((e.clientY - r.top) / r.height - 0.5) * -10, y: ((e.clientX - r.left) / r.width - 0.5) * 14 });
  };
  const spread = page > 0 ? spreads[page - 1] : null;
  return (
    <div className="bk2" aria-label={`Printed album preview: ${a.title}`}>
      <div className="bk2-stage" onPointerMove={onMove} onPointerLeave={() => setTilt({ x: 0, y: 0 })}>
        <div className="bk2-obj" style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y + (page === 0 ? -18 : 0)}deg)` }} key={page}>
          {page === 0 ? (
            <div className="bk2-closed">
              <span className="bk2-spine" style={{ background: core(key, 4) }} />
              {cover}
              <span className="bk2-pages" />
            </div>
          ) : (
            <div className={cx("bk2-open", finish === "gloss" && "is-gloss")} role="group" aria-label={spread!.label}>
              <div className="bk2-half is-left">{spread!.left}</div>
              <div className="bk2-half is-right">{spread!.right}</div>
            </div>
          )}
        </div>
      </div>
      <div className="bk2-ctrl">
        <button type="button" className="bk2-btn" onClick={() => go(-1)} disabled={page === 0} aria-label="Previous page"><Icon name="back" className="h-4 w-4" /></button>
        <div className="bk2-dots" role="tablist" aria-label="Pages">
          {Array.from({ length: total }, (_, i) => <button key={i} type="button" role="tab" aria-selected={page === i} aria-label={i === 0 ? "Cover" : spreads[i - 1].label} onClick={() => setPage(i)} />)}
        </div>
        <button type="button" className="bk2-btn" onClick={() => go(1)} disabled={page === total - 1} aria-label="Next page"><Icon name="chevron" className="h-4 w-4" /></button>
      </div>
      <div className="bk2-opts">
        <span className="text-[12px] text-muted">{page === 0 ? "Cover" : spread!.label} · {pages} pages · 21 × 21 cm</span>
        <div className="bk2-seg" role="radiogroup" aria-label="Cover finish">
          {(["matte", "gloss"] as const).map((f) => <button key={f} type="button" role="radio" aria-checked={finish === f} onClick={() => setFinish(f)}>{f === "matte" ? "Matte" : "Gloss"}</button>)}
        </div>
      </div>
    </div>
  );
}

export type NfcForm = "keyring" | "card" | "sticker";
export const NFC_FORMS: { id: NfcForm; label: string; blurb: string }[] = [
  { id: "keyring", label: "Keyring", blurb: "Acrylic tag on a metal ring — for keys or a bag." },
  { id: "card", label: "Card", blurb: "Credit-card size — slips into a wallet, frame or gift." },
  { id: "sticker", label: "Sticker", blurb: "Round 30 mm sticker — for a phone case, notebook or album." },
];
export const NFC_TONES: MoodKey[] = ["calm", "nostalgic", "happy", "romantic", "excited", "sad"];

/** Static art of a tag style (used for the style picker). */
export function NfcFormArt({ form, tone = "calm", selected, label }: { form: NfcForm; tone?: MoodKey; selected?: boolean; label?: string }) {
  const g = `nfc-${form}-${tone}`;
  const text = (label ?? "").slice(0, 14);
  return (
    <svg viewBox="0 0 120 90" className={cx("nfc-art", selected && "is-on")} aria-hidden>
      <defs><radialGradient id={g} cx="0.35" cy="0.3" r="0.9"><stop offset="0" stopColor={core(tone, 1)} /><stop offset="1" stopColor={core(tone, 4)} /></radialGradient></defs>
      {form === "keyring" && (<>
        <circle cx="38" cy="22" r="12" fill="none" stroke="#9a948d" strokeWidth="3" />
        <rect x="42" y="26" width="46" height="54" rx="12" fill={`url(#${g})`} />
        <circle cx="65" cy="36" r="4" fill="rgba(255,255,255,0.7)" />
        <path d="M56 58 q9 -10 18 0 M59 64 q6 -6 12 0" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        {text && <text x="65" y="76" textAnchor="middle" fontSize="5.5" fill="#fff" fontFamily="monospace">{text}</text>}
      </>)}
      {form === "card" && (<>
        <rect x="14" y="18" width="92" height="58" rx="8" fill={`url(#${g})`} />
        <text x="22" y="34" fontSize="8" fill="#fff" fontFamily="monospace">soundscape.</text>
        {text && <text x="22" y="68" fontSize="6.5" fill="#fff" fontFamily="monospace">{text}</text>}
        <path d="M80 54 q7 -8 14 0 M83 59 q4 -4 8 0" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
      </>)}
      {form === "sticker" && (<>
        <circle cx="60" cy="45" r="32" fill={`url(#${g})`} />
        <circle cx="60" cy="45" r="32" fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth="2" strokeDasharray="3 4" />
        <path d="M50 44 q10 -12 20 0 M54 50 q6 -6 12 0" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        {text && <text x="60" y="66" textAnchor="middle" fontSize="5.5" fill="#fff" fontFamily="monospace">{text}</text>}
      </>)}
    </svg>
  );
}

/** Big interactive tag: tilts with the pointer, glossy sheen, engraving, and a "tap with a phone" demo. */
export function NfcTagStudio({ form, tone, onTone, label, onLabel, album }: {
  form: NfcForm; tone: MoodKey; onTone: (t: MoodKey) => void; label: string; onLabel: (s: string) => void; album?: AlbumPreviewData | null;
}) {
  const [tilt, setTilt] = useState({ x: 0, y: 0, gx: 50, gy: 30 });
  const [tap, setTap] = useState(false);
  const songs = (album && album.tracks.length ? album.tracks : SAMPLE_TRACKS).slice(0, 3);
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width, py = (e.clientY - r.top) / r.height;
    setTilt({ x: (py - 0.5) * -22, y: (px - 0.5) * 26, gx: px * 100, gy: py * 100 });
  };
  const tryTap = () => {
    setTap(false);
    requestAnimationFrame(() => setTap(true));
  };
  return (
    <div className="nfc2">
      <div className="nfc2-stage" onPointerMove={onMove} onPointerLeave={() => setTilt({ x: 0, y: 0, gx: 50, gy: 30 })}>
        <div className={cx("nfc2-tag", `is-${form}`, tap && "is-tapped")} style={{ transform: `rotateX(${tilt.x}deg) rotateY(${tilt.y}deg)`, ["--nf-a" as string]: core(tone, 1), ["--nf-b" as string]: core(tone, 4), ["--gx" as string]: `${tilt.gx}%`, ["--gy" as string]: `${tilt.gy}%` }}>
          {form === "keyring" && <span className="nfc2-ring" />}
          <span className="nfc2-face">
            <span className="nfc2-brand">soundscape.</span>
            <span className="nfc2-waves" aria-hidden><i /><i /><i /></span>
            <span className="nfc2-label">{label.trim() || (album?.title ?? "tap to listen")}</span>
          </span>
          <span className="nfc2-sheen" />
        </div>
        <div className={cx("nfc2-phone", tap && "is-on")} aria-hidden={!tap} onAnimationEnd={() => undefined}>
          <span className="nfc2-notch" />
          <span className="nfc2-screen">
            <span className="nfc2-open">Opening on Soundscape…</span>
            <b className="block truncate">{album?.title ?? "My Memory Album"}</b>
            {songs.map((t, i) => <span key={i} className="nfc2-song"><i style={{ background: core(t.key, 4) }} />{t.title}</span>)}
          </span>
        </div>
      </div>
      <div className="nfc2-ctl">
        <div className="nfc2-tones" role="radiogroup" aria-label="Colour">
          {NFC_TONES.map((t) => <button key={t} type="button" role="radio" aria-checked={tone === t} aria-label={MOOD_LABEL[t]} style={{ background: `radial-gradient(circle at 35% 30%, ${core(t, 1)}, ${core(t, 4)})` }} onClick={() => onTone(t)} />)}
        </div>
        <button type="button" className="nfc2-try" onClick={tryTap}><Icon name="music" className="h-4 w-4" /> Try a tap</button>
      </div>
      <label className="nfc2-eng">
        <span className="text-[12.5px] font-semibold">Engraving <span className="font-normal text-muted">(optional, 14 characters)</span></span>
        <input className="input" value={label} maxLength={14} placeholder="e.g. our first winter" onChange={(e) => onLabel(e.target.value)} />
      </label>
    </div>
  );
}
