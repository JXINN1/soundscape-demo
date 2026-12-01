import { EMOTION_STYLES, emotionKey, emotionLabel, emotionStyle, orbPin, variantFor } from "@/lib/domain/emotions";
import type { Soundmark } from "@/lib/domain/types";
import type { Cluster } from "./cluster";

/**
 * Marker styling lives here (HTML strings for Leaflet divIcons) so the map's visual identity can be
 * redesigned without touching map behaviour. Each marker carries a non-colour glyph and an aria-label.
 */

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const MARKER_SIZE = 46;
export const CLUSTER_SIZE = 46;

export function singleMarkerHtml(m: Soundmark, selected: boolean, source = false): string {
  const st = emotionStyle(m.emotion);
  const song = m.track ? `${m.track.title} by ${m.track.artist}` : m.memoryTitle ?? "An unidentified moment";
  const where = source ? `, original Drop location: ${m.pickup?.placeName ?? "shared place"}` : m.placeLabel ? `, ${m.placeLabel}` : "";
  const label = `${song}, ${emotionLabel(m.emotion)}${where}`;
  const key = emotionKey(m.emotion);
  const orb = orbPin(key, variantFor(m.id, key));
  // Mood orb (designer image, unfiltered) inside a quiet halo; selected = 2px ring in the feeling's colour.
  return `<span class="ss-marker${selected ? " is-selected" : ""}${source ? " is-source" : ""}" role="img" aria-label="${esc(label)}"
    style="--dot:${st.dot}"><img class="orb-img" src="${orb.src}" srcset="${orb.srcSet}" width="40" height="40" style="width:40px;height:40px" alt="" draggable="false"></span>`;
}

export function clusterMarkerHtml(c: Cluster): string {
  const n = c.members.length;
  let ring: string;
  if (c.tone === "mixed") {
    // Multicolour ring with proportional segments — signals a mix rather than one shared feeling.
    const counts = new Map<string, number>();
    for (const m of c.members) {
      const k = emotionStyle(m.emotion).dot;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    let acc = 0;
    const stops: string[] = [];
    for (const [color, k] of counts) {
      const from = (acc / n) * 360;
      acc += k;
      const to = (acc / n) * 360;
      stops.push(`${color} ${from}deg ${to}deg`);
    }
    ring = `conic-gradient(${stops.join(",")})`;
  } else {
    ring = c.tone === "neutral" ? emotionStyle(null).dot : EMOTION_STYLES[c.tone].dot;
  }
  const feeling =
    c.tone === "mixed" ? "mixed feelings" : c.tone === "neutral" ? "unspecified" : EMOTION_STYLES[c.tone].label;
  return `<span class="ss-cluster" role="img" aria-label="${n} memories here, ${esc(feeling)}" style="--ring:${ring}">
    <span class="ss-cluster-core">${n}</span></span>`;
}

export function pinPickerHtml(): string {
  return `<span class="ss-pin" role="img" aria-label="Manually placed pin"><span class="ss-pin-head"></span></span>`;
}
