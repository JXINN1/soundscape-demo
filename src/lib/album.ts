import { core, moodKey, palette, type Depth, type MoodKey } from "@/lib/mood/rules";
import { memoryDepth, songKey } from "@/lib/mood/intensity";
import type { CardTrack } from "@/lib/mood/renderer";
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
 * Private notes and photos are included only when the person chose them. Nothing is uploaded.
 */

export interface AlbumInput {
  title: string;
  subtitle: string;
  /** legacy generated SVG cover; used only when no mood-kit banner is given */
  coverVariant?: number;
  /** mood kit v2 art rendered in the browser (data URLs). The banner heads the album. */
  art?: { banner?: string; cover?: string; theme?: "day" | "night" };
  /** private notes are included only when the person chose to (default: left out) */
  includeNotes?: boolean;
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

/** Where a memory happened, as the album shows it (a pickup shows the Drop's public place, never a visit). */
export const memoryPlace = (m: Soundmark) =>
  m.pickup ? m.pickup.placeName ?? "A shared Drop" : m.placeLabel ?? (m.location ? "Saved location" : null);

/** 3–5 featured songs for the share card: newest first, round-robin across feelings, one per song. */
export function featuredTracks(ms: Soundmark[], order: MoodKey[], max = 5): CardTrack[] {
  const seen = new Set<string>();
  const byKey = new Map<MoodKey, Soundmark[]>();
  for (const m of [...ms].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))) {
    const k = songKey(m.track);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    const mk = moodKey(m.emotion);
    byKey.set(mk, [...(byKey.get(mk) ?? []), m]);
  }
  const keys = [...order.filter((k) => byKey.has(k)), ...[...byKey.keys()].filter((k) => !order.includes(k))];
  const out: CardTrack[] = [];
  for (let round = 0; out.length < max && keys.some((k) => (byKey.get(k)?.length ?? 0) > round); round++) {
    for (const k of keys) {
      const m = byKey.get(k)?.[round];
      if (m && out.length < max) out.push({ title: m.track!.title, artist: m.track!.artist, key: k, place: memoryPlace(m) });
    }
  }
  return out;
}

const KEY_LABEL: Record<MoodKey, string> = {
  sad: "Sad", anger: "Anger", romantic: "Romantic", happy: "Happy", nostalgic: "Nostalgic", excited: "Excited", calm: "Calm", unspecified: "Unspecified",
};

/** CSS stand-in for the mood orb (the palette's own gradient stops for that feeling and depth). */
function orbCss(key: MoodKey, d: Depth): string {
  const stops = palette.emotions[key].depths[String(d) as "1" | "2" | "3" | "4"].stops;
  return `linear-gradient(180deg, ${stops.map((x) => `${x.hex} ${Math.round(x.pos * 100)}%`).join(", ")})`;
}

