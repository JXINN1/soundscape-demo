"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { memoryPlace } from "@/lib/album";
import { CONTEXT_LABELS, memoryTitle } from "@/lib/domain/drops";
import { formatDate, formatDateTime } from "@/lib/domain/time";
import type { Soundmark } from "@/lib/domain/types";
import { memoryDepth } from "@/lib/mood/intensity";
import { LABELS } from "@/lib/mood/renderer";
import { core, moodKey, palette, type MoodKey, type ThemeName } from "@/lib/mood/rules";
import { useApp } from "../AppProvider";
import { usePlayer } from "../player/PlayerProvider";
import { cx, Icon, PhotoImg, SongArt } from "../ui";


/**
 * The album as one interactive composition (in-app, private to the person): cover + editorial title, stats, a
 * feeling bar that filters the tracklist, numbered tracks with listening and expandable memories, and a feeling
 * timeline. The album's own feeling colours run through backgrounds, dividers and selected states.
 */
export function AlbumView({
  title, subtitle, range, theme, coverUrl, memories, shares, stats, actions,
}: {
  title: string;
  subtitle: string;
  range: string;
  theme: ThemeName;
  coverUrl: string | null;
  memories: Soundmark[];
  shares: { key: MoodKey; share: number }[];
  stats: { songs: number; places: number; feelings: number; memories: number };
  actions: ReactNode;
}) {
  const T = palette.themes[theme];
  const [focus, setFocus] = useState<MoodKey | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const rows = useRef(new Map<string, HTMLLIElement>());
  const dominant = shares[0]?.key ?? "unspecified";
  const second = shares[1]?.key ?? dominant;
  const counts = useMemo(() => {
    const n = new Map<MoodKey, number>();
    for (const m of memories) n.set(moodKey(m.emotion), (n.get(moodKey(m.emotion)) ?? 0) + 1);
    return n;
  }, [memories]);
  const barKeys = useMemo(() => [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k), [counts]);

  const style = {
    ["--a-bg" as string]: T.bg,
    ["--a-surface" as string]: T.surface,
    ["--a-ink" as string]: T.text,
    ["--a-muted" as string]: T.muted,
    ["--a-c1" as string]: core(dominant, theme === "day" ? 4 : 3),
    ["--a-c1-soft" as string]: core(dominant, 1),
    ["--a-c2" as string]: core(second, 2),
  };

  const jump = (id: string) => {
    const m = memories.find((x) => x.id === id);
    if (focus && m && moodKey(m.emotion) !== focus) setFocus(null); // a filtered-out row comes back before scrolling to it
    setOpen(id);
    requestAnimationFrame(() => {
      const el = rows.current.get(id);
      el?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
    });
  };

  return (
    <article className={cx("album", `album-${theme}`)} style={style} aria-label={`Memory album: ${title}`}>
      <div className="album-glow" aria-hidden />
      {/* 1–3 cover, title, stats */}
      <header className="album-hero">
        <div className="album-cover-wrap">
          <span className="album-disc" aria-hidden />
          <div className="album-cover">
            {coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={coverUrl} alt={`Album cover: ${title}`} />
            ) : (
              <span className="album-cover-ph" />
            )}
          </div>
        </div>
        <div className="album-head">
          <p className="album-eyebrow">Memory album · personal edition</p>
          <h2 className="album-title">{title}</h2>
          {subtitle && <p className="album-sub">{subtitle}</p>}
          <p className="album-range mono">{range}</p>
          <dl className="album-stats">
            <div><dt>Songs</dt><dd>{stats.songs}</dd></div>
            <div><dt>Places</dt><dd>{stats.places}</dd></div>
            <div><dt>Feelings</dt><dd>{stats.feelings}</dd></div>
            <div><dt>Memories</dt><dd>{stats.memories}</dd></div>
          </dl>
        </div>
      </header>

      {/* 4 feeling distribution — tap to highlight that feeling's tracks */}
      <section className="album-section" aria-labelledby="album-mix-h">
        <div className="album-sec-head">
          <h3 id="album-mix-h" className="album-label">Feelings</h3>
          {focus && <button type="button" className="album-clear" onClick={() => setFocus(null)}>Show all <Icon name="close" className="h-3.5 w-3.5" /></button>}
        </div>
        <div className="album-mixbar" role="group" aria-label="Filter tracks by feeling">
          {barKeys.map((k) => (
            <button key={k} type="button" aria-pressed={focus === k} className={cx("album-mixseg", focus && focus !== k && "is-dim")}
              style={{ flexGrow: counts.get(k)!, background: core(k, 4) }} onClick={() => setFocus(focus === k ? null : k)}
              aria-label={`${LABELS[k]}: ${counts.get(k)} of ${memories.length}`} title={`${LABELS[k]} · ${counts.get(k)}`} />
          ))}
        </div>
        <div className="album-mixlegend">
          {barKeys.map((k) => (
            <button key={k} type="button" className={cx("album-legend", focus === k && "is-on")} onClick={() => setFocus(focus === k ? null : k)} aria-pressed={focus === k}>
              <span className="album-dot" style={{ background: core(k, 4) }} />
              {LABELS[k]} <span className="mono opacity-70">{Math.round((counts.get(k)! / Math.max(1, memories.length)) * 100)}%</span>
            </button>
          ))}
        </div>
      </section>

      {/* 5–6 tracklist with expandable memories */}
      <section className="album-section" aria-labelledby="album-tracks-h">
        <div className="album-sec-head">
          <h3 id="album-tracks-h" className="album-label">Tracklist</h3>
          <span className="album-label opacity-70">{focus ? `${memories.filter((m) => moodKey(m.emotion) === focus).length} ${LABELS[focus]}` : `${memories.length} tracks`}</span>
        </div>
        <ol className="album-tracks" aria-label="Tracklist">
          {memories.map((m, i) => (focus && moodKey(m.emotion) !== focus ? null : (
            <TrackRow key={m.id} m={m} n={i + 1} open={open === m.id} dim={false}
              onToggle={() => setOpen(open === m.id ? null : m.id)} refFn={(el) => { if (el) rows.current.set(m.id, el); else rows.current.delete(m.id); }} />
          )))}
        </ol>
      </section>

      {/* 7 timeline */}
      <Timeline memories={memories} focus={focus} onPick={jump} />

      {/* 8 export & share */}
      <section className="album-section album-actions" aria-label="Export and share">{actions}</section>
    </article>
  );
}

