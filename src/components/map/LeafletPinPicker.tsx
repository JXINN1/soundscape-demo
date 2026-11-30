"use client";

import L from "leaflet";
import { useEffect, useRef, useState } from "react";
import { pinPickerHtml } from "@/lib/map/markers";
import { DEFAULT_VIEW, TILE_CONFIG } from "@/lib/map/tiles";

export interface PinPickerProps {
  initial: { lat: number; lng: number } | null;
  center: { lat: number; lng: number; zoom: number } | null;
  onChange: (p: { lat: number; lng: number }) => void;
}

/** Tap/click the map to drop (or move) a manually chosen pin. */
export default function LeafletPinPicker({ initial, center, onChange }: PinPickerProps) {
  const el = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [tilesFailed, setTilesFailed] = useState(false);

  useEffect(() => {
    if (!el.current) return;
    const start = initial ?? center ?? DEFAULT_VIEW;
    const map = L.map(el.current, { zoomControl: true, attributionControl: true }).setView(
      [start.lat, start.lng],
      initial ? 16 : (center?.zoom ?? DEFAULT_VIEW.zoom),
    );
    let loaded = 0;
    let errors = 0;
    L.tileLayer(TILE_CONFIG.url, { attribution: TILE_CONFIG.attribution, maxZoom: TILE_CONFIG.maxZoom })
      .on("tileload", () => {
        loaded++;
        setTilesFailed(false);
      })
      .on("tileerror", () => {
        errors++;
        if (loaded === 0 && errors >= 3) setTilesFailed(true);
      })
      .addTo(map);
    const icon = L.divIcon({ className: "leaflet-div-icon ss-icon", html: pinPickerHtml(), iconSize: [30, 40], iconAnchor: [15, 38] });
    let marker: L.Marker | null = initial ? L.marker([initial.lat, initial.lng], { icon, draggable: true }).addTo(map) : null;
    const place = (ll: L.LatLng) => {
      if (!marker) marker = L.marker(ll, { icon, draggable: true }).addTo(map);
      else marker.setLatLng(ll);
      marker.off("dragend").on("dragend", () => {
        const p = marker!.getLatLng();
        onChangeRef.current({ lat: p.lat, lng: p.lng });
      });
      onChangeRef.current({ lat: ll.lat, lng: ll.lng });
    };
    if (marker) place(marker.getLatLng());
    map.on("click", (e: L.LeafletMouseEvent) => place(e.latlng));
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      map.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="relative h-full w-full">
      <div ref={el} className="geo-map h-full w-full" aria-label="Map. Tap to place a pin." role="application" />
      {tilesFailed && (
        <p className="absolute inset-x-3 top-3 z-[500] rounded-xl bg-surface px-3 py-2 text-xs text-danger shadow">
          Map tiles couldn&apos;t load. You can still tap to place a pin, or save without a location.
        </p>
      )}
    </div>
  );
}
