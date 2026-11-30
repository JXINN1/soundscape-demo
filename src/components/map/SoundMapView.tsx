"use client";

import L from "leaflet";
import { useEffect, useRef } from "react";
import type { Soundmark } from "@/lib/domain/types";
import { clusterPoints, type Cluster } from "@/lib/map/cluster";
import { CLUSTER_SIZE, clusterMarkerHtml, MARKER_SIZE, singleMarkerHtml } from "@/lib/map/markers";
import { DEFAULT_VIEW, TILE_CONFIG } from "@/lib/map/tiles";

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
}

export default function SoundMapView(props: SoundMapViewProps) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  // Create once
  useEffect(() => {
    if (!el.current) return;
    const map = L.map(el.current, { zoomControl: true, attributionControl: true, maxZoom: TILE_CONFIG.maxZoom, minZoom: TILE_CONFIG.minZoom })
      .setView([DEFAULT_VIEW.lat, DEFAULT_VIEW.lng], DEFAULT_VIEW.zoom);
    let loaded = 0;
    let errors = 0;
    L.tileLayer(TILE_CONFIG.url, { attribution: TILE_CONFIG.attribution, maxZoom: TILE_CONFIG.maxZoom })
      .on("tileload", () => {
        loaded++;
        propsRef.current.onTilesFailed(false);
      })
      .on("tileerror", () => {
        errors++;
        if (loaded === 0 && errors >= 3) propsRef.current.onTilesFailed(true);
      })
      .addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    const redraw = () => draw();
    map.on("zoomend", redraw);
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function draw() {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const { soundmarks, selectedId, onSelect, onCluster } = propsRef.current;
    const atMax = map.getZoom() >= map.getMaxZoom() - 1;
    const clusters: Cluster[] = clusterPoints(soundmarks, (lat, lng) => map.project([lat, lng], map.getZoom()), atMax ? 0 : 44);
    for (const c of clusters) {
      if (c.members.length === 1) {
        const m = c.members[0];
        const icon = L.divIcon({
          className: "leaflet-div-icon ss-icon",
          html: singleMarkerHtml(m, m.id === selectedId, propsRef.current.sourceIds?.has(m.id)),
          iconSize: [MARKER_SIZE, MARKER_SIZE],
          iconAnchor: [MARKER_SIZE / 2, MARKER_SIZE / 2],
        });
        const mk = L.marker([m.location!.lat, m.location!.lng], {
          icon,
          keyboard: true,
          title: m.track ? `${m.track.title} — ${m.track.artist}` : (m.memoryTitle ?? "An unidentified moment"),
          alt: m.track ? `${m.track.title} — ${m.track.artist}` : (m.memoryTitle ?? "An unidentified moment"),
          zIndexOffset: m.id === selectedId ? 1000 : 0,
        });
        mk.on("click", () => onSelect(m.id));
        mk.on("keypress", (e: L.LeafletKeyboardEvent) => {
          if (e.originalEvent.key === "Enter" || e.originalEvent.key === " ") onSelect(m.id);
        });
        mk.addTo(layer);
      } else {
        const icon = L.divIcon({
          className: "leaflet-div-icon ss-icon",
          html: clusterMarkerHtml(c),
          iconSize: [CLUSTER_SIZE, CLUSTER_SIZE],
          iconAnchor: [CLUSTER_SIZE / 2, CLUSTER_SIZE / 2],
        });
        const mk = L.marker([c.lat, c.lng], { icon, keyboard: true, title: `${c.members.length} memories`, alt: `${c.members.length} memories` });
        const activate = () => {
          const b = L.latLngBounds(c.members.map((m) => [m.location!.lat, m.location!.lng] as [number, number]));
          const sameSpot = b.getNorthEast().distanceTo(b.getSouthWest()) < 15;
          // Reveal the group: zoom in when it can separate, otherwise list its memories.
          if (sameSpot || map.getZoom() >= map.getMaxZoom() - 1) onCluster(c.members);
          else map.flyToBounds(b.pad(0.4), { maxZoom: map.getMaxZoom(), duration: 0.5 });
        };
        mk.on("click", activate);
        mk.on("keypress", (e: L.LeafletKeyboardEvent) => {
          if (e.originalEvent.key === "Enter" || e.originalEvent.key === " ") activate();
        });
        mk.addTo(layer);
      }
    }
  }

  // Fit to results when the filtered set changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const pts = props.soundmarks.map((m) => [m.location!.lat, m.location!.lng] as [number, number]);
    if (props.focusId) {
      const f = props.soundmarks.find((m) => m.id === props.focusId);
      if (f) {
        map.setView([f.location!.lat, f.location!.lng], 16, { animate: false });
        draw();
        return;
      }
    }
    if (pts.length === 1) map.setView(pts[0], 15, { animate: false });
    else if (pts.length > 1) map.fitBounds(L.latLngBounds(pts).pad(0.15), { animate: false, maxZoom: 16 });
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.fitKey, props.focusId]);

  // Redraw on selection change
  useEffect(() => {
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.selectedId, props.soundmarks]);

  return <div ref={el} className="geo-map h-full w-full" role="region" aria-label="Sound Map. Markers are memories; numbered circles are groups." />;
}
