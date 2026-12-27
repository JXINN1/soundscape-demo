"use client";

import { useMemo } from "react";
import { emotionColor, emotionLabel } from "@/lib/domain/emotions";
import type { TrackEntry } from "@/lib/discovery/entries";
import type { ChartRow, ChartWindow, FeelingStat } from "@/lib/discovery/rankings";
import type { Emotion } from "@/lib/domain/types";
import { TrackList } from "../tracks/TrackList";
import { cx } from "../ui";
import { useField } from "./FieldData";

export type ListId = "trending" | "picked" | "dropped" | "feeling" | "played" | "opened";

export const LISTS: { id: ListId; label: string; windowed: boolean; definition: string }[] = [
  { id: "trending", label: "Trending here", windowed: false, definition: "Different listeners who picked up the song in the last 7 days (your own Drops don't count; one listener counts once per song)." },
  { id: "picked", label: "Most picked up", windowed: false, definition: "The same count over all time." },
  { id: "dropped", label: "Most dropped", windowed: true, definition: "Different listeners who left the song at a place (one per listener and place). Reposts don't count." },
  { id: "feeling", label: "Top shared feeling", windowed: false, definition: "The feelings shared with songs on the KAIST map." },
  { id: "played", label: "Most played in Soundscape", windowed: false, definition: "Songs started most in the Soundscape player — the latest plays first among equals." },
  { id: "opened", label: "Most opened on Spotify", windowed: false, definition: "Songs people opened most on Spotify from Soundscape — the longest-loved first among equals." },
];

export const WINDOW_LABEL: Record<ChartWindow, string> = { "7d": "7 days", "30d": "30 days", all: "all time" };

/** Lists are shown in rank order without per-song counts. */
export function metricText(_list: ListId, _v: number, _win: ChartWindow, _place: boolean): string {
  return "";
}

/** Chart rows → interactive track rows (only rows whose source item is visible in the field). */
export function ChartTracks({ rows, list, win, place, mood, label, empty, from }: {
  rows: ChartRow[]; list: ListId; win: ChartWindow; place: boolean; mood: Emotion | null; label: string; empty: React.ReactNode; from: string;
}) {
  const { entries } = useField();
  const byKey = useMemo(() => new Map(entries.map((e) => [e.key, e])), [entries]);
  // equal counts: plays show the most recent first, Spotify opens the earliest (longest-loved) first
  const ordered = list === "opened" ? [...rows].sort((a, b) => b.value - a.value || a.latestAt.localeCompare(b.latestAt)) : rows;
  const shown = ordered
    .filter((r) => !mood || r.item.emotion === mood)
    .map((r) => ({ r, e: byKey.get(`${r.item.dropId}:${r.item.position}`) }))
    .filter((x): x is { r: ChartRow; e: TrackEntry } => !!x.e);
  const value = new Map(shown.map(({ r, e }) => [e.key, r.value]));
  return (
    <TrackList entries={shown.map((x) => x.e)} label={label} ranked from={from} hidePlace={place}
      metric={(e) => metricText(list, value.get(e.key) ?? 0, win, place) || null} empty={empty} />
  );
}

export function FeelingBars({ stat }: { stat: FeelingStat; win?: ChartWindow }) {
  const tagged = stat.mix.reduce((n, m) => n + m.count, 0);
  return (
    <ul className="grid gap-2" aria-label="Shared feelings">
      {stat.mix.map((m) => {
        const pct = tagged ? Math.round((m.count / tagged) * 100) : 0;
        return (
          <li key={m.emotion} className="grid grid-cols-[96px_1fr_auto] items-center gap-2 text-[13px]">
            <span>{emotionLabel(m.emotion)}</span>
            <span className="h-2.5 overflow-hidden rounded-full bg-soft">
              <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: emotionColor(m.emotion) }} />
            </span>
            <span className="mono text-[12px] text-muted">{pct}%</span>
          </li>
        );
      })}
    </ul>
  );
}

export function ListTabs({ value, onChange, className }: { value: ListId; onChange: (l: ListId) => void; className?: string }) {
  return (
    <div className={cx("scroll-x", className)} role="tablist" aria-label="Lists">
      {LISTS.map((l) => (
        <button key={l.id} type="button" role="tab" aria-selected={value === l.id} className="chip" aria-pressed={value === l.id} onClick={() => onChange(l.id)}>
          {l.label}
        </button>
      ))}
    </div>
  );
}
