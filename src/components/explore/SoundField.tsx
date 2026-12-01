"use client";

import { useEffect, useMemo, useState } from "react";
import { emotionColor, emotionKey, emotionLabel, orbHref, variantFor } from "@/lib/domain/emotions";
import { formatDistance, type PlaceGroup } from "@/lib/domain/drops";
import {
  FIELD_DESKTOP, FIELD_MOBILE, fieldGeometry, layoutField, MARKER, MAX_FIELD_MARKERS, radialT, ringLabelAnchor, shortLabel, type FieldSize,
} from "@/lib/domain/fieldLayout";

/**
 * Abstract, distance-based Sound Field. Center = exploration origin. Ellipse bands = share of the selected
 * radius (real straight-line distance). Angles are arranged for legibility — NOT compass direction.
 * Each place shows the mood orb of its most-recorded feeling (design/mood-kit/HANDOFF.md §4).
 */
export function SoundField({
  groups,
  radiusM,
  originName,
  selectedKey,
  onSelect,
  sample,
}: {
  groups: PlaceGroup[];
  radiusM: number;
  originName: string;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  sample: boolean;
}) {
  const size = useFieldSize();
  const dpr = useDpr();
  const g = fieldGeometry(size);
  const points = useMemo(
    () => layoutField(groups.map((x) => ({ key: x.key, distanceM: x.distanceM, label: shortLabel(x.name) })), radiusM, size),
    [groups, radiusM, size],
  );
  const byKey = new Map(groups.map((x) => [x.key, x]));
  const hidden = Math.max(0, groups.length - MAX_FIELD_MARKERS);
  // draw the selected marker last so it sits on top
  const ordered = [...points].sort((a, b) => Number(a.key === selectedKey) - Number(b.key === selectedKey));

  return (
    <svg
      viewBox={`0 0 ${size.w} ${size.h}`}
      className="block h-auto w-full"
      role="group"
      aria-label={`Sound Field around ${originName}, ${formatDistance(radiusM)} radius. Distance from the center is real; direction is not geographic.`}
    >
      <rect width={size.w} height={size.h} fill="var(--field)" />
      {[0.25, 0.5, 0.75, 1].map((t) => {
        const r = g.radii(radialT(t, 1));
        const a = ringLabelAnchor(size, radialT(t, 1));
        return (
          <g key={t}>
            <ellipse cx={g.cx} cy={g.cy} rx={r.rx} ry={r.ry} fill="none" stroke="var(--map-ring)" strokeWidth={1}
              strokeDasharray={t === 1 ? undefined : "3 5"} />
            <text x={a.x} y={a.y} fontSize="10" fill="var(--field-muted)" fontFamily="var(--font-mono)">
              {formatDistance(radiusM * t)}
            </text>
          </g>
        );
      })}
      <text x="20" y="28" fontSize="10.5" letterSpacing="1.3" fill="var(--field-muted)" fontFamily="var(--font-mono)">
        {sample ? "SAMPLE FIELD / FICTIONAL" : "SOUND FIELD / NEARBY"}
      </text>
      <text x={size.w - 20} y="28" fontSize="10.5" textAnchor="end" fill="var(--field-muted)" fontFamily="var(--font-mono)">
        {formatDistance(radiusM)} radius
      </text>

      <g aria-hidden>
        <circle cx={g.cx} cy={g.cy} r="14" fill="var(--pin-halo)" />
        <circle cx={g.cx} cy={g.cy} r="5" fill="var(--text)" />
      </g>

      {ordered.map((p) => {
        const grp = byKey.get(p.key)!;
        return (
          <PlaceMarker key={p.key} x={p.x} y={p.y} labelW={p.labelW} group={grp} dpr={dpr} selected={p.key === selectedKey} onSelect={() => onSelect(p.key)} />
        );
      })}

      <text x="20" y={size.h - 14} fontSize="10" fill="var(--field-muted)" fontFamily="var(--font-mono)">
        {size.w < 500 ? "● center · distance real · direction arranged" : `● ${truncate(originName, 26)} · distance is real, direction is arranged`}
      </text>
      {hidden > 0 && (
        <text x={size.w - 20} y={size.h - 30} fontSize="10" textAnchor="end" fill="var(--field-muted)" fontFamily="var(--font-mono)">
          +{hidden} more places in the list
        </text>
      )}
    </svg>
  );
}

function PlaceMarker({
  x, y, labelW, group, dpr, selected, onSelect,
}: { x: number; y: number; labelW: number; group: PlaceGroup; dpr: number; selected: boolean; onSelect: () => void }) {
  const key = emotionKey(group.dominant);
  const count = group.drops.length;
  const feeling = emotionLabel(group.dominant) + (group.mixed ? ", mixed feelings" : "");
  const label = truncate(shortLabel(group.name), 24);
  const orb = MARKER.orb;
  return (
    <g
      className={`field-marker${selected ? " is-selected" : ""}`}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${group.name}, ${formatDistance(group.distanceM)}, ${count} ${count === 1 ? "Drop" : "Drops"}, ${feeling}${group.sample ? ", sample" : ""}`}
      transform={`translate(${x} ${y})`}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
    >
      <circle className="halo" r={MARKER.halo} />
      <circle className="sel-ring" r={MARKER.halo + 2} stroke={emotionColor(group.dominant)} />
      <circle className="focus-ring" r={MARKER.halo + 6} fill="none" stroke="transparent" />
      {/* Designer orb (grain + colour baked in). Square, centred, uncropped; no filter/blend/opacity. */}
      <image href={orbHref(key, variantFor(group.key, key), orb, dpr)} x={-orb / 2} y={-orb / 2} width={orb} height={orb} />
      <rect x={-labelW / 2} y={MARKER.labelTop} width={labelW} height="22" rx="10" fill="var(--field-label)" stroke="var(--line)" strokeWidth="1" />
      <text y={MARKER.labelTop + 15} textAnchor="middle" fontSize="12.5" fontWeight="600" fill="var(--field-ink)">
        {label}
      </text>
      <text y={MARKER.labelTop + 34} textAnchor="middle" fontSize="10.5" fill="var(--field-muted)">
        {formatDistance(group.distanceM)}
      </text>
    </g>
  );
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

function useFieldSize(): FieldSize {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const on = () => setMobile(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return mobile ? FIELD_MOBILE : FIELD_DESKTOP;
}

/** devicePixelRatio, so retina screens load the @2x/@3x orb (SVG <image> has no srcset). */
function useDpr(): number {
  const [dpr, setDpr] = useState(2);
  useEffect(() => {
    const on = () => setDpr(window.devicePixelRatio || 1);
    on();
    const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return dpr;
}
