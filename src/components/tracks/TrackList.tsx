"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { emotionLabel } from "@/lib/domain/emotions";
import { provenanceLabel, type TrackEntry } from "@/lib/discovery/entries";
import { shortLabel } from "@/lib/domain/fieldLayout";
import { useApp } from "../AppProvider";
import { usePickup } from "../field/PickupContext";
import { usePlayer } from "../player/PlayerProvider";
import { cx, EmotionDot, ExternalIcon, Icon, SongArt } from "../ui";
import { dropItemDepth } from "@/lib/mood/intensity";

/**
 * Rich, interactive track rows (Explore place pages, discovery lists, Drop pages).
 * Row = a link to the Drop page (stretched over the row) + two SEPARATE controls: Listen and Pick up. No nested
 * interactive elements. States: hover/focus, selected, saving, saved (In Archive), playing (only from real player
 * events), unavailable (no verified link → labelled search).
 */

export interface TrackRowProps {
  entry: TrackEntry;
  /** only for real rankings */
  rank?: number;
  /** accurate metric text, e.g. "3 listeners · 7 days" */
  metric?: string | null;
  /** matched public text */
  excerpt?: string | null;
  selected?: boolean;
  /** extra context, e.g. "From a playlist · 3 songs" */
  context?: ReactNode;
  hidePlace?: boolean;
  /** show the Drop's public message under the row (off on the Drop page, which shows it once above) */
  showNote?: boolean;
  from: string;
  onFocusPlace?: (routeId: string) => void;
}

