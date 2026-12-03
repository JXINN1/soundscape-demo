"use client";

import { emotionLabel } from "@/lib/domain/emotions";
import { core, depthFor, moodKey } from "@/lib/mood/rules";
import { SvgOrb } from "../ui";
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
        <ellipse key={t} cx={cx} cy={cy} rx={290 * t} ry={(H / 2 - 40) * t} fill="none" stroke="var(--map-ring)" strokeDasharray="3 5" />
      ))}
      <text x="18" y="26" fontSize="10.5" letterSpacing="1.2" fill="var(--field-muted)" fontFamily="var(--font-mono)">MY MUSICAL WORLD · FEELINGS YOU RECORDED</text>
      {groups.length === 0 && (
        <text x={cx} y={cy} textAnchor="middle" fontSize="14" fill="var(--field-muted)">Save memories with a feeling to see your world take shape.</text>
      )}
      {groups.map((g, i) => {
        const jitter = (hashString(g.k) % 13) - 6; // small, deterministic, keeps the rows from feeling like a grid
        const x = slots[i].x;
        const y = slots[i].y + jitter;
        const r = 16 + 18 * Math.sqrt(g.items.length / max);
        const label = g.k === "none" ? "Unspecified" : emotionLabel(g.k);
        const sel = selected === g.k;
        const emo = g.k === "none" ? null : g.k;
        const depth = depthFor(g.items.length, g.items.length / Math.max(1, memories.length));
        const orb = Math.round(((r + 8) * 2) / 0.867);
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
            <circle className="halo" r={r + 14} />
            <circle className="sel-ring" r={r + 16} stroke={core(moodKey(emo), depth)} />
            <circle className="focus-ring" r={r + 19} fill="none" stroke="transparent" />
            {/* mood orb: the body fills 87 % of the square, so size the square to the cluster radius */}
            <SvgOrb emotion={emo} depth={depth} size={orb} />
            <text y={r + 30} textAnchor="middle" fontSize="13.5" fontWeight="650" fill="var(--field-ink)">{label}</text>
            <text y={r + 45} textAnchor="middle" fontSize="11.5" fill="var(--field-muted)">
              {g.items.length} {g.items.length === 1 ? "memory" : "memories"}
            </text>
          </g>
        );
      })}
      <text x="18" y={H - 14} fontSize="10" fill="var(--field-muted)" fontFamily="var(--font-mono)">Feeling clusters · not geography · not an assessment of you</text>
    </svg>
  );
}
