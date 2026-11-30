"use client";

import { formatRadius } from "@/lib/domain/geo";
import { PLACE_LABEL_MAX, type GeoPoint } from "@/lib/domain/types";
import { cx, Icon } from "./ui";

export type LocStatus = "idle" | "locating" | "ok" | "denied" | "unavailable" | "timeout" | "manual" | "none";

export function locationLine(status: LocStatus, point: GeoPoint | null): { text: string; tone: "ok" | "muted" | "warn" } {
  if (point?.source === "manual_pin") return { text: "Manually placed pin", tone: "ok" };
  if (point?.source === "device") {
    return {
      text: point.accuracy != null ? `Current location saved (±${formatRadius(Math.max(5, point.accuracy))})` : "Current location saved",
      tone: "ok",
    };
  }
  switch (status) {
    case "locating":
      return { text: "Finding your location…", tone: "muted" };
    case "denied":
      return { text: "Location access is blocked. Choose a spot on the map, or save without a location.", tone: "warn" };
    case "timeout":
      return { text: "Location took too long. Try again, choose on the map, or save without it.", tone: "warn" };
    case "unavailable":
      return { text: "Location isn't available. Choose on the map, or save without it.", tone: "warn" };
    case "none":
      return { text: "No location — this memory will appear in your Unplaced list.", tone: "muted" };
    default:
      return { text: "No location yet.", tone: "muted" };
  }
}

export function PlaceLabelInput({
  value,
  onChange,
  suggestions,
  id = "place-label",
}: {
  value: string;
  onChange: (v: string) => void;
  suggestions: string[];
  id?: string;
}) {
  const shown = suggestions.filter((s) => s.toLowerCase() !== value.trim().toLowerCase()).slice(0, 6);
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-ink">
        Place name <span className="font-normal text-muted">(optional)</span>
      </label>
      <div className="relative">
        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted">
          <Icon name="pin" className="h-[18px] w-[18px]" />
        </span>
        <input
          id={id}
          value={value}
          maxLength={PLACE_LABEL_MAX}
          onChange={(e) => onChange(e.target.value)}
          placeholder="e.g. Seongsu, Seoul or a café name"
          className="min-h-12 w-full rounded-2xl border border-line bg-white pl-10 pr-3 text-[15px] placeholder:text-muted/70"
          autoComplete="off"
        />
      </div>
      <p className="mt-1 text-xs text-muted">A label you choose. Coordinates are stored separately and aren&apos;t turned into a place name.</p>
      {shown.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2" aria-label="Previously saved place names">
          {shown.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChange(s)}
              className={cx("min-h-9 rounded-full border border-line bg-white px-3 text-[13px] font-medium hover:border-brand")}
            >
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
