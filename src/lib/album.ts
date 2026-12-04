import { palette } from "@/lib/mood/rules";
import { coverSvg } from "@/lib/coverArt";
import { dedupeTracks, dominantEmotion } from "@/lib/domain/collections";
import { CONTEXT_LABELS, memoryTitle } from "@/lib/domain/drops";
import { emotionColor, emotionLabel } from "@/lib/domain/emotions";
import { formatDate, formatDateTime } from "@/lib/domain/time";
import type { Emotion, Soundmark } from "@/lib/domain/types";

/**
 * Personal Memory Album — reusable HTML/SVG template filled with the person's REAL selected memories.
 * Produces a single self-contained HTML file (inline SVG cover/map/timeline, selected photos embedded as data
 * URLs) with a print stylesheet so the browser's "Save as PDF" gives a clean document.
 * Private: it includes private notes and photos the person selected. Nothing is uploaded.
 */

export interface AlbumInput {
  title: string;
  subtitle: string;
  /** legacy generated SVG cover; used only when no mood-kit banner is given */
  coverVariant?: number;
  /** mood kit v2 art rendered in the browser (data URLs). The banner heads the album. */
  art?: { banner?: string; theme?: "day" | "night" };
  memories: Soundmark[];
  /** soundmark id → data URL (only for memories whose photo the person kept selected) */
  photos: Record<string, string>;
  generatedAt: Date;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function albumChrono(ms: Soundmark[]): Soundmark[] {
  return [...ms].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt) || a.id.localeCompare(b.id));
}

export function albumStats(ms: Soundmark[]) {
  const places = new Set(ms.map((m) => m.placeLabel?.trim().toLowerCase() || m.pickup?.placeName?.toLowerCase() || null).filter(Boolean));
  const feelings = new Set(ms.map((m) => m.emotion).filter(Boolean));
  return { songs: dedupeTracks(ms).length, places: places.size, feelings: feelings.size, memories: ms.length };
}

/** Schematic of the person's own saved coordinates (equirectangular, auto-fitted). Not a navigation map. */
export function albumMapSvg(ms: Soundmark[], w = 640, h = 300): string {
  const pts = ms.map((m) => (m.location ? { lat: m.location.lat, lng: m.location.lng, e: m.emotion, own: true } : m.pickup?.placeLat != null ? { lat: m.pickup.placeLat!, lng: m.pickup.placeLng!, e: m.emotion, own: false } : null)).filter(Boolean) as { lat: number; lng: number; e: Emotion | null; own: boolean }[];
  const bg = `<rect width="${w}" height="${h}" rx="14" fill="#F4F4F6"/>`;
  if (!pts.length) return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${bg}<text x="${w / 2}" y="${h / 2}" text-anchor="middle" font-size="14" fill="#646670" font-family="Inter, Arial">No locations saved for these memories</text></svg>`;
  const lats = pts.map((p) => p.lat);
  const lngs = pts.map((p) => p.lng);
  const pad = 0.002;
  const minLat = Math.min(...lats) - pad, maxLat = Math.max(...lats) + pad, minLng = Math.min(...lngs) - pad, maxLng = Math.max(...lngs) + pad;
  const sx = (w - 60) / Math.max(1e-6, maxLng - minLng);
  const sy = (h - 60) / Math.max(1e-6, maxLat - minLat);
  const s = Math.min(sx, sy);
  const ox = (w - (maxLng - minLng) * s) / 2, oy = (h - (maxLat - minLat) * s) / 2;
  const dots = pts.map((p) => {
    const x = ox + (p.lng - minLng) * s;
    const y = h - (oy + (p.lat - minLat) * s);
    const c = emotionColor(p.e);
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="16" fill="${c}" opacity=".22"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" fill="${c}" stroke="#fff" stroke-width="2"${p.own ? "" : ' stroke-dasharray="2 2"'}/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${bg}<g stroke="#E0E1E7" stroke-width="1">${[1, 2, 3].map((i) => `<line x1="0" x2="${w}" y1="${(h / 4) * i}" y2="${(h / 4) * i}"/><line y1="0" y2="${h}" x1="${(w / 4) * i}" x2="${(w / 4) * i}"/>`).join("")}</g>${dots.join("")}<text x="14" y="${h - 12}" font-size="10" fill="#646670" font-family="Inter, Arial">YOUR SAVED PLACES · SCHEMATIC, NOT TO SCALE FOR NAVIGATION</text></svg>`;
}

