"use client";

import L from "leaflet";
import { useEffect, useMemo, useRef } from "react";
import type { Soundmark } from "@/lib/domain/types";
import { MoodLayer, type MoodPoint } from "@/lib/map/moodLayer";
import { DEFAULT_VIEW, TILE_CONFIG } from "@/lib/map/tiles";
import { tonedTileLayer } from "@/lib/map/tonedTiles";
import type { ThemeName } from "@/lib/mood/rules";
import { memoryDepth } from "@/lib/mood/intensity";

export interface SoundMapViewProps {
  soundmarks: Soundmark[]; // placed + filtered
  selectedId: string | null;
  focusId: string | null;
  /** changes whenever the filtered set changes, to re-fit bounds */
  fitKey: string;
  onSelect: (id: string) => void;
  onCluster: (members: Soundmark[]) => void;
  onTilesFailed: (failed: boolean) => void;
  /** ids of picked-up memories shown at their ORIGINAL Drop's public place (not a visit) */
  sourceIds?: Set<string>;
  theme: ThemeName;
}

/** Memories at (practically) the same spot form one place on the map (~11 m grid). */
const spotKey = (lat: number, lng: number) => `${lat.toFixed(4)},${lng.toFixed(4)}`;

/**
 * My Places — the same three zoom stages as Explore (mood kit v2 §2): far = feeling zones, mid = clusters and
 * single pins, near = place pins with a memory count and the place name. A place with one memory opens it; a
 * place with several lists them.
 */
export default function SoundMapView(props: SoundMapViewProps) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<MoodLayer | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  const spots = useMemo(() => {
    const by = new Map<string, Soundmark[]>();
    for (const m of props.soundmarks) {
      if (!m.location) continue;
      const k = spotKey(m.location.lat, m.location.lng);
      const arr = by.get(k);
      if (arr) arr.push(m);
      else by.set(k, [m]);
    }
    return by;
  }, [props.soundmarks]);

  const points: MoodPoint[] = useMemo(
    () =>
      [...spots.entries()].map(([k, ms]) => {
        const sorted = [...ms].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
        const name = sorted.find((m) => m.placeLabel)?.placeLabel ?? sorted.find((m) => m.pickup?.placeName)?.pickup?.placeName ?? "Unnamed place";
        return {
          key: k,
          name,
          lat: ms[0].location!.lat,
          lng: ms[0].location!.lng,
          count: ms.length,
          entries: ms.map((m) => ({ emotion: m.emotion, at: m.capturedAt, depth: memoryDepth(m) })),
          source: ms.every((m) => props.sourceIds?.has(m.id)),
          extra: ms.every((m) => props.sourceIds?.has(m.id)) ? "picked up from a Drop here" : undefined,
        };
      }),
    [spots, props.sourceIds],
  );

  const selectedKey = useMemo(() => {
    const m = props.soundmarks.find((x) => x.id === props.selectedId);
    return m?.location ? spotKey(m.location.lat, m.location.lng) : null;
  }, [props.soundmarks, props.selectedId]);

  useEffect(() => {
    if (!el.current) return;
    const map = L.map(el.current, { zoomControl: true, attributionControl: true, maxZoom: TILE_CONFIG.maxZoom, minZoom: TILE_CONFIG.minZoom, zoomSnap: 0.25, zoomDelta: 0.5 })
      .setView([DEFAULT_VIEW.lat, DEFAULT_VIEW.lng], DEFAULT_VIEW.zoom);
    let loaded = 0;
    let errors = 0;
    tonedTileLayer()
      .on("tileload", () => {
        loaded++;
        propsRef.current.onTilesFailed(false);
      })
      .on("tileerror", () => {
        errors++;
        if (loaded === 0 && errors >= 3) propsRef.current.onTilesFailed(true);
      })
      .addTo(map);
    L.control.scale({ imperial: false, position: "bottomleft", maxWidth: 110 }).addTo(map);
    const membersOf = (key: string) => spotsRef.current.get(key) ?? [];
    layerRef.current = new MoodLayer(map, {
      theme: propsRef.current.theme,
      selectedKey: null,
      noun: "memories",
      onSelect: (key) => {
        const ms = membersOf(key);
        if (ms.length === 1) propsRef.current.onSelect(ms[0].id);
        else if (ms.length > 1) propsRef.current.onCluster(ms);
      },
      onGroup: (keys) => propsRef.current.onCluster(keys.flatMap(membersOf)),
    });
    mapRef.current = map;
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      layerRef.current?.destroy();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const spotsRef = useRef(spots);
  spotsRef.current = spots;

  // Fit to results when the filtered set changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const pts = props.soundmarks.filter((m) => m.location).map((m) => [m.location!.lat, m.location!.lng] as [number, number]);
    if (props.focusId) {
      const f = props.soundmarks.find((m) => m.id === props.focusId);
      if (f?.location) {
        map.setView([f.location.lat, f.location.lng], 16, { animate: false });
        return;
      }
    }
    if (pts.length === 1) map.setView(pts[0], 15, { animate: false });
    else if (pts.length > 1) map.fitBounds(L.latLngBounds(pts).pad(0.15), { animate: false, maxZoom: 16 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.fitKey, props.focusId]);

  useEffect(() => {
    layerRef.current?.setData(points, { theme: props.theme, selectedKey });
  }, [points, props.theme, selectedKey]);

  return (
    <div ref={el} className="geo-map h-full w-full" role="region"
      aria-label="Sound Map. Zoomed out, colour zones show your most-recorded feeling in each area; zoomed in, places show how many memories they hold." />
  );
}
