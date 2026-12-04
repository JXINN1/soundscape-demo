"use client";

/**
 * Leaflet side of the mood kit v2 map (HANDOFF §2): zone overlay canvas, the three zoom stages, and pin HTML.
 * Used by the Explore map and My Places. Behaviour (clustering, crossfades, sizes) comes from palette.json.
 */
import L from "leaflet";
import type { Emotion } from "@/lib/domain/types";
import { loadGrain, peekOrbUrl, prepareOrbs } from "@/lib/mood/orbs";
import { drawZones, zoneBlend, type Zone } from "@/lib/mood/renderer";
import {
  badgeText, clusterPoints, core, ITEM_DEPTH, moodKey, moodOf, palette as P, zoomState, type Depth, type MoodKey, type ThemeName,
} from "@/lib/mood/rules";

export interface MoodPoint {
  key: string;
  name: string;
  lat: number;
  lng: number;
  /** songs (+ song-less moments) this point stands for — badge number and zone size */
  count: number;
  /** feelings with timestamps and weights, for dominant feeling + depth of any group of points */
  entries: { emotion: Emotion | null; at: string | number; weight?: number; depth?: Depth }[];
  /** extra a11y text, e.g. "2 Drops" */
  extra?: string;
  /** dashed ring: a picked-up memory shown at its source Drop's place, not a visit */
  source?: boolean;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** Visible map width in km, measured across the vertical middle of the map. */
export function visibleKm(map: L.Map) {
  const s = map.getSize();
  const a = map.containerPointToLatLng([0, s.y / 2]);
  const b = map.containerPointToLatLng([s.x, s.y / 2]);
  return map.distance(a, b) / 1000;
}

export function moodFor(points: MoodPoint[]): { key: MoodKey; depth: Depth } {
  const m = moodOf(points.flatMap((p) => p.entries));
  return m ? { key: m.key, depth: m.depth } : { key: "unspecified", depth: 1 };
}

/* ---------- pin HTML ---------- */

function orbImg(key: MoodKey, depth: Depth, css: number, cls = "") {
  const url = peekOrbUrl(key, depth, css);
  return url
    ? `<img class="orb-img ${cls}" src="${url}" width="${css}" height="${css}" style="width:${css}px;height:${css}px" alt="" draggable="false">`
    : `<span class="orb-ph ${cls}" style="width:${css}px;height:${css}px;--ph:${core(key, depth)}"></span>`;
}
const badge = (n: number) => `<span class="mm-badge">${badgeText(n)}</span>`;

/** Near: orb 56 in a 76 halo, song-count badge, mono name label. */
export function nearPinHtml(p: MoodPoint, mood: { key: MoodKey; depth: Depth }, selected: boolean) {
  const S = P.pins.near;
  return `<span class="mm-pin mm-near${selected ? " is-selected" : ""}${p.source ? " is-source" : ""}" style="--halo:${S.halo.sizeCssPx}px;--ring:${core(mood.key, mood.depth)}">
    <span class="mm-halo"></span>${orbImg(mood.key, mood.depth, S.orbCssPx)}${badge(p.count)}<span class="mm-label">${esc(p.name)}</span></span>`;
}

/** Mid, one place: orb 40 in a 50 halo. */
export function singlePinHtml(p: MoodPoint, mood: { key: MoodKey; depth: Depth }, selected: boolean) {
  const css = P.pins.single_mid.orbCssPx;
  return `<span class="mm-pin mm-single${selected ? " is-selected" : ""}${p.source ? " is-source" : ""}" style="--halo:${css + 10}px;--ring:${core(mood.key, mood.depth)}">
    <span class="mm-halo"></span>${orbImg(mood.key, mood.depth, css)}</span>`;
}

/** Mid, several places: orb 48 (+ two other feelings behind at 70 %), badge = number of places. */
export function clusterPinHtml(members: MoodPoint[], mood: { key: MoodKey; depth: Depth }, count: number) {
  const C = P.pins.cluster;
  const others = otherKeys(members, mood.key);
  const small = Math.round(C.orbCssPx * 0.7);
  const offs: [number, number][] = [[-6, -4], [6, -6]];
  const stack = others
    .map((k, i) => `<span class="mm-stack" style="transform:translate(${offs[i][0]}px,${offs[i][1]}px)">${orbImg(k, 2, small)}</span>`)
    .join("");
  return `<span class="mm-pin mm-cluster" style="--halo:${C.orbCssPx + 12}px">${stack}<span class="mm-halo"></span>${orbImg(mood.key, mood.depth, C.orbCssPx)}${badge(count)}</span>`;
}

function otherKeys(members: MoodPoint[], main: MoodKey): MoodKey[] {
  const seen: MoodKey[] = [];
  for (const m of members) for (const e of m.entries) {
    const k = moodKey(e.emotion);
    if (k !== main && !seen.includes(k)) seen.push(k);
  }
  return seen.slice(0, 2);
}

/* ---------- the layer ---------- */

export interface MoodLayerOptions {
  theme: ThemeName;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  /** a11y noun for the badge number, e.g. "songs" / "memories" */
  noun: string;
  /** Called with the zoom stage after each draw (for UI captions). */
  onStage?: (s: { mode: "far" | "mid" | "near"; km: number }) => void;
  /** When several points share one spot even at max zoom (My Places), hand the group to the caller. */
  onGroup?: (keys: string[]) => void;
}

/**
 * Owns three Leaflet panes on `map`: zones (canvas, between tiles and markers), pins, and zone labels.
 * Call `setData()` whenever points or options change; it redraws on move/zoom by itself.
 */
export class MoodLayer {
  private map: L.Map;
  private points: MoodPoint[] = [];
  private opts: MoodLayerOptions;
  private zonePane: HTMLElement;
  private canvas: HTMLCanvasElement;
  private pins: L.LayerGroup;
  private labels: L.LayerGroup;
  private grain: HTMLImageElement | null = null;
  private token = 0;
  private zones: { x: number; y: number; r: number; members: MoodPoint[] }[] = [];
  private raf = 0;