export function albumTimelineSvg(ms: Soundmark[], w = 640, h = 90): string {
  const sorted = albumChrono(ms);
  if (!sorted.length) return "";
  const t0 = new Date(sorted[0].capturedAt).getTime();
  const t1 = new Date(sorted[sorted.length - 1].capturedAt).getTime();
  const span = Math.max(1, t1 - t0);
  const dots = sorted.map((m) => {
    const x = 24 + ((new Date(m.capturedAt).getTime() - t0) / span) * (w - 48);
    return `<circle cx="${x.toFixed(1)}" cy="40" r="8" fill="${emotionColor(m.emotion)}" stroke="#fff" stroke-width="2"><title>${esc(emotionLabel(m.emotion))} · ${esc(formatDate(m.capturedAt))}</title></circle>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><line x1="24" x2="${w - 24}" y1="40" y2="40" stroke="#E2E3E8" stroke-width="2"/>${dots.join("")}<text x="24" y="78" font-size="12" fill="#646670" font-family="Inter, Arial">${esc(formatDate(sorted[0].capturedAt))}</text><text x="${w - 24}" y="78" text-anchor="end" font-size="12" fill="#646670" font-family="Inter, Arial">${esc(formatDate(sorted[sorted.length - 1].capturedAt))}</text></svg>`;
}

function listenLink(m: Soundmark): string {
  const t = m.track;
  if (!t) return "";
  if (m.captureSource === "sample" && !m.pickup) return `<span class="muted">Fictional sample song</span>`;
  if (t.spotifyUrl) return `<a href="${esc(t.spotifyUrl)}">Open in Spotify ↗</a>`;
  if (t.appleMusicUrl) return `<a href="${esc(t.appleMusicUrl)}">Open in Apple Music ↗</a>`;
  if (t.songLink) return `<a href="${esc(t.songLink)}">Open song link ↗</a>`;
  return `<a href="https://open.spotify.com/search/${encodeURIComponent(`${t.title} ${t.artist}`)}">Search on Spotify ↗</a> <span class="muted">(search)</span>`;
}

export function buildAlbumHtml(a: AlbumInput): string {
  const ms = albumChrono(a.memories);
  const st = albumStats(ms);
  const T = palette.themes[a.art?.theme ?? "day"];
  const night = a.art?.theme === "night";
  const cover = a.art?.banner
    ? `<img class="banner" src="${a.art.banner}" alt="Album art: ${esc(a.title)}">`
    : coverSvg(a.title, dominantEmotion(ms), a.coverVariant ?? 1, "album");
  const pages = ms
    .map((m, i) => {
      const place = m.pickup ? `Picked up from ${m.pickup.placeName ?? "a shared Drop"}` : m.placeLabel ?? (m.location ? "Saved location" : "Unplaced");
      const photo = a.photos[m.id] ? `<img class="photo" src="${a.photos[m.id]}" alt="Memory photo">` : "";
      const source = m.pickup
        ? `<p class="muted small">Discovered on Soundscape · left by ${esc(m.pickup.alias ?? "an anonymous listener")}${m.pickup.context ? ` · ${esc(CONTEXT_LABELS[m.pickup.context].label)}` : ""}. Not a place I visited.</p>`
        : "";
      return `<article class="page"><div class="eyebrow">Memory ${String(i + 1).padStart(2, "0")} · ${esc(place)} · ${esc(formatDateTime(m.capturedAt))}</div>
${photo}<h2>${esc(memoryTitle(m))}</h2>
${m.track ? `<p class="song"><b>${esc(m.track.title)}</b> — ${esc(m.track.artist)}</p>` : `<p class="muted">Song not identified yet</p>`}
<p><span class="feel" style="--c:${emotionColor(m.emotion)}">${esc(m.emotion ? emotionLabel(m.emotion) : "No feeling recorded")}</span></p>
${m.note ? `<p class="note">“${esc(m.note)}”</p>` : ""}
${source}<p class="small">${listenLink(m)}</p></article>`;
    })
    .join("\n");
  const tracklist = dedupeTracks(ms).map((t) => `<li><b>${esc(t.track.title)}</b> — ${esc(t.track.artist)}</li>`).join("");

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(a.title)} · Soundscape Memory Album</title>
<style>
:root{--ink:${T.text};--muted:${T.muted};--line:${night ? "rgba(255,246,239,.12)" : "#EADFD5"};--soft:${night ? T.surface : T.bg};--accent:${T.text};--page:${night ? T.bg : "#FFFFFF"}}
*{box-sizing:border-box}body{margin:0;background:var(--page);color:var(--ink);font-family:Geist,-apple-system,"Segoe UI","Apple SD Gothic Neo",Arial,sans-serif}
main{max-width:760px;margin:0 auto;padding:32px 20px 60px}
.cover{display:grid;gap:18px;padding:28px;border:1px solid var(--line);border-radius:22px;background:var(--soft);page-break-after:always}
.cover svg{width:min(320px,80%);height:auto;margin:auto;display:block;border-radius:14px}
.cover .banner{display:block;width:100%;height:auto;aspect-ratio:16/9;border-radius:16px;object-fit:cover}
h1,h2,.eyebrow{font-family:"Geist Mono",ui-monospace,Menlo,monospace}h1{font-size:44px;font-weight:700;letter-spacing:-.02em;line-height:1.05;margin:0}h2{font-size:26px;font-weight:700;letter-spacing:-.02em;margin:6px 0}
.eyebrow{font-size:11px;letter-spacing:.11em;text-transform:uppercase;color:var(--muted);font-weight:650}
.muted{color:var(--muted)}.small{font-size:13px}.stats{display:flex;gap:22px;flex-wrap:wrap;font-size:14px;color:var(--muted)}.stats b{display:block;font-size:26px;color:var(--ink)}
section{margin:30px 0}section svg{width:100%;height:auto}
.page{border:1px solid var(--line);border-radius:18px;padding:22px;margin:16px 0;break-inside:avoid;page-break-inside:avoid}
.photo{width:100%;max-height:420px;object-fit:cover;border-radius:12px;margin:10px 0}
.song{font-size:16px;margin:4px 0}.note{font-size:17px;line-height:1.5}
.feel{display:inline-flex;align-items:center;gap:7px;background:color-mix(in srgb,var(--c) 20%,var(--page));padding:4px 10px;border-radius:99px;font-size:13px;font-weight:600}
.feel::before{content:"";width:9px;height:9px;border-radius:50%;background:var(--c)}
a{color:var(--accent);font-weight:600;text-decoration:none}ol{padding-left:22px;line-height:1.7}
footer{margin-top:36px;padding-top:14px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
@media print{main{padding:0}a{color:var(--ink)}.cover{border:none}}
</style></head><body><main>
<div class="cover"><div class="eyebrow">Soundscape · Memory Album</div>${cover}<h1>${esc(a.title)}</h1>
${a.subtitle ? `<p class="muted">${esc(a.subtitle)}</p>` : ""}
<div class="stats"><span><b>${st.songs}</b>songs</span><span><b>${st.places}</b>places</span><span><b>${st.feelings}</b>feelings</span><span><b>${st.memories}</b>memories</span></div>
<p class="muted small">${ms.length ? `${esc(formatDate(ms[0].capturedAt))} – ${esc(formatDate(ms[ms.length - 1].capturedAt))}` : ""} · Private album made ${esc(formatDate(a.generatedAt.toISOString()))}</p></div>
<section><div class="eyebrow">My Journey · feelings over time</div>${albumTimelineSvg(ms)}</section>
<section><div class="eyebrow">My Places</div>${albumMapSvg(ms)}<p class="muted small">Dashed markers: music picked up from another person's Drop (their public place, not a visit).</p></section>
${pages}
<section class="page"><div class="eyebrow">Tracklist</div><ol>${tracklist || "<li class='muted'>No identified songs</li>"}</ol></section>
<footer>Made with Soundscape. Contains private notes and photos you selected — share it only if you mean to. Listening links open external services.</footer>
</main></body></html>`;
}
