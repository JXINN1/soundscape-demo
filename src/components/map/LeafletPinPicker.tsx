"use client";

import L from "leaflet";
import { useEffect, useRef, useState } from "react";
import { requestPosition } from "@/lib/capture/geolocation";
import { pinPickerHtml } from "@/lib/map/markers";
import { DEFAULT_VIEW } from "@/lib/map/tiles";
import { tonedTileLayer } from "@/lib/map/tonedTiles";
import { Icon } from "../ui";

export interface PinPickerProps {
  initial: { lat: number; lng: number } | null;
  center: { lat: number; lng: number; zoom: number } | null;
  onChange: (p: { lat: number; lng: number }) => void;
}

type LocateState = { kind: "idle" } | { kind: "busy" } | { kind: "error"; message: string };

/**
 * Tap/click the map to drop (or move) a manually chosen pin — or press "My location" to put the pin where the
 * device is (asked only when pressed; the position is used for this pin only, nothing else is stored). The pin
 * stays draggable either way.
 */
export default function LeafletPinPicker({ initial, center, onChange }: PinPickerProps) {
  const el = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const mapRef = useRef<L.Map | null>(null);
  const placeRef = useRef<((ll: L.LatLng) => void) | null>(null);
  const [tilesFailed, setTilesFailed] = useState(false);
  const [locate, setLocate] = useState<LocateState>({ kind: "idle" });

  useEffect(() => {
    if (!el.current) return;
    const start = initial ?? center ?? DEFAULT_VIEW;
    const map = L.map(el.current, { zoomControl: true, attributionControl: true }).setView(
      [start.lat, start.lng],
      initial ? 16 : (center?.zoom ?? DEFAULT_VIEW.zoom),
    );
    mapRef.current = map;
    let loaded = 0;
    let errors = 0;
    tonedTileLayer()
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
    placeRef.current = place;
    if (marker) place(marker.getLatLng());
    map.on("click", (e: L.LeafletMouseEvent) => {
      setLocate({ kind: "idle" });
      place(e.latlng);
    });
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      placeRef.current = null;
      mapRef.current = null;
      map.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const locateMe = async () => {
    if (locate.kind === "busy") return;
    setLocate({ kind: "busy" });
    const r = await requestPosition();
    const map = mapRef.current;
    if (!map || !placeRef.current) return;
    if (r.status === "ok") {
      const ll = L.latLng(r.point.lat, r.point.lng);
      placeRef.current(ll);
      map.setView(ll, Math.max(map.getZoom(), 17), { animate: true });
      setLocate({ kind: "idle" });
    } else {
      setLocate({
        kind: "error",
        message:
          r.status === "denied"
            ? "Location is off for this site. Tap the map to place the pin instead."
            : r.status === "timeout"
              ? "Your location took too long. Try again, or tap the map."
              : `${r.message} Tap the map to place the pin.`,
      });
    }
  };

  return (
    <div className="relative h-full w-full">
      <div ref={el} className="geo-map h-full w-full" aria-label="Map. Tap to place a pin." role="application" />
      <button
        type="button"
        className="map-locate-btn"
        onClick={() => void locateMe()}
        disabled={locate.kind === "busy"}
        aria-label="Put the pin at my location"
      >
        <Icon name="locate" className="h-[18px] w-[18px]" />
        <span>{locate.kind === "busy" ? "Locating…" : "My location"}</span>
      </button>
      {locate.kind === "error" && (
        <p role="status" className="absolute inset-x-3 bottom-[62px] z-[500] rounded-xl bg-surface px-3 py-2 text-xs text-warn shadow">
          {locate.message}
        </p>
      )}
      {tilesFailed && (
        <p className="absolute inset-x-3 top-3 z-[500] ml-12 rounded-xl bg-surface px-3 py-2 text-xs text-danger shadow">
          Map tiles couldn&apos;t load. You can still tap to place a pin, or save without a location.
        </p>
      )}
    </div>
  );
}