export function TrackRow({ entry, rank, metric, excerpt, selected, context, hidePlace, showNote = true, from, onFocusPlace }: TrackRowProps) {
  const { repo, log } = useApp();
  const pickup = usePickup();
  const player = usePlayer();
  const { drop, item, position } = entry;
  const saved = pickup.isSaved(drop, position);
  const state = pickup.rowState(drop.id, position);
  const saving = state === "saving";
  const playingHere = player.isCurrent(drop.id, position);
  const playing = playingHere && player.status === "playing";
  const title = item?.title ?? drop.title;
  const href = `/drop/${drop.id}${position >= 0 ? `?item=${position}` : ""}`;
  const available = drop.status === "published" && drop.inField;
  const note = excerpt ?? (showNote ? drop.message : null);

  const listen = () => {
    if (!item?.spotifyId) return;
    player.listen({
      dropId: drop.id, position, spotifyId: item.spotifyId, title: item.title, artist: item.artist, placeName: drop.place.name,
      spotifyUrl: item.spotifyUrl ?? `https://open.spotify.com/track/${item.spotifyId}`, countable: available,
    });
  };
  const external = item && !item.spotifyId ? item.spotifyUrl ?? item.appleMusicUrl ?? item.songLink : null;
  const searchHref = item ? `https://open.spotify.com/search/${encodeURIComponent(`${item.title} ${item.artist}`)}` : null;

  return (
    <li
      className={cx("track-row group relative", selected && "is-selected", saved && "is-saved", playing && "is-playing")}
      style={{ ["--mood" as string]: `var(--emotion-${entry.emotion ?? "unspecified"})` }}
      onMouseEnter={onFocusPlace ? () => onFocusPlace(entry.placeRouteId) : undefined}
      onFocus={onFocusPlace ? () => onFocusPlace(entry.placeRouteId) : undefined}
    >
      {rank != null && <span className="track-rank mono" aria-label={`Rank ${rank}`}>{rank}</span>}
      <span className="relative shrink-0">
        <SongArt track={item} emotion={entry.emotion} depth={dropItemDepth(entry.drop, item)} size={48} rounded="rounded-[10px]" preferArtwork />
        {playing && (
          <span className="eq" aria-hidden>
            <i /><i /><i />
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <Link href={href} className="track-link" aria-label={`${title}${item ? ` by ${item.artist}` : ""} — open details`} onClick={() => log("drop_opened", { from })}>
          <b className="block break-words text-[14.5px] font-semibold leading-snug">{title}</b>
        </Link>
        <span className="block truncate text-[12.5px] text-muted">{item ? item.artist : "Song not identified"}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-muted">
          <EmotionDot emotion={entry.emotion} size={8} />
          <span>{emotionLabel(entry.emotion)}</span>
          {!hidePlace && <span>· {shortLabel(drop.place.name)}</span>}
          <span>· {drop.contentSource === "curated" ? <span className="tag-quiet">Soundscape Picks</span> : provenanceLabel(drop)}</span>
          {drop.kind === "playlist" && <span>· playlist {position + 1}/{drop.items.length}</span>}
          {context}
        </span>
        {metric && <span className="track-metric-inline mono mt-0.5 block text-[11px] text-muted lg:hidden">{metric}</span>}
        {note && <span className="track-note mt-1 block text-[12.5px] leading-snug">“{note.length > 110 ? `${note.slice(0, 107)}…` : note}”</span>}
        {playingHere && player.status === "playing" && player.progress && (
          <span className="mono mt-0.5 block text-[10.5px] text-muted" aria-live="polite">Playing in Soundscape</span>
        )}
      </span>
      {metric && <span className="track-metric mono">{metric}</span>}
      <span className="track-actions">
        {item?.spotifyId ? (
          <button type="button" onClick={listen} className={cx("track-btn", playingHere && "is-on")}
            aria-label={playingHere ? `${title} is in the player` : `Listen to ${title} in the Spotify player`} aria-pressed={playingHere}>
            <Icon name={playing ? "wave" : "music"} className="h-[18px] w-[18px]" />
            <span className="track-btn-label">{playing ? "Playing" : playingHere ? "In player" : "Listen"}</span>
          </button>
        ) : external ? (
          <a href={external} target="_blank" rel="noopener noreferrer" className="track-btn" aria-label={`Open ${title} (external link)`}
            onClick={() => available && repo && void repo.recordActivity({ kind: "external_open", dropId: drop.id, position })}>
            <ExternalIcon /> <span className="track-btn-label">Open</span>
          </a>
        ) : searchHref ? (
          <a href={searchHref} target="_blank" rel="noopener noreferrer" className="track-btn" aria-label={`Search Spotify for ${title} (search, not an exact link)`}>
            <Icon name="search" className="h-[17px] w-[17px]" /> <span className="track-btn-label">Search</span>
          </a>
        ) : null}
        {!available ? (
          <span className="track-btn is-disabled" aria-disabled>Unavailable</span>
        ) : saved ? (
          <button type="button" className="track-btn is-saved" onClick={() => pickup.reflect(drop, position)} aria-label={`${title} is in your Archive — add a private feeling or note`}>
            <Icon name="check" className="h-[17px] w-[17px]" /> <span className="track-btn-label">In Archive</span>
          </button>
        ) : (
          <button type="button" className={cx("track-btn track-btn-primary", state === "error" && "is-error")} disabled={saving} aria-busy={saving}
            onClick={() => void pickup.pickUp(drop, position >= 0 ? [position] : [])}
            aria-label={saving ? `Saving ${title}` : state === "error" ? `Retry saving ${title}` : `Pick up ${title} into your Archive`}>
            {saving ? <span className="spin" aria-hidden /> : <Icon name={state === "error" ? "refresh" : "plus"} className="h-[17px] w-[17px]" />}
            <span className="track-btn-label">{saving ? "Saving" : state === "error" ? "Retry" : "Pick up"}</span>
          </button>
        )}
      </span>
    </li>
  );
}

export function TrackList({
  entries, label, ranked, metric, excerpt, selectedKey, hidePlace, showNote, from, onFocusPlace, empty,
}: {
  entries: TrackEntry[];
  label: string;
  ranked?: boolean;
  metric?: (e: TrackEntry, i: number) => string | null;
  excerpt?: (e: TrackEntry) => string | null;
  selectedKey?: string | null;
  hidePlace?: boolean;
  showNote?: boolean;
  from: string;
  onFocusPlace?: (routeId: string) => void;
  empty?: ReactNode;
}) {
  if (!entries.length) return <>{empty ?? null}</>;
  return (
    <ol className="track-list" aria-label={label}>
      {entries.map((e, i) => (
        <TrackRow key={e.key} entry={e} rank={ranked ? i + 1 : undefined} metric={metric?.(e, i) ?? null} excerpt={excerpt?.(e) ?? null}
          selected={selectedKey === e.key} hidePlace={hidePlace} showNote={showNote} from={from} onFocusPlace={onFocusPlace} />
      ))}
    </ol>
  );
}