function TrackRow({ m, n, open, dim, onToggle, refFn }: { m: Soundmark; n: number; open: boolean; dim: boolean; onToggle: () => void; refFn: (el: HTMLLIElement | null) => void }) {
  const { resolvePhoto } = useApp();
  const player = usePlayer();
  const key = moodKey(m.emotion);
  const place = memoryPlace(m);
  const t = m.track;
  const fictional = m.captureSource === "sample" && !m.pickup;
  const pid = m.pickup?.dropId ?? `memory:${m.id}`;
  const pos = m.pickup?.position ?? 0;
  const here = !!t?.spotifyId && player.isCurrent(pid, pos);
  const playing = here && player.status === "playing";
  const external = t && !t.spotifyId ? t.spotifyUrl ?? t.appleMusicUrl ?? t.songLink : null;
  const panelId = `album-mem-${m.id}`;
  return (
    <li ref={refFn} className={cx("album-track", open && "is-open", dim && "is-dim", here && "is-playing")} style={{ ["--t-c" as string]: core(key, 4), ["--t-soft" as string]: core(key, 1) }}>
      <div className="album-track-row">
        <button type="button" className="album-track-main" onClick={onToggle} aria-expanded={open} aria-controls={panelId}>
          <span className="album-num mono">{playing ? <span className="album-eq" aria-label="Playing"><i /><i /><i /></span> : String(n).padStart(2, "0")}</span>
          <SongArt track={t} seed={m.id} emotion={m.emotion} depth={memoryDepth(m)} size={48} rounded="rounded-[10px]" />
          <span className="min-w-0 flex-1 text-left">
            <b className="block truncate text-[15px]">{t ? t.title : memoryTitle(m)}</b>
            <span className="block truncate text-[12.5px] album-muted">{t ? t.artist : "Song not identified yet"}</span>
            <span className="album-feel-sm">
              <span className="album-dot" style={{ background: core(key, 4) }} />
              <span className="truncate">{LABELS[key]}{place ? ` · ${place}` : ""}</span>
            </span>
          </span>
          <span className="album-feel hidden sm:flex">
            <span className="album-dot" style={{ background: core(key, 4) }} />
            <span className="truncate">{LABELS[key]}{place ? ` · ${place}` : ""}</span>
          </span>
          <Icon name="down" className="album-chev h-4 w-4 shrink-0" />
        </button>
        {t?.spotifyId && !fictional ? (
          <button type="button" className={cx("album-play", here && "is-on")} aria-pressed={here}
            aria-label={here ? `${t.title} is in the player` : `Listen to ${t.title} in the Spotify player`}
            onClick={() => player.listen({ dropId: pid, position: pos, spotifyId: t.spotifyId!, title: t.title, artist: t.artist, placeName: place ?? "", spotifyUrl: t.spotifyUrl ?? `https://open.spotify.com/track/${t.spotifyId}`, countable: false })}>
            <Icon name={playing ? "wave" : "music"} className="h-4 w-4" />
          </button>
        ) : t && !fictional ? (
          <a className="album-play" href={external ?? `https://open.spotify.com/search/${encodeURIComponent(`${t.title} ${t.artist}`)}`} target="_blank" rel="noreferrer"
            aria-label={external ? `Open ${t.title} (official link)` : `Search ${t.title} on Spotify`}>
            <Icon name="arrow" className="h-4 w-4 -rotate-45" />
          </a>
        ) : (
          <span className="album-play is-off" aria-hidden />
        )}
      </div>
      {/* grid-rows 0fr → 1fr: a smooth height transition; closed panels are inert (not focusable or read) */}
      <div className="album-mem" id={panelId} role="region" aria-label={`Memory: ${memoryTitle(m)}`} inert={!open} aria-hidden={!open}>
        <div className="album-mem-inner">
          <p className="album-label">{formatDateTime(m.capturedAt)}{place ? ` · ${place}` : ""}</p>
          {m.memoryTitle && <p className="text-[16px] font-semibold">{m.memoryTitle}</p>}
          <p className="sm:hidden text-[13px]"><span className="album-dot mr-1.5 inline-block align-middle" style={{ background: core(key, 4) }} />{LABELS[key]}</p>
          {m.note ? <blockquote className="album-note">“{m.note}”</blockquote> : <p className="album-muted text-[13px]">No note for this memory.</p>}
          {m.photoPath && <PhotoImg path={m.photoPath} resolve={resolvePhoto} alt="Memory photo" className="album-photo" />}
          {m.pickup && (
            <p className="album-muted text-[12.5px]">Picked up from {m.pickup.alias ?? "an anonymous listener"}&apos;s Drop{m.pickup.context ? ` · ${CONTEXT_LABELS[m.pickup.context].label}` : ""}. Their public place, not a visit.</p>
          )}
        </div>
      </div>
    </li>
  );
}

