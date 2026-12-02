"use client";

import L from "leaflet";
import { useEffect, useRef } from "react";
import { MoodLayer, type MoodPoint } from "@/lib/map/moodLayer";
import { TILE_CONFIG } from "@/lib/map/tiles";
import type { ThemeName } from "@/lib/mood/rules";

export interface MoodMapProps {
  points: MoodPoint[];
  origin: { lat: number; lng: number; name: string };
  radiusM: number;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  theme: ThemeName;
  /** re-fit the view to the search circle when this changes */
  fitKey: string;
  onStage?: (s: { mode: "far" | "mid" | "near"; km: number; center: { lat: number; lng: number }; movedM: number }) => void;
  onTilesFailed?: (failed: boolean) => void;
}

/**
 * Explore map (mood kit v2 §2): far = feeling zones, mid = cluster + single pins, near = place pins with song
 * counts and names. Stages follow the visible map width, so they hold on any screen size.
 */
export default function MoodMap(props: MoodMapProps) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<MoodLayer | null>(null);
  const circleRef = useRef<L.Circle | null>(null);
  const originRef = useRef<L.Marker | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    if (!el.current) return;
    const map = L.map(el.current, {
      zoomControl: true,
      attributionControl: true,
      maxZoom: TILE_CONFIG.maxZoom,
      minZoom: 10,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 120,
    }).setView([props.origin.lat, props.origin.lng], 14);
    let loaded = 0;
    let errors = 0;
    L.tileLayer(TILE_CONFIG.url, { attribution: TILE_CONFIG.attribution, maxZoom: TILE_CONFIG.maxZoom })
      .on("tileload", () => {
        loaded++;
        propsRef.current.onTilesFailed?.(false);
      })
      .on("tileerror", () => {
        errors++;
        if (loaded === 0 && errors >= 3) propsRef.current.onTilesFailed?.(true);
      })
      .addTo(map);
    L.control.scale({ imperial: false, position: "bottomleft", maxWidth: 110 }).addTo(map);
    circleRef.current = L.circle([props.origin.lat, props.origin.lng], {
      radius: props.radiusM, className: "mm-radius", interactive: false, fill: false, weight: 1.2, dashArray: "4 6",
    }).addTo(map);
    originRef.current = L.marker([props.origin.lat, props.origin.lng], {
      interactive: false, keyboard: false,
      icon: L.divIcon({ className: "leaflet-div-icon ss-icon", html: '<span class="mm-origin" aria-hidden="true"></span>', iconSize: [28, 28], iconAnchor: [14, 14] }),
    }).addTo(map);
    const layer = new MoodLayer(map, {
      theme: props.theme,
      selectedKey: props.selectedKey,
      noun: "songs",
      onSelect: (k) => propsRef.current.onSelect(k),
      onStage: ({ mode, km }) => {
        const c = map.getCenter();
        const o = propsRef.current.origin;
        propsRef.current.onStage?.({ mode, km, center: { lat: c.lat, lng: c.lng }, movedM: map.distance(c, [o.lat, o.lng]) });
      },
    });
    layerRef.current = layer;
    mapRef.current = map;
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      layer.destroy();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fit the search circle when origin / radius change
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const { origin, radiusM } = props;
    circleRef.current?.setLatLng([origin.lat, origin.lng]).setRadius(radiusM);
    originRef.current?.setLatLng([origin.lat, origin.lng]);
    const b = L.latLng(origin.lat, origin.lng).toBounds(radiusM * 2);
    map.fitBounds(b, { animate: false, padding: [8, 8] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.fitKey]);

  useEffect(() => {
    layerRef.current?.setData(props.points, { theme: props.theme, selectedKey: props.selectedKey });
  }, [props.points, props.theme, props.selectedKey]);

  return (
    <div ref={el} className="geo-map mood-map h-full w-full" role="region"
      aria-label={`Map around ${props.origin.name}. Zoomed out: colour zones show the most-recorded feeling in each area. Zoomed in: places with song counts.`} />
  );
}
