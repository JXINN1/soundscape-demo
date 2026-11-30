"use client";

import { useEffect, useMemo, useState } from "react";
import { emotionColor, emotionLabel } from "@/lib/domain/emotions";
import { formatDistance, type PlaceGroup } from "@/lib/domain/drops";
import { FIELD_DESKTOP, FIELD_MOBILE, fieldGeometry, layoutField, MAX_FIELD_MARKERS, radialT, ringLabelAnchor, shortLabel, type FieldSize } from "@/lib/domain/fieldLayout";

/**
 * Abstract, distance-based Sound Field. Center = exploration origin. Ellipse bands = share of the selected
 * radius (real straight-line distance). Angles are arranged for legibility — NOT compass direction.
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
      <defs>
        <radialGradient id="ss-fieldglow">
          <stop stopColor="var(--field-glow)" stopOpacity=".12" />
          <stop offset="1" stopColor="var(--field)" stopOpacity="0" />
        </radialGradient>
        <pattern id="ss-texture" width="19" height="19" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r=".6" fill="var(--field-ring)" opacity=".12" />
        </pattern>
      </defs>
      <rect width={size.w} height={size.h} fill="var(--field)" />
      <rect width={size.w} height={size.h} fill="url(#ss-texture)" />
      <ellipse cx={g.cx} cy={g.cy} rx={g.radii(1.05).rx} ry={g.radii(1.05).ry} fill="url(#ss-fieldglow)" />
      {[0.25, 0.5, 0.75, 1].map((t) => {
        const r = g.radii(radialT(t, 1));
        return (
          <g key={t}>
            <ellipse
              cx={g.cx}
              cy={g.cy}
              rx={r.rx}
              ry={r.ry}
              fill="none"
              stroke="var(--field-ring)"
              strokeOpacity={t === 1 ? 0.38 : 0.22}
              strokeWidth={1.1}
              strokeDasharray={t === 1 ? undefined : "2 6"}
            />
            <text x={ringLabelAnchor(size, radialT(t, 1)).x} y={ringLabelAnchor(size, radialT(t, 1)).y} fontSize="10" fill="var(--field-muted)">
              {formatDistance(radiusM * t)}
            </text>
          </g>
        );
      })}
      <text x="20" y="28" fontSize="11" letterSpacing="1.3" fill="var(--field-muted)">
        {sample ? "SAMPLE FIELD / FICTIONAL" : "SOUND FIELD / NEARBY"}
      </text>
      <text x={size.w - 20} y="28" fontSize="11" textAnchor="end" fill="var(--field-muted)">
        {formatDistance(radiusM)} radius
      </text>

      <g aria-hidden>
        <circle cx={g.cx} cy={g.cy} r="20" fill="var(--origin)" opacity=".09" />
        <circle cx={g.cx} cy={g.cy} r="9" fill="var(--origin)" opacity=".2" />
        <circle cx={g.cx} cy={g.cy} r="4.5" fill="var(--origin)" />
      </g>

      {ordered.map((p) => {
        const grp = byKey.get(p.key)!;
        return <PlaceMarker key={p.key} x={p.x} y={p.y} labelW={p.labelW} group={grp} selected={p.key === selectedKey} onSelect={() => onSelect(p.key)} />;
      })}

      <text x="20" y={size.h - 14} fontSize="10.5" fill="var(--field-muted)">
        {size.w < 500 ? "● Center = reference point · distance real · direction arranged" : `● Center = ${truncate(originName, 26)} · distance is real, direction is arranged · not a navigation map`}
      </text>
      {hidden > 0 && (
        <text x={size.w - 20} y={size.h - 30} fontSize="10.5" textAnchor="end" fill="var(--field-muted)">
          +{hidden} more places in the list
        </text>
      )}
    </svg>
  );
}

function PlaceMarker({
  x, y, labelW, group, selected, onSelect,
}: { x: number; y: number; labelW: number; group: PlaceGroup; selected: boolean; onSelect: () => void }) {
  const c = emotionColor(group.dominant);
  const count = group.drops.length;
  const feeling = group.mixed ? "mixed feelings" : emotionLabel(group.dominant);
  const label = truncate(shortLabel(group.name), 24);
  const arcs = group.mixed ? ringSegments(group.mix, 35) : null;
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
      <circle className="halo" r="47" fill={c} />
      {arcs ? (
        arcs.map((a, i) => <path key={i} d={a.d} fill="none" stroke={a.color} strokeWidth="4" strokeLinecap="butt" />)
      ) : (
        <circle r="35" fill="none" stroke={c} strokeOpacity=".22" strokeWidth="1" />
      )}
      <circle className="focus-ring" r="41" fill="none" stroke="transparent" />
      {count > 1 && <circle cx="8" cy="-6" r="28" fill="var(--disc)" stroke={c} strokeOpacity=".8" />}
      <circle className="hit" r="29" fill={c} stroke={c} strokeWidth="1.2" />
      <circle r="23" fill="var(--disc)" />
      <path d="M0 -23A23 23 0 0 1 23 0H0Z" fill={c} />
      {[10, 15, 20].map((r) => (
        <circle key={r} r={r} fill="none" stroke={c} strokeOpacity=".6" strokeWidth=".8" />
      ))}
      <circle r="5" fill="var(--disc-center)" />
      <circle r="2" fill="var(--disc)" />
      {count > 1 && (
        <g>
          <circle cx="24" cy="-22" r="11" fill="var(--count-bg)" />
          <text x="24" y="-18" fontSize="11.5" textAnchor="middle" fill="var(--count-ink)" fontWeight="700">
            {count}
          </text>
        </g>
      )}
      <rect x={-labelW / 2} y="37" width={labelW} height="22" rx="9" fill="var(--field-label)" stroke="var(--field-line)" strokeWidth=".8" />
      <text y="52.5" textAnchor="middle" fontSize="13.5" fontWeight="600" fill="var(--field-ink)">
        {label}
      </text>
      <text y="71" textAnchor="middle" fontSize="11" fill="var(--field-muted)">
        {formatDistance(group.distanceM)}
        {group.mixed ? " · mixed" : ""}
      </text>
    </g>
  );
}

/** Proportional colored arcs around a marker (multicolor rule for places with several recorded feelings). */
function ringSegments(mix: PlaceGroup["mix"], r: number) {
  const total = mix.reduce((a, m) => a + m.count, 0);
  let acc = 0;
  return mix.map((m) => {
    const start = (acc / total) * Math.PI * 2 - Math.PI / 2;
    acc += m.count;
    const end = (acc / total) * Math.PI * 2 - Math.PI / 2 - 0.06;
    const large = end - start > Math.PI ? 1 : 0;
    const p = (a: number) => `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
    return { color: emotionColor(m.emotion), d: `M${p(start)}A${r} ${r} 0 ${large} 1 ${p(end)}` };
  });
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
