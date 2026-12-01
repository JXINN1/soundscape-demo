"use client";

import { emotionColor, emotionLabel } from "@/lib/domain/emotions";
import { formatDistance, type PlaceGroup } from "@/lib/domain/drops";
import { cx, EmotionTag, Orb } from "../ui";

/**
 * Place sheet header (design/mood-kit/preview.html, right card): place name, distance · songs, the dominant
 * feeling chip, the MOOD MIX bar (songs per feeling, largest first) and every Drop left here.
 */
export function PlaceSummary({ group, selectedId, onSelect }: { group: PlaceGroup; selectedId: string | null; onSelect: (id: string) => void }) {
  const total = group.mix.reduce((n, m) => n + m.count, 0);
  const songs = group.songs;
  return (
    <section className="grid gap-3" aria-label={`Place: ${group.name}`}>
      <div>
        <div className="eyebrow">Place{group.sample ? " · sample" : ""}</div>
        <h2 className="mt-1 break-words text-[24px]">{group.name}</h2>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-muted">
            {formatDistance(group.distanceM)} · {songs > 0 ? `${songs} ${songs === 1 ? "song" : "songs"}` : `${group.drops.length} ${group.drops.length === 1 ? "moment" : "moments"}`}
          </span>
          <EmotionTag emotion={group.dominant} />
        </div>
      </div>

      <div>
        <div className="mood-mix" role="img" aria-label={`Mood mix: ${group.mix.map((m) => `${emotionLabel(m.emotion)} ${m.count}`).join(", ")}`}>
          {group.mix.map((m) => (
            <span key={m.emotion ?? "unspecified"} style={{ flexGrow: m.count, flexBasis: 0, background: emotionColor(m.emotion) }} />
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="eyebrow">Mood mix</span>
          <span className="mono text-[11px] text-muted">
            {group.mix.map((m) => `${emotionLabel(m.emotion)} ${Math.round((m.count / total) * 100)}%`).join(" · ")}
          </span>
        </div>
      </div>

      <ul className="border-t border-line" aria-label="Drops left here">
        {group.drops.map((d) => {
          const on = d.id === selectedId;
          return (
            <li key={d.id}>
              <button type="button" onClick={() => onSelect(d.id)} aria-current={on}
                className={cx("flex min-h-[60px] w-full items-center gap-3 border-b border-line py-2 text-left transition-colors", on ? "" : "opacity-80 hover:opacity-100")}>
                <Orb emotion={d.emotion} seed={d.id} size={44} />
                <span className="min-w-0 flex-1">
                  <b className={cx("block truncate text-[14.5px] font-semibold", on && "underline decoration-1 underline-offset-4")}>{d.title}</b>
                  <span className="block truncate text-[12.5px] text-muted">{emotionLabel(d.emotion)} · {d.alias || "Anonymous listener"}</span>
                </span>
                <span className="mono shrink-0 text-[12px] text-muted">
                  {d.items.length > 0 ? `${d.items.length} ${d.items.length === 1 ? "song" : "songs"}` : "moment"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