  constructor(map: L.Map, opts: MoodLayerOptions) {
    this.map = map;
    this.opts = opts;
    this.zonePane = map.getPane("moodZones") ?? map.createPane("moodZones");
    this.zonePane.style.zIndex = "350";
    this.zonePane.style.pointerEvents = "none";
    const pinPane = map.getPane("moodPins") ?? map.createPane("moodPins");
    pinPane.style.zIndex = "610";
    const labelPane = map.getPane("moodLabels") ?? map.createPane("moodLabels");
    labelPane.style.zIndex = "620";
    this.canvas = document.createElement("canvas");
    this.canvas.className = "mm-zones";
    this.zonePane.appendChild(this.canvas);
    this.pins = L.layerGroup([], { pane: "moodPins" }).addTo(map);
    this.labels = L.layerGroup([], { pane: "moodLabels" }).addTo(map);
    map.on("moveend zoomend resize viewreset", this.schedule);
    map.on("zoomanim", this.hideZones);
    map.on("click", this.onMapClick);
    void loadGrain().then((g) => {
      this.grain = g;
      this.schedule();
    }).catch(() => undefined);
  }

  destroy() {
    this.map.off("moveend zoomend resize viewreset", this.schedule);
    this.map.off("zoomanim", this.hideZones);
    this.map.off("click", this.onMapClick);
    cancelAnimationFrame(this.raf);
    this.pins.remove();
    this.labels.remove();
    this.canvas.remove();
  }

  setData(points: MoodPoint[], opts: Partial<MoodLayerOptions>) {
    this.points = points;
    this.opts = { ...this.opts, ...opts };
    this.schedule();
  }

  private hideZones = () => {
    this.canvas.style.visibility = "hidden";
  };

  private schedule = () => {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => void this.draw());
  };

  private onMapClick = (e: L.LeafletMouseEvent) => {
    if (zoomState(visibleKm(this.map)).zones < 0.5) return;
    const p = this.map.latLngToContainerPoint(e.latlng);
    const hit = this.zones.find((z) => Math.hypot(z.x - p.x, z.y - p.y) <= z.r);
    if (hit) this.zoomTo(hit.members);
  };

