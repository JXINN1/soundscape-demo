"use client";

import type { TrackInfo } from "@/lib/domain/types";
import { useApp } from "./AppProvider";
import { cx, ExternalIcon } from "./ui";

/**
 * Honest listening hand-off. Exact links only when the recognition provider returned them for this track;
 * otherwise clearly labeled searches; fictional sample songs get none. A click means a hand-off was attempted,
 * not that audio played.
 */
export function ListenLinks({
  track,
  fictional,
  from,
  compact,
  minimal,
}: {
  track: TrackInfo | null;
  fictional?: boolean;
  from: string;
  compact?: boolean;
  /** single small link (track rows) */
  minimal?: boolean;
}) {
  const { log } = useApp();
  if (!track) return minimal ? null : <p className="meta">Song not identified yet.</p>;
  if (fictional) return minimal ? <span className="meta">Fictional</span> : <p className="meta">Fictional sample song — there&apos;s no real track to open.</p>;
  const q = encodeURIComponent(`${track.title} ${track.artist}`);
  const open = (kind: string) => log("listening_link_opened", { kind, from });

  const exact: { kind: string; label: string; href: string }[] = [];
  if (track.spotifyUrl) exact.push({ kind: "spotify", label: "Open in Spotify", href: track.spotifyUrl });
  if (track.appleMusicUrl) exact.push({ kind: "apple_music", label: "Open in Apple Music", href: track.appleMusicUrl });
  if (!exact.length && track.songLink) exact.push({ kind: "song_link", label: "Open song link", href: track.songLink });

  if (minimal) {
    const first = exact[0];
    return (
      <a
        href={first ? first.href : `https://open.spotify.com/search/${q}`}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => open(first ? first.kind : "search_spotify")}
        className="inline-flex min-h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-[12px] font-semibold text-accent"
        aria-label={first ? `${first.label}: ${track.title}` : `Search Spotify for ${track.title} (search, not an exact link)`}
      >
        {first ? "Listen" : "Search"} <ExternalIcon />
      </a>
    );
  }

  const base = "inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-[13.5px] font-semibold transition";
  if (exact.length) {
    return (
      <div className={cx("flex flex-wrap gap-2", compact && "gap-1.5")}>
        {exact.map((l, i) => (
          <a key={l.kind} href={l.href} target="_blank" rel="noopener noreferrer" onClick={() => open(l.kind)}
            className={cx(base, i === 0 ? "bg-primary text-on-primary" : "border border-line bg-surface text-ink")}>
            {l.label}
            <ExternalIcon />
          </a>
        ))}
      </div>
    );
  }
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <a href={`https://open.spotify.com/search/${q}`} target="_blank" rel="noopener noreferrer" onClick={() => open("search_spotify")}
          className={cx(base, "border border-line bg-surface text-ink")}>
          Search on Spotify <ExternalIcon />
        </a>
        <a href={`https://music.apple.com/search?term=${q}`} target="_blank" rel="noopener noreferrer" onClick={() => open("search_apple_music")}
          className={cx(base, "border border-line bg-surface text-ink")}>
          Search Apple Music <ExternalIcon />
        </a>
      </div>
      {!compact && <p className="meta mt-1.5">No verified track link for this song — these open a search.</p>}
    </div>
  );
}
