"use client";

import L from "leaflet";
import { useEffect, useRef } from "react";
import { MoodLayer, type MoodPoint } from "@/lib/map/moodLayer";
import { TILE_CONFIG } from "@/lib/map/tiles";
import type { ThemeName } from "@/lib/mood/rules";

export interface MapView {
  lat: number;
  lng: number;
  zoom: number;
}

export interface FieldMapProps {
  points: MoodPoint[];
  selectedKey: string | null;
  theme: ThemeName;
  /** view restored from the URL (Back / refresh); applied whenever it differs from the current view */
  view: MapView | null;
  /** initial viewport when no view is given (fits every hub) — never used for authorization */
  fitBounds: [[number, number], [number, number]];
  /** service area outline (GeoJSON [lng,lat] ring), drawn as a faint dashed line */
  boundary: [number, number][];
  /** desktop: bring this place into view (selected from a list) */
  focusKey: string | null;
  /** increments to fly back to the field */
  resetSignal: number;
  onSelect: (key: string) => void;
  onView: (v: MapView & { km: number; mode: "far" | "mid" | "near" }) => void;
  onTilesFailed?: (failed: boolean) => void;
}

/**
 * The KAIST Shared Field map. Created ONCE per Explore layout (not per hover, keystroke or route change); data and
 * selection flow in through setData. Uses the mood kit's stages (far zones → mid clusters/pins → near place pins).
 */
export default function FieldMap(props: FieldMapProps) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<MoodLayer | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    if (!el.current) return;
    const map = L.map(el.current, {
      zoomControl: false,
      attributionControl: true,
      maxZoom: TILE_CONFIG.maxZoom,
      minZoom: 11,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      wheelPxPerZoomLevel: 120,
    });
    const v = props.view;
    if (v) map.setView([v.lat, v.lng], v.zoom, { animate: false });
    else map.fitBounds(props.fitBounds, { animate: false, padding: [24, 24] });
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
    L.control.zoom({ position: "bottomright" }).addTo(map);
    L.control.scale({ imperial: false, position: "bottomleft", maxWidth: 110 }).addTo(map);
    L.polygon(props.boundary.map(([lng, lat]) => [lat, lng] as [number, number]), {
      className: "mm-field", interactive: false, fill: false, weight: 1.2, dashArray: "3 6",
    }).addTo(map);
    const layer = new MoodLayer(map, {
      theme: props.theme,
      selectedKey: props.selectedKey,
      noun: "songs",
      onSelect: (k) => propsRef.current.onSelect(k),
      onStage: ({ mode, km }) => {
        const c = map.getCenter();
        propsRef.current.onView({ lat: c.lat, lng: c.lng, zoom: map.getZoom(), km, mode });
      },
    });
    layerRef.current = layer;
    mapRef.current = map;
    layer.setData(props.points, { theme: props.theme, selectedKey: props.selectedKey });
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

  useEffect(() => {
    layerRef.current?.setData(props.points, { theme: props.theme, selectedKey: props.selectedKey });
  }, [props.points, props.theme, props.selectedKey]);

  // Back / refresh: restore the exact view held in the URL.
  const vk = props.view ? `${props.view.lat.toFixed(6)},${props.view.lng.toFixed(6)},${props.view.zoom.toFixed(2)}` : "";
  useEffect(() => {
    const map = mapRef.current;
    const v = propsRef.current.view;
    if (!map || !v) return;
    const c = map.getCenter();
    if (Math.abs(c.lat - v.lat) > 1e-6 || Math.abs(c.lng - v.lng) > 1e-6 || Math.abs(map.getZoom() - v.zoom) > 0.01) {
      map.setView([v.lat, v.lng], v.zoom, { animate: false });
    }
  }, [vk]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !props.focusKey) return;
    const p = propsRef.current.points.find((x) => x.key === props.focusKey);
    if (!p) return;
    if (map.getZoom() < 17.5) map.flyTo([p.lat, p.lng], 17.75, { duration: 0.45 });
    else map.panInside([p.lat, p.lng], { padding: [60, 60] });
  }, [props.focusKey]);

  useEffect(() => {
    if (!props.resetSignal) return;
    mapRef.current?.flyToBounds(propsRef.current.fitBounds, { padding: [24, 24], duration: 0.5 });
  }, [props.resetSignal]);

  return (
    <div ref={el} className="geo-map mood-map h-full w-full" role="region"
      aria-label="KAIST Shared Field map. Zoomed out: colour zones show the most-recorded feeling in each area. Zoomed in: places with song counts. Select a place to see its songs." />
  );
}