  private zoomTo(members: MoodPoint[]) {
    const b = L.latLngBounds(members.map((m) => [m.lat, m.lng] as [number, number]));
    const tight = b.getNorthEast().distanceTo(b.getSouthWest()) < 30;
    if (tight) {
      if (members.length > 1 && this.map.getZoom() >= this.map.getMaxZoom() - 1 && this.opts.onGroup) {
        this.opts.onGroup(members.map((m) => m.key));
        return;
      }
      this.map.flyTo(b.getCenter(), Math.max(this.map.getZoom() + 2, 16), { duration: 0.5 });
    } else {
      this.map.flyToBounds(b.pad(0.35), { maxZoom: this.map.getMaxZoom(), duration: 0.5 });
    }
  }

  private async draw() {
    const token = ++this.token;
    const map = this.map;
    const size = map.getSize();
    if (size.x === 0 || size.y === 0) return;
    const km = visibleKm(map);
    const z = zoomState(km);
    const { theme, selectedKey } = this.opts;
    const proj = this.points.map((p) => {
      const c = map.latLngToContainerPoint([p.lat, p.lng]);
      return { p, sx: c.x, sy: c.y, weight: p.count };
    });
    const onScreen = (x: number, y: number, pad: number) => x > -pad && y > -pad && x < size.x + pad && y < size.y + pad;

    // Orbs needed for this frame
    const specs: { key: MoodKey; depth: Depth; css: number }[] = [];
    type PinPlan =
      | { kind: "near" | "single"; point: MoodPoint; mood: { key: MoodKey; depth: Depth } }
      | { kind: "cluster"; members: MoodPoint[]; mood: { key: MoodKey; depth: Depth }; lat: number; lng: number };
    const plan: PinPlan[] = [];
    if (z.pins > 0) {
      if (z.mode === "near") {
        for (const q of proj) {
          if (!onScreen(q.sx, q.sy, 120)) continue;
          const mood = moodFor([q.p]);
          plan.push({ kind: "near", point: q.p, mood });
          specs.push({ ...mood, css: P.pins.near.orbCssPx });
        }
      } else {
        for (const c of clusterPoints(proj.filter((q) => onScreen(q.sx, q.sy, 120)), P.pins.cluster.mergeRadiusCssPx)) {
          const members = c.members.map((m) => m.p);
          const mood = moodFor(members);
          if (members.length === 1) {
            plan.push({ kind: "single", point: members[0], mood });
            specs.push({ ...mood, css: P.pins.single_mid.orbCssPx });
          } else {
            const ll = map.containerPointToLatLng([c.sx, c.sy]);
            plan.push({ kind: "cluster", members, mood, lat: ll.lat, lng: ll.lng });
            specs.push({ ...mood, css: P.pins.cluster.orbCssPx });
            for (const k of otherKeys(members, mood.key)) specs.push({ key: k, depth: 2, css: Math.round(P.pins.cluster.orbCssPx * 0.7) });
          }
        }
      }
    }
    await prepareOrbs(specs);
    if (token !== this.token) return;

    // Zones (far + crossfade into mid)
    const pad = Math.round(Math.max(size.x, size.y) * 0.25);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = size.x + pad * 2;
    const H = size.y + pad * 2;
    this.zones = [];
    if (z.zones > 0.001 && this.points.length) {
      if (this.canvas.width !== Math.round(W * dpr) || this.canvas.height !== Math.round(H * dpr)) {
        this.canvas.width = Math.round(W * dpr);
        this.canvas.height = Math.round(H * dpr);
        this.canvas.style.width = `${W}px`;
        this.canvas.style.height = `${H}px`;
      }
      const clusters = clusterPoints(proj.filter((q) => onScreen(q.sx, q.sy, pad)), P.zones.clusterRadiusPx);
      const zones: Zone[] = clusters.map((c) => {
        const members = c.members.map((m) => m.p);
        const mood = moodFor(members);
        const songs = members.reduce((n, m) => n + m.count, 0);
        this.zones.push({ x: c.sx, y: c.sy, r: Math.min(36 + 10 * Math.sqrt(songs), 110), members });
        return { x: c.sx + pad, y: c.sy + pad, songCount: songs, key: mood.key, depth: mood.depth };
      });
      drawZones(this.canvas.getContext("2d")!, zones, { dpr, grain: this.grain });
      const topLeft = map.containerPointToLayerPoint([-pad, -pad]);
      L.DomUtil.setPosition(this.canvas, topLeft);
      const blend = zoneBlend(theme, z.zones);
      this.zonePane.style.mixBlendMode = blend.mixBlendMode;
      this.zonePane.style.opacity = String(blend.opacity);
      this.canvas.style.visibility = "visible";
    } else {
      this.zonePane.style.opacity = "0";
    }

    // Zone labels (far only): the zone's biggest place, uppercase
    this.labels.clearLayers();
    const labelPane = map.getPane("moodLabels")!;
    labelPane.style.opacity = String(z.mode === "far" ? z.zones : 0);
    if (z.mode === "far") {
      for (const zone of this.zones) {
        const top = [...zone.members].sort((a, b) => b.count - a.count)[0];
        const more = zone.members.length > 1 ? ` +${zone.members.length - 1}` : "";
        const ll = map.containerPointToLatLng([zone.x, zone.y]);
        L.marker(ll, {
          pane: "moodLabels",
          interactive: false,
          keyboard: false,
          icon: L.divIcon({ className: "leaflet-div-icon ss-icon", html: `<span class="mm-zone-label">${esc(top.name)}${more}</span>`, iconSize: [0, 0] }),
        }).addTo(this.labels);
      }
    }

    // Pins (mid + near), faded in 2.6 → 2.2 km
    this.pins.clearLayers();
    const pinPane = map.getPane("moodPins")!;
    pinPane.style.opacity = String(z.pins);
    pinPane.style.pointerEvents = z.pins < 0.5 ? "none" : "";
    for (const it of plan) {
      let html: string;
      let size: number;
      let label: string;
      let latlng: [number, number];
      let act: () => void;
      let selected = false;
      if (it.kind === "cluster") {
        html = clusterPinHtml(it.members, it.mood, it.members.length);
        size = P.pins.cluster.orbCssPx + 12;
        label = `${it.members.length} places here, mostly ${labelOf(it.mood.key)}. Zoom in`;
        latlng = [it.lat, it.lng];
        act = () => this.zoomTo(it.members);
      } else {
        selected = it.point.key === selectedKey;
        html = it.kind === "near" ? nearPinHtml(it.point, it.mood, selected) : singlePinHtml(it.point, it.mood, selected);
        size = it.kind === "near" ? P.pins.near.halo.sizeCssPx : P.pins.single_mid.orbCssPx + 10;
        label = `${it.point.name}, ${it.point.count} ${this.opts.noun}, mostly ${labelOf(it.mood.key)}${it.point.extra ? `, ${it.point.extra}` : ""}`;
        latlng = [it.point.lat, it.point.lng];
        const key = it.point.key;
        act = () => this.opts.onSelect(key);
      }
      const mk = L.marker(latlng, {
        pane: "moodPins",
        keyboard: true,
        title: label,
        alt: label,
        zIndexOffset: selected ? 1000 : 0,
        icon: L.divIcon({ className: "leaflet-div-icon ss-icon", html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] }),
      });
      mk.on("click", act);
      mk.on("keypress", (e: L.LeafletKeyboardEvent) => {
        if (e.originalEvent.key === "Enter" || e.originalEvent.key === " ") act();
      });
      mk.addTo(this.pins);
      const el = mk.getElement();
      if (el) {
        el.setAttribute("role", "button");
        el.setAttribute("aria-label", label);
        if (selected) el.setAttribute("aria-pressed", "true");
      }
    }
    this.opts.onStage?.({ mode: z.mode, km });
  }
}

const LABEL: Record<MoodKey, string> = { sad: "Sad", anger: "Anger", romantic: "Romantic", happy: "Happy", nostalgic: "Nostalgic", excited: "Excited", calm: "Calm", unspecified: "Unspecified" };
const labelOf = (k: MoodKey) => LABEL[k];

export { ITEM_DEPTH };
