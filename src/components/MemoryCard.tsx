"use client";

import { emotionLabel } from "@/lib/domain/emotions";
import Link from "next/link";
import { memoryTitle } from "@/lib/domain/drops";
import { formatRadius } from "@/lib/domain/geo";
import { formatDateTime } from "@/lib/domain/time";
import type { Soundmark } from "@/lib/domain/types";
import { useApp } from "./AppProvider";
import { ListenLinks } from "./ListenLinks";
import { cx, EmotionDot, EmotionTag, Icon, PhotoImg, SongArt } from "./ui";
import { memoryDepth } from "@/lib/mood/intensity";

export function placeText(m: Soundmark): string {
  if (m.pickup) return `From ${m.pickup.placeName ?? "a shared Drop"}`;
  if (m.placeLabel) return m.placeLabel;
  if (m.location?.source === "manual_pin") return "Pinned on map (no place name)";
  if (m.location) return `Saved location${m.location.accuracy ? ` (±${formatRadius(m.location.accuracy)})` : ""}`;
  return "Unplaced";
}

export function originText(m: Soundmark): string {
  if (m.pickup) return `Picked up${m.pickup.contentSource === "curated" ? " · Soundscape Picks" : m.pickup.alias ? ` · ${m.pickup.alias}` : ""}${m.pickup.placeName ? ` · ${m.pickup.placeName.replace(/ · KAIST$/, "")}` : ""}${m.collection === "sample" ? " · sample" : ""}`;
  if (m.captureSource === "later" || !m.track) return "Song not identified yet";
  if (m.captureSource === "sample") return "Sample memory";
  return "My moment";
}

/** Compact archive row (Field 04 memory-card). */
export function MemoryRow({ m, href, className, trailing }: { m: Soundmark; href?: string; className?: string; trailing?: React.ReactNode }) {
  const { resolvePhoto } = useApp();
  const cls = cx("grid min-h-[76px] w-full grid-cols-[58px_minmax(0,1fr)_auto] items-center gap-3 border-b border-line py-2.5 text-left last:border-b-0", className);
  const body = (
    <>
      {m.photoPath ? (
        <PhotoImg path={m.photoPath} resolve={resolvePhoto} alt="" className="h-[58px] w-[58px] rounded-[9px] object-cover" />
      ) : (
        <SongArt track={m.track} seed={m.id} emotion={m.emotion} depth={memoryDepth(m)} size={58} rounded="rounded-[9px]" />
      )}
      <div className="min-w-0">
        <b className="block break-words text-[15px] font-semibold leading-snug">{memoryTitle(m)}</b>
        {m.track && m.memoryTitle && <span className="block truncate text-[12.5px] text-muted">{m.track.title} — {m.track.artist}</span>}
        <span className="meta block">
          {placeText(m)} · <span className="inline-flex items-center gap-1"><EmotionDot emotion={m.emotion} size={8} />{emotionLabel(m.emotion)}</span>
          <br />
          {originText(m)} · {formatDateTime(m.capturedAt).replace(/ at /, ", ")}
        </span>
      </div>
      <span className="flex items-center gap-1">
        {trailing}
        <Icon name="chevron" className="h-4 w-4 text-muted" />
      </span>
    </>
  );
  return href ? <Link href={href} className={cls}>{body}</Link> : <div className={cls}>{body}</div>;
}

/** Rich detail used by the personal map's bottom sheet. */
export function MemorySummary({ m, from }: { m: Soundmark; from: string }) {
  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-3.5">
        <SongArt track={m.track} seed={m.id} emotion={m.emotion} depth={memoryDepth(m)} size={64} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[18px] font-semibold">{memoryTitle(m)}</p>
          <p className="truncate text-[14px] text-muted">{m.track ? `${m.track.title} — ${m.track.artist}` : "Song not identified yet"}</p>
        </div>
      </div>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 text-[14px]">
          <p className="flex items-center gap-1.5 font-medium"><Icon name="pin" className="h-4 w-4 shrink-0 text-muted" /><span className="truncate">{placeText(m)}</span></p>
          <p className="meta ml-[22px]">{formatDateTime(m.capturedAt)}</p>
        </div>
        <EmotionTag emotion={m.emotion} />
      </div>
      {m.note && <p className="flex gap-1.5 text-[14px] leading-relaxed"><Icon name="note" className="mt-0.5 h-4 w-4 shrink-0 text-muted" /><span>{m.note}</span></p>}
      <div className="flex flex-wrap items-center gap-2">
        <ListenLinks track={m.track} fictional={m.captureSource === "sample" && !m.pickup} from={from} compact />
        <Link href={`/memory/${m.id}`} className="btn btn-sm">Revisit memory <Icon name="chevron" className="h-4 w-4" /></Link>
      </div>
    </div>
  );
}
