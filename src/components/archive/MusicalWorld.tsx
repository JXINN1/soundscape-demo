"use client";

import { emotionColor, emotionLabel } from "@/lib/domain/emotions";
import { hashString } from "@/lib/domain/fieldLayout";
import { EMOTIONS, type Emotion, type Soundmark } from "@/lib/domain/types";

export type WorldKey = Emotion | "none";
export const WORLD_KEYS: WorldKey[] = [...EMOTIONS, "none"];

/**
 * My Musical World — the person's own memories grouped by the feelings THEY recorded. Not geography and not
 * an assessment of their emotional state. Cluster size grows with the number of memories.
 */
export function MusicalWorld({
  memories,
  selected,
  onSelect,
  compact,
}: {
  memories: Soundmark[];
  selected: WorldKey | null;
  onSelect: (k: WorldKey) => void;
  compact?: boolean;
}) {
  const W = 640;
  const H = compact ? 400 : 460;
  const groups = WORLD_KEYS.map((k) => ({ k, items: memories.filter((m) => (m.emotion ?? "none") === k) })).filter((g) => g.items.length > 0);
  const max = Math.max(1, ...groups.map((g) => g.items.length));
  // Clusters sit in one or two staggered rows (honeycomb). Row spacing (150) and slot spacing (160) leave room
  // for the largest halo plus its two-line label, so clusters never cover each other's names.
  const TOP = 88; // caption + largest halo
  const BOTTOM = H - 104; // largest label + caption
  const cx = W / 2;
  const cy = (TOP + BOTTOM) / 2;
  const rows = groups.length <= 3 ? [groups.length] : [Math.floor(groups.length / 2), Math.ceil(groups.length / 2)];
  const slots: { x: number; y: number }[] = [];
  rows.forEach((count, ri) => {
    const y = rows.length === 1 ? cy : cy + (ri === 0 ? -75 : 75);
    for (let i = 0; i < count; i++) slots.push({ x: cx + (i - (count - 1) / 2) * 160, y });
  });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full rounded-[16px]" role="group" aria-label="My Musical World: your memories grouped by the feelings you recorded">
      <rect width={W} height={H} fill="var(--field)" />
      {[0.55, 1].map((t) => (
        <ellipse key={t} cx={cx} cy={cy} rx={290 * t} ry={(H / 2 - 40) * t} fill="none" stroke="var(--field-ring)" strokeOpacity=".22" strokeDasharray="2 6" />
      ))}
      <text x="18" y="26" fontSize="11" letterSpacing="1.2" fill="var(--field-muted)">MY MUSICAL WORLD · FEELINGS YOU RECORDED</text>
      {groups.length === 0 && (
        <text x={cx} y={cy} textAnchor="middle" fontSize="14" fill="var(--field-muted)">Save memories with a feeling to see your world take shape.</text>
      )}
      {groups.map((g, i) => {
        const jitter = (hashString(g.k) % 13) - 6; // small, deterministic, keeps the rows from feeling like a grid
        const x = slots[i].x;
        const y = slots[i].y + jitter;
        const r = 16 + 18 * Math.sqrt(g.items.length / max);
        const c = emotionColor(g.k === "none" ? null : g.k);
        const label = g.k === "none" ? "Unspecified" : emotionLabel(g.k);
        const sel = selected === g.k;
        const songs = g.items.slice(0, 7);
        return (
          <g
            key={g.k}
            className={`field-marker${sel ? " is-selected" : ""}`}
            role="button"
            tabIndex={0}
            aria-pressed={sel}
            aria-label={`${label}: ${g.items.length} ${g.items.length === 1 ? "memory" : "memories"}`}
            transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}
            onClick={() => onSelect(g.k)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onSelect(g.k);
              }
            }}
          >
            <circle className="halo" r={r + 14} fill={c} />
            <circle className="focus-ring" r={r + 17} fill="none" stroke="transparent" />
            {songs.map((m, j) => {
              const h = hashString(m.id);
              const aa = (j / songs.length) * Math.PI * 2 + (h % 30) / 30;
              const rr = r + 3 + (h % 5);
              return <circle key={m.id} cx={Math.cos(aa) * rr} cy={Math.sin(aa) * rr} r="5" fill="var(--disc)" stroke={c} strokeWidth="1.4" />;
            })}
            <circle className="hit" r={r} fill={c} stroke={c} strokeWidth="1.2" />
            <circle r={r * 0.72} fill="var(--disc)" />
            <path d={`M0 ${-r * 0.72}A${r * 0.72} ${r * 0.72} 0 0 1 ${r * 0.72} 0H0Z`} fill={c} />
            <circle r="4" fill="var(--disc-center)" />
            <text y={r + 30} textAnchor="middle" fontSize="13.5" fontWeight="650" fill="var(--field-ink)">{label}</text>
            <text y={r + 45} textAnchor="middle" fontSize="11.5" fill="var(--field-muted)">
              {g.items.length} {g.items.length === 1 ? "memory" : "memories"}
            </text>
          </g>
        );
      })}
      <text x="18" y={H - 14} fontSize="10.5" fill="var(--field-muted)">Feeling clusters · not geography · not an assessment of you</text>
    </svg>
  );
}
