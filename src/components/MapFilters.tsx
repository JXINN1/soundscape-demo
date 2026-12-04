"use client";

import { useMemo } from "react";
import { EMOTION_STYLES } from "@/lib/domain/emotions";
import { memoryTitle } from "@/lib/domain/drops";
import { formatRadius, RADIUS_OPTIONS } from "@/lib/domain/geo";
import { savedPlaceLabels } from "@/lib/domain/matching";
import { formatDate } from "@/lib/domain/time";
import { EMOTIONS, type PlaceCriterion, type Soundmark } from "@/lib/domain/types";
import { EmotionDot } from "./ui";

/** Feeling filter chips: All · each feeling · Unspecified. Names always visible. */
export function EmotionChips({
  value,
  onChange,
}: {
  value: (typeof EMOTIONS)[number] | "none" | null;
  onChange: (v: (typeof EMOTIONS)[number] | "none" | null) => void;
}) {
  return (
    <div role="group" aria-label="Filter by feeling" className="scroll-x">
      <button type="button" className="chip" aria-pressed={value === null} onClick={() => onChange(null)}>All</button>
      {EMOTIONS.map((e) => (
        <button key={e} type="button" className="chip mood" style={{ ["--mood" as string]: EMOTION_STYLES[e].dot }} aria-pressed={value === e}
          onClick={() => onChange(value === e ? null : e)}>
          <EmotionDot emotion={e} /> {EMOTION_STYLES[e].label}
        </button>
      ))}
      <button type="button" className="chip mood" style={{ ["--mood" as string]: "#9CA3AF" }} aria-pressed={value === "none"} onClick={() => onChange(value === "none" ? null : "none")}>
        <EmotionDot emotion={null} /> Unspecified
      </button>
    </div>
  );
}

/**
 * Place picker: a saved place label, or a saved pin + radius (for coordinates without labels).
 * Never guesses city names from coordinates.
 */
export function PlacePicker({ all, value, onChange, idPrefix }: { all: Soundmark[]; value: PlaceCriterion | null; onChange: (p: PlaceCriterion | null) => void; idPrefix: string }) {
  const labels = useMemo(() => savedPlaceLabels(all), [all]);
  const pins = useMemo(
    () =>
      all.filter((m) => m.location).map((m) => {
        const name = m.placeLabel ?? (m.location!.source === "manual_pin" ? "Unnamed pin" : "Unnamed location");
        return { id: m.id, lat: m.location!.lat, lng: m.location!.lng, name, text: `${name} — ${memoryTitle(m)}, ${formatDate(m.capturedAt)}` };
      }),
    [all],
  );
  const mode = value?.kind ?? "any";
  const selectedPinId = value?.kind === "radius" ? pins.find((p) => Math.abs(p.lat - value.lat) < 1e-9 && Math.abs(p.lng - value.lng) < 1e-9)?.id ?? "" : "";

  return (
    <div className="grid gap-3">
      <div>
        <label htmlFor={`${idPrefix}-place-mode`} className="mb-1.5 block text-[13px] font-semibold">Place</label>
        <select
          id={`${idPrefix}-place-mode`}
          value={mode === "label" ? `label:${(value as { label: string }).label}` : mode}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "any") onChange(null);
            else if (v === "radius") {
              const first = pins[0];
              onChange(first ? { kind: "radius", lat: first.lat, lng: first.lng, radiusM: 1000, anchorLabel: first.name.startsWith("Unnamed") ? null : first.name } : null);
            } else onChange({ kind: "label", label: v.slice(6) });
          }}
          className="input"
        >
          <option value="any">Any place</option>
          {labels.length > 0 && (
            <optgroup label="Saved place names">
              {labels.map((l) => <option key={l.label} value={`label:${l.label}`}>{l.label} ({l.count})</option>)}
            </optgroup>
          )}
          {pins.length > 0 && <option value="radius">Near a saved pin…</option>}
        </select>
      </div>
      {value?.kind === "radius" && (
        <div className="grid gap-2 rounded-2xl bg-soft p-3">
          <label htmlFor={`${idPrefix}-pin`} className="text-[13px] font-semibold">Around this saved pin</label>
          <select id={`${idPrefix}-pin`} value={selectedPinId} className="input text-[14px]"
            onChange={(e) => {
              const p = pins.find((x) => x.id === e.target.value);
              if (p) onChange({ ...value, lat: p.lat, lng: p.lng, anchorLabel: p.name.startsWith("Unnamed") ? null : p.name });
            }}>
            {pins.map((p) => <option key={p.id} value={p.id}>{p.text}</option>)}
          </select>
          <div role="group" aria-label="Distance" className="flex gap-2">
            {RADIUS_OPTIONS.map((r) => (
              <button key={r} type="button" aria-pressed={value.radiusM === r} onClick={() => onChange({ ...value, radiusM: r })} className="chip flex-1 justify-center">
                {formatRadius(r)}
              </button>
            ))}
          </div>
          <p className="meta">Memories without saved coordinates can&apos;t match a distance filter.</p>
        </div>
      )}
    </div>
  );
}