export function buildAlbumHtml(a: AlbumInput): string {
  const ms = albumChrono(a.memories);
  const st = albumStats(ms);
  const theme = a.art?.theme ?? "day";
  const T = palette.themes[theme];
  const night = theme === "night";
  const counts = new Map<MoodKey, number>();
  for (const m of ms) counts.set(moodKey(m.emotion), (counts.get(moodKey(m.emotion)) ?? 0) + 1);
  const keys = [...counts.entries()].sort((x, y) => y[1] - x[1]).map(([k]) => k);
  const dominant = keys[0] ?? "unspecified";
  const second = keys[1] ?? dominant;
  const c1 = core(dominant, night ? 3 : 4);
  const cover = a.art?.cover
    ? `<img class="cover" src="${a.art.cover}" alt="Album cover: ${esc(a.title)}">`
    : a.art?.banner
      ? `<img class="cover" src="${a.art.banner}" alt="Album art: ${esc(a.title)}">`
      : `<div class="cover svg">${coverSvg(a.title, dominantEmotion(ms), a.coverVariant ?? 1, "album")}</div>`;
  const range = ms.length ? `${formatDate(ms[0].capturedAt)} – ${formatDate(ms[ms.length - 1].capturedAt)}` : "";

  const mixbar = keys.map((k) => `<button type="button" class="seg" data-k="${k}" style="flex-grow:${counts.get(k)};background:${core(k, 4)}" aria-pressed="false" aria-label="${KEY_LABEL[k]}: ${counts.get(k)} of ${ms.length}" title="${KEY_LABEL[k]} · ${counts.get(k)}"></button>`).join("");
  const legend = keys.map((k) => `<button type="button" class="chip" data-k="${k}" aria-pressed="false"><span class="dot" style="background:${core(k, 4)}"></span>${KEY_LABEL[k]} <span class="pct">${Math.round((counts.get(k)! / Math.max(1, ms.length)) * 100)}%</span></button>`).join("");

  const rows = ms
    .map((m, i) => {
      const k = moodKey(m.emotion);
      const d = memoryDepth(m);
      const place = memoryPlace(m) ?? "";
      const photo = a.photos[m.id] ? `<img class="photo" src="${a.photos[m.id]}" alt="Memory photo">` : "";
      const note = a.includeNotes && m.note ? `<blockquote>“${esc(m.note)}”</blockquote>` : "";
      const source = m.pickup
        ? `<p class="muted small">Discovered on Soundscape · left by ${esc(m.pickup.alias ?? "an anonymous listener")}${m.pickup.context ? ` · ${esc(CONTEXT_LABELS[m.pickup.context].label)}` : ""}. Not a place I visited.</p>`
        : "";
      return `<li class="track" data-k="${k}" style="--t:${core(k, 4)};--ts:${core(k, 1)}"><details><summary>
<span class="num">${String(i + 1).padStart(2, "0")}</span><span class="thumb" style="background:${orbCss(k, d)}"></span>
<span class="tt"><b>${esc(m.track ? m.track.title : memoryTitle(m))}</b><span class="muted">${esc(m.track ? m.track.artist : "Song not identified yet")}</span><span class="feel-sm"><span class="dot" style="background:${core(k, 4)}"></span>${esc(KEY_LABEL[k])}${place ? ` · ${esc(place)}` : ""}</span></span>
<span class="feel"><span class="dot" style="background:${core(k, 4)}"></span>${esc(KEY_LABEL[k])}${place ? ` · ${esc(place)}` : ""}</span><span class="chev" aria-hidden="true">⌄</span></summary>
<div class="mem"><p class="label">${esc(formatDateTime(m.capturedAt))}${place ? ` · ${esc(place)}` : ""}</p><h3>${esc(memoryTitle(m))}</h3>${note}${photo}${source}<p class="small">${listenLink(m)}</p></div></details></li>`;
    })
    .join("\n");

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(a.title)} · Soundscape Memory Album</title>
<style>
:root{--bg:${T.bg};--surface:${T.surface};--ink:${T.text};--muted:${T.muted};--c1:${c1};--c1s:${core(dominant, 1)};--c2:${core(second, 2)};--line:color-mix(in srgb,var(--c1) 24%,transparent)}
*{box-sizing:border-box}html{background:var(--bg)}body{margin:0;color:var(--ink);font-family:Geist,-apple-system,"Segoe UI","Apple SD Gothic Neo",Arial,sans-serif;
background:radial-gradient(70% 40% at 100% 0%,color-mix(in srgb,var(--c1) ${night ? 22 : 30}%,transparent),transparent 70%),radial-gradient(60% 34% at 0% 32%,color-mix(in srgb,var(--c2) ${night ? 18 : 26}%,transparent),transparent 70%),var(--bg)}
main{max-width:860px;margin:0 auto;padding:36px 20px 64px;display:grid;gap:40px}
.mono,h1,.label,.num,.stats dd,.eyebrow{font-family:"Geist Mono",ui-monospace,Menlo,monospace}
.hero{display:grid;gap:28px}@media(min-width:760px){.hero{grid-template-columns:380px 1fr;align-items:end;gap:36px}}.hero>div:last-child{position:relative;z-index:1}
.cover-wrap{position:relative;width:min(82%,320px)}
.disc{position:absolute;top:3%;right:-17%;width:94%;aspect-ratio:1;border-radius:50%;background:radial-gradient(circle,var(--c1) 0 15%,#111 15.5% 17%,transparent 17.5%),repeating-radial-gradient(circle,#151515 0 2px,#1c1c1c 2px 4px);box-shadow:0 14px 40px rgba(0,0,0,.3)}
.cover{position:relative;display:block;width:100%;aspect-ratio:1;object-fit:cover;border-radius:6px;box-shadow:0 24px 50px rgba(0,0,0,.22)}.cover.svg svg{width:100%;height:100%;display:block}
.eyebrow,.label{font-size:11px;font-weight:650;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:0}
h1{font-size:clamp(36px,7vw,64px);font-weight:700;letter-spacing:-.04em;line-height:.98;margin:8px 0;overflow-wrap:anywhere}
.sub{color:var(--muted);font-size:16px;margin:0}.range{font-family:"Geist Mono",ui-monospace,monospace;font-size:13px;margin:8px 0 0}
.stats{display:grid;grid-template-columns:repeat(4,1fr);margin:16px 0 0;border-top:1px solid color-mix(in srgb,var(--c1) 35%,transparent)}
.stats div{padding:12px 8px 0 0}.stats div+div{padding-left:12px;border-left:1px solid var(--line)}.stats dt{font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--muted);font-family:"Geist Mono",monospace}.stats dd{margin:0;font-size:28px;font-weight:700;letter-spacing:-.04em}
section{display:grid;gap:12px}.head{display:flex;justify-content:space-between;align-items:center;gap:8px}
.mixbar{display:flex;gap:3px;height:22px}.seg{flex-basis:0;min-width:10px;border:0;border-radius:7px;cursor:pointer;transition:opacity .2s,transform .2s}.seg:hover{transform:translateY(-2px)}.seg[aria-pressed=true]{box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--ink)}
.dim{opacity:.28}.track.dim{display:none}.legend{display:flex;flex-wrap:wrap;gap:6px}
.chip{display:inline-flex;align-items:center;gap:7px;min-height:34px;padding:0 12px;border-radius:99px;border:1px solid color-mix(in srgb,var(--ink) 12%,transparent);background:transparent;color:var(--ink);font:inherit;font-size:13px;cursor:pointer}
.chip[aria-pressed=true]{background:color-mix(in srgb,var(--c1) 22%,transparent);border-color:color-mix(in srgb,var(--c1) 60%,transparent)}.pct{opacity:.7;font-family:"Geist Mono",monospace}
.dot{width:10px;height:10px;border-radius:50%;display:inline-block;flex:0 0 auto}
.tracks{list-style:none;margin:0;padding:0}.track{border-top:1px solid var(--line);border-radius:14px;transition:opacity .25s,background .25s}.track:last-child{border-bottom:1px solid var(--line)}
.track:hover{background:color-mix(in srgb,var(--ts) 20%,transparent)}.track[open],.track:has(details[open]){background:color-mix(in srgb,var(--ts) 30%,transparent)}
summary{list-style:none;display:flex;align-items:center;gap:12px;min-height:68px;padding:8px;cursor:pointer}summary::-webkit-details-marker{display:none}
.num{width:26px;text-align:center;font-size:13px;color:var(--muted)}details[open] .num{color:var(--t);font-weight:700}
.thumb{width:46px;height:46px;border-radius:50%;flex:0 0 auto;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
.tt{display:grid;min-width:0;flex:1}.tt b,.tt span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.tt span{font-size:12.5px}
.feel{display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--muted);max-width:38%}.feel-sm{display:none;align-items:center;gap:6px;font-size:12px;color:var(--muted)}@media(max-width:600px){.feel{display:none}.feel-sm{display:flex}}
.chev{color:var(--muted);transition:transform .3s}details[open] .chev{transform:rotate(180deg)}
.mem{display:grid;gap:10px;padding:0 16px 18px 52px}@media(max-width:600px){.mem{padding-left:14px}}.mem h3{margin:0;font-size:18px}
blockquote{margin:0;padding-left:14px;border-left:3px solid var(--t);font-size:17px;line-height:1.5}
.photo{width:100%;max-height:420px;object-fit:cover;border-radius:12px}
.muted{color:var(--muted)}.small{font-size:13px;margin:0}a{color:var(--ink);font-weight:650;text-decoration:none;border-bottom:1px solid var(--t,var(--c1))}
.timeline svg,.places svg{width:100%;height:auto}
footer{padding-top:14px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
@media print{main{padding:0}.disc{display:none}.mem{display:grid!important}summary .chev{display:none}a{border:0}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style></head><body><main>
<header class="hero"><div class="cover-wrap"><div class="disc"></div>${cover}</div>
<div><p class="eyebrow">Soundscape · Memory Album</p><h1>${esc(a.title)}</h1>
${a.subtitle ? `<p class="sub">${esc(a.subtitle)}</p>` : ""}<p class="range">${esc(range)}</p>
<dl class="stats"><div><dt>Songs</dt><dd>${st.songs}</dd></div><div><dt>Places</dt><dd>${st.places}</dd></div><div><dt>Feelings</dt><dd>${st.feelings}</dd></div><div><dt>Memories</dt><dd>${st.memories}</dd></div></dl></div></header>
<section aria-label="Feelings"><div class="head"><p class="label">Feelings · tap to filter</p></div><div class="mixbar">${mixbar}</div><div class="legend">${legend}</div></section>
<section aria-label="Tracklist"><div class="head"><p class="label">Tracklist</p><p class="label">${ms.length} tracks</p></div><ol class="tracks">${rows || "<li class='muted'>No memories</li>"}</ol></section>
<section class="timeline"><p class="label">Feeling timeline</p>${albumTimelineSvg(ms)}</section>
<section class="places"><p class="label">My places</p>${albumMapSvg(ms)}<p class="muted small">Dashed markers: music picked up from another person's Drop (their public place, not a visit).</p></section>
<footer>Made with Soundscape · private album made ${esc(formatDate(a.generatedAt.toISOString()))}.${a.includeNotes || Object.keys(a.photos).length ? " It contains private notes or photos you chose to include — share it only if you mean to." : " Private notes and photos were left out."} Listening links open external services.</footer>
</main>
<script>(function(){var on=null;function set(k){on=on===k?null:k;document.querySelectorAll("[data-k]").forEach(function(el){var me=el.getAttribute("data-k");if(el.tagName==="LI"){el.classList.toggle("dim",!!on&&me!==on)}else{el.setAttribute("aria-pressed",String(on===me));el.classList.toggle("dim",el.classList.contains("seg")&&!!on&&me!==on)}})}
document.querySelectorAll("button[data-k]").forEach(function(b){b.addEventListener("click",function(){set(b.getAttribute("data-k"))})});
window.addEventListener("beforeprint",function(){document.querySelectorAll("details").forEach(function(d){d.open=true})})})();</script>
</body></html>`;
}