function Timeline({ memories, focus, onPick }: { memories: Soundmark[]; focus: MoodKey | null; onPick: (id: string) => void }) {
  const [now, setNow] = useState(0);
  useEffect(() => setNow(1), []);
  if (memories.length === 0) return null;
  const ts = memories.map((m) => Date.parse(m.capturedAt));
  const t0 = Math.min(...ts);
  const t1 = Math.max(...ts);
  const span = Math.max(1, t1 - t0);
  return (
    <section className="album-section" aria-labelledby="album-time-h">
      <h3 id="album-time-h" className="album-label">Feeling timeline</h3>
      <div className="album-timeline" data-ready={now}>
        <span className="album-timeline-line" aria-hidden />
        {memories.map((m, i) => {
          const k = moodKey(m.emotion);
          const x = memories.length === 1 ? 50 : 3 + ((ts[i] - t0) / span) * 94;
          const d = memoryDepth(m);
          return (
            <button key={m.id} type="button" className={cx("album-tdot", focus && focus !== k && "is-dim")}
              style={{ left: `${x}%`, background: core(k, 4), width: 10 + d * 3, height: 10 + d * 3, transitionDelay: `${Math.min(i, 20) * 25}ms` }}
              onClick={() => onPick(m.id)} aria-label={`${formatDate(m.capturedAt)} · ${LABELS[k]} · ${memoryTitle(m)}`} title={`${formatDate(m.capturedAt)} · ${LABELS[k]}`} />
          );
        })}
      </div>
      <div className="album-timeline-ends mono"><span>{formatDate(memories[0].capturedAt)}</span><span>{formatDate(memories[memories.length - 1].capturedAt)}</span></div>
    </section>
  );
}
