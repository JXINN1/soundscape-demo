"use client";

import { useMemo } from "react";
import { emotionColor, emotionLabel } from "@/lib/domain/emotions";
import type { TrackEntry } from "@/lib/discovery/entries";
import type { ChartRow, ChartWindow, ContributorRow, FeelingStat } from "@/lib/discovery/rankings";
import type { Emotion } from "@/lib/domain/types";
import { useApp } from "../AppProvider";
import { TrackList } from "../tracks/TrackList";
import { cx } from "../ui";
import { useField } from "./FieldData";

export type ListId = "picks" | "trending" | "picked" | "dropped" | "feeling" | "played" | "opened" | "contributors";

export const LISTS: { id: ListId; label: string; windowed: boolean; definition: string }[] = [
  { id: "picks", label: "Soundscape Picks", windowed: false, definition: "Curated for the KAIST beta, in editorial order. Not popularity, not anyone's visit." },
  { id: "trending", label: "Trending here", windowed: false, definition: "Different listeners who picked up the song in the last 7 days (your own Drops don't count; one listener counts once per song)." },
  { id: "picked", label: "Most picked up", windowed: false, definition: "The same count over all time." },
  { id: "dropped", label: "Most dropped", windowed: true, definition: "Different listeners who left the song at a place (one per listener and place). Starter picks and reposts don't count." },
  { id: "feeling", label: "Top shared feeling", windowed: true, definition: "One feeling per public Drop by listeners (a playlist counts once). Untagged Drops are shown but not in the percentages." },
  { id: "played", label: "Most played in Soundscape", windowed: true, definition: "In-app play starts reported by the official Spotify player (one per listener, song and day). Not completed listens or Spotify-wide plays." },
  { id: "opened", label: "Most opened on Spotify", windowed: true, definition: "Opens of the song's Spotify link from Soundscape (one per listener, song and day). Kept separate from plays." },
  { id: "contributors", label: "Contributors", windowed: false, definition: "Last 30 days: other listeners' pickups per Drop on each contributor's Drops. Ranked from 3 Drops and 3 different collectors. Starter picks never compete." },
];

export const WINDOW_LABEL: Record<ChartWindow, string> = { "7d": "7 days", "30d": "30 days", all: "all time" };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function metricText(list: ListId, v: number, win: ChartWindow, place: boolean): string {
  switch (list) {
    case "trending":
      return `${plural(v, "listener")} · 7 days`;
    case "picked":
      return `${plural(v, "listener")} · all time`;
    case "dropped":
      return `${plural(v, "listener Drop")} · ${WINDOW_LABEL[win]}`;
    case "played":
      return `${plural(v, "play start")}${place ? " here" : ""} · ${WINDOW_LABEL[win]}`;
    case "opened":
      return `${plural(v, "open")} · ${WINDOW_LABEL[win]}`;
    default:
      return "";
  }
}

/** Chart rows → interactive track rows (only rows whose source item is visible in the field). */
export function ChartTracks({ rows, list, win, place, mood, label, empty, from }: {
  rows: ChartRow[]; list: ListId; win: ChartWindow; place: boolean; mood: Emotion | null; label: string; empty: React.ReactNode; from: string;
}) {
  const { entries } = useField();
  const byKey = useMemo(() => new Map(entries.map((e) => [e.key, e])), [entries]);
  const shown = rows
    .filter((r) => !mood || r.item.emotion === mood)
    .map((r) => ({ r, e: byKey.get(`${r.item.dropId}:${r.item.position}`) }))
    .filter((x): x is { r: ChartRow; e: TrackEntry } => !!x.e);
  const value = new Map(shown.map(({ r, e }) => [e.key, r.value]));
  return (
    <TrackList entries={shown.map((x) => x.e)} label={label} ranked from={from} hidePlace={place}
      metric={(e) => metricText(list, value.get(e.key) ?? 0, win, place)} empty={empty} />
  );
}

export function FeelingBars({ stat, win }: { stat: FeelingStat; win: ChartWindow }) {
  const tagged = stat.mix.reduce((n, m) => n + m.count, 0);
  return (
    <div className="grid gap-3">
      <p className="meta">
        {stat.basis === "community"
          ? `${plural(stat.drops, "public Drop")} by listeners · ${WINDOW_LABEL[win]} · ${stat.untagged} without a feeling`
          : `Curated mood mix — the feelings of the ${plural(stat.drops, "starter pick")}, not of people on campus. Listener activity is just getting started.`}
      </p>
      <ul className="grid gap-2" aria-label={stat.basis === "community" ? "Shared feelings" : "Curated mood mix"}>
        {stat.mix.map((m) => {
          const pct = tagged ? Math.round((m.count / tagged) * 100) : 0;
          return (
            <li key={m.emotion} className="grid grid-cols-[96px_1fr_auto] items-center gap-2 text-[13px]">
              <span>{emotionLabel(m.emotion)}</span>
              <span className="h-2.5 overflow-hidden rounded-full bg-soft">
                <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: emotionColor(m.emotion) }} />
              </span>
              <span className="mono text-[12px] text-muted">{pct}% · {m.count}</span>
            </li>
          );
        })}
      </ul>
      {stat.untagged > 0 && <p className="meta">{plural(stat.untagged, stat.basis === "community" ? "Drop" : "pick")} without a feeling (not in the percentages).</p>}
    </div>
  );
}

export function Contributors({ ranked, newcomers }: { ranked: ContributorRow[]; newcomers: number }) {
  const { mode } = useApp();
  return (
    <div className="grid gap-3">
      {ranked.length === 0 ? (
        <p className="empty-note">No ranked contributors yet — a contributor needs 3 Drops picked up by 3 different listeners in 30 days. Activity is just getting started.</p>
      ) : (
        <ol className="grid gap-1.5" aria-label="Contributors, last 30 days">
          {ranked.map((c, i) => (
            <li key={c.contributorId} className="flex min-h-14 items-center gap-3 rounded-xl border border-line bg-surface px-3 py-2">
              <span className="mono w-6 text-center text-[13px] text-muted">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <b className="block truncate text-[14px]">{c.displayName || "Anonymous listener"} <span className="mono text-[11px] font-normal text-muted">#{c.contributorId.slice(-4)}</span></b>
                <span className="text-[12px] text-muted">{plural(c.drops, "Drop")} · {plural(c.collectors, "collector")} · {plural(c.pickups, "pickup")}</span>
              </span>
              <span className="mono text-[13px]">{c.ratio.toFixed(1)} pickups per Drop</span>
            </li>
          ))}
        </ol>
      )}
      {newcomers > 0 && <p className="meta">{plural(newcomers, "newer contributor")} not ranked yet.</p>}
      {mode === "demo" && <p className="meta">Demo mode: only this browser&apos;s activity exists here.</p>}
    </div>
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
