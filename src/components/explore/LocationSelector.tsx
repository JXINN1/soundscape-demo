"use client";

import { useState } from "react";
import { requestPosition } from "@/lib/capture/geolocation";
import { ORIGIN_PRESETS } from "@/lib/places/catalog";
import { useApp, type ExploreOrigin } from "../AppProvider";
import { PinPickerDialog } from "../PinPickerDialog";
import { Icon } from "../ui";

/**
 * Exploration origin: a preset area, the device's current position (asked only when the person taps it),
 * or a manually chosen point. Browsing never requires location permission.
 */
export function LocationSelector({ onChanged }: { onChanged?: (o: ExploreOrigin) => void }) {
  const { origin, setOrigin, toast, log } = useApp();
  const [locating, setLocating] = useState(false);
  const [pinOpen, setPinOpen] = useState(false);

  const apply = (o: ExploreOrigin, how: string) => {
    setOrigin(o);
    log("location_changed", { how });
    onChanged?.(o);
  };

  const useCurrent = async () => {
    setLocating(true);
    const r = await requestPosition(12_000);
    setLocating(false);
    if (r.status === "ok") apply({ kind: "current", name: "Your current location", lat: r.point.lat, lng: r.point.lng }, "current");
    else if (r.status === "denied") toast("Location is blocked for this site. Pick an area or a point on the map instead.");
    else toast("Your position couldn't be found. Pick an area or a point on the map instead.");
  };

  const value = origin.kind === "preset" ? ORIGIN_PRESETS.find((p) => p.name === origin.name)?.id ?? "custom" : "custom";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-1.5 text-[13px] font-semibold">
        <Icon name="pin" className="h-[17px] w-[17px] text-field-muted" />
        <span className="sr-only">Explore location</span>
        <select
          aria-label="Explore location"
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "__current") return void useCurrent();
            if (v === "__pin") return setPinOpen(true);
            const p = ORIGIN_PRESETS.find((x) => x.id === v);
            if (p) apply({ kind: "preset", name: p.name, lat: p.lat, lng: p.lng }, "preset");
          }}
          className="min-h-10 max-w-[230px] rounded-xl border border-field-line bg-field-surface px-2.5 text-[13px] text-field-ink"
        >
          {value === "custom" && <option value="custom">{origin.name}</option>}
          {ORIGIN_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
          <option value="__current">Use my current location…</option>
          <option value="__pin">Choose a point on the map…</option>
        </select>
      </label>
      <button
        type="button"
        onClick={useCurrent}
        disabled={locating}
        className="grid h-10 w-10 place-items-center rounded-xl border border-field-line bg-field-surface text-field-ink disabled:opacity-50"
        aria-label={locating ? "Finding your location" : "Use my current location"}
        title="Use my current location"
      >
        <Icon name="locate" className={locating ? "h-[18px] w-[18px] animate-pulse" : "h-[18px] w-[18px]"} />
      </button>
      <PinPickerDialog
        open={pinOpen}
        initial={null}
        center={{ lat: origin.lat, lng: origin.lng, zoom: 13 }}
        onCancel={() => setPinOpen(false)}
        onConfirm={(p) => {
          setPinOpen(false);
          apply({ kind: "pin", name: "Chosen point", lat: p.lat, lng: p.lng }, "pin");
        }}
      />
    </div>
  );
}
