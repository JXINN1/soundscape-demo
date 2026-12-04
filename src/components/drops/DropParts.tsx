"use client";

import type { ReactNode } from "react";
import { CONTEXT_LABELS, formatDistance } from "@/lib/domain/drops";
import type { DropItem, Emotion, PublicDrop, TrackInfo } from "@/lib/domain/types";
import { formatDateTime } from "@/lib/domain/time";
import { useApp } from "../AppProvider";
import { ListenLinks } from "../ListenLinks";
import { cx, EmotionTag, Icon, PhotoImg, SongArt } from "../ui";
import { dropDepth, dropItemDepth } from "@/lib/mood/intensity";
import type { Depth } from "@/lib/mood/rules";

export function TrackRow({
  track,
  index,
  emotion = null,
  depth,
  fictional,
  from,
  trailing,
  sub,
}: {
  track: TrackInfo;
  index: number;
  emotion?: Emotion | null;
  /** per-song depth (src/lib/mood/intensity); without it the song's own shade */
  depth?: Depth;
  fictional?: boolean;
  from: string;
  trailing?: ReactNode;
  sub?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-line py-2.5 last:border-b-0">
      <SongArt track={track} emotion={emotion} depth={depth} seed={`${track.title}|${track.artist}|${index}`} size={40} />
      <div className="min-w-0 flex-1">
        <b className="block break-words text-[14px] font-semibold">{track.title}</b>
        <span className="meta block">{track.artist}</span>
        {sub}
      </div>
      <ListenLinks track={track} fictional={fictional} from={from} minimal />
      {trailing}
    </div>
  );
}

export function dropKindLabel(d: PublicDrop) {
  return d.kind === "playlist" ? "Playlist Drop" : "Moment Drop";
}

/** Public content of a Drop. Contains only published fields. */
/** `compact` (Explore side panel): the place header above already shows the place, so no hero image. */
export function DropBody({ drop, headingLevel = 2, compactTracks, compact, hideTracks }: { drop: PublicDrop; headingLevel?: 1 | 2; compactTracks?: boolean; compact?: boolean; hideTracks?: boolean }) {
  const { resolveDropPhoto } = useApp();
  const H = headingLevel === 1 ? "h1" : "h2";
  const fictional = false; // sample Drops use real songs with search links
  return (
    <div className="grid gap-4">
      {!compact && (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="eyebrow">
          {drop.place.name}
          {drop.distanceM != null ? ` · ${formatDistance(drop.distanceM)}` : ""}
        </span>
        <span className="tag">{CONTEXT_LABELS[drop.context].label}</span>
      </div>
      )}
      {(!compact || drop.photoPath) && (
      <div className="relative aspect-[2.5/1] overflow-hidden rounded-[16px] bg-soft">
        {drop.photoPath ? (
          <PhotoImg path={drop.photoPath} resolve={resolveDropPhoto} alt={`Photo shared with “${drop.title}”`} className="h-full w-full object-cover" />
        ) : (
          <SongArt seed={drop.id} emotion={drop.emotion} depth={dropDepth(drop)} size="fill" rounded="" />
        )}
      </div>
      )}
      <div>
        <div className="meta">
          {drop.contentSource === "curated" ? (
            <>
              <span className="tag-quiet">Soundscape Picks</span> · Curated for the KAIST beta · {CONTEXT_LABELS[drop.context].label}
            </>
          ) : (
            <>{dropKindLabel(drop)} · {drop.alias || "Anonymous listener"} · {formatDateTime(drop.createdAt)}</>
          )}
          {drop.origin === "sample" && <span className="tag ml-2" style={{ background: "var(--warn-soft)", color: "var(--warn)" }}>Sample · fictional</span>}
        </div>
        <H className={cx("mt-1.5 break-words", headingLevel === 1 ? "text-[34px] sm:text-[42px]" : compact ? "text-[22px]" : "text-[28px]")}>{drop.title}</H>
        {compact && <span className="tag mt-2">{CONTEXT_LABELS[drop.context].label}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {drop.emotion ? <EmotionTag emotion={drop.emotion} /> : <span className="tag">Feeling not shared</span>}
        <span className="meta">
          {drop.items.length === 0 ? "Song not identified" : `${drop.items.length} ${drop.items.length === 1 ? "track" : "tracks"}`}
        </span>
      </div>
      {drop.message && <p className="text-[16px] leading-relaxed">“{drop.message}”</p>}
      {!hideTracks && <div>
        {drop.items.length === 0 ? (
          <p className="meta">The person who left this didn&apos;t know the song. You can keep the moment and identify it later.</p>
        ) : (
          (compactTracks ? drop.items.slice(0, 3) : drop.items).map((t: DropItem, i) => (
            <TrackRow key={t.position} track={t} index={i} emotion={drop.emotion} depth={dropItemDepth(drop, t)} fictional={fictional} from={drop.origin === "sample" ? "sample_drop" : "drop"} />
          ))
        )}
        {compactTracks && drop.items.length > 3 && <p className="meta mt-1">+{drop.items.length - 3} more</p>}
      </div>}
    </div>
  );
}

export function SourceLine({ placeName, alias, droppedAt, curated }: { placeName: string | null; alias: string | null; droppedAt: string | null; curated?: boolean }) {
  return (
    <p className="meta flex items-start gap-1.5">
      <Icon name="compass" className="mt-0.5 h-4 w-4 shrink-0" />
      <span>
        {curated ? (
          <>Picked up from Soundscape Picks · curated for {placeName ?? "a KAIST place"} (KAIST beta). Not a place you visited.</>
        ) : (
          <>
            Discovered on Soundscape · left at {placeName ?? "a shared place"} by {alias || "an anonymous listener"}
            {droppedAt ? ` · ${formatDateTime(droppedAt)}` : ""}. Not a place you visited.
          </>
        )}
      </span>
    </p>
  );
}
