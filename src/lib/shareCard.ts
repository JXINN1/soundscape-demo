import { coverSvg } from "@/lib/coverArt";
import { CONTEXT_LABELS } from "@/lib/domain/drops";
import { emotionColor, emotionLabel } from "@/lib/domain/emotions";
import type { PublicDrop } from "@/lib/domain/types";

/**
 * Public Music Card (Field 04 card language). Contains ONLY public Drop fields — never private notes,
 * private photos or precise personal coordinates.
 */
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function wrap(text: string, max: number, lines: number): string[] {
  const words = text.split(/\s+/);
  const out: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > max) {
      out.push(cur.trim());
      cur = w;
      if (out.length === lines) break;
    } else cur = `${cur} ${w}`;
  }
  if (out.length < lines && cur.trim()) out.push(cur.trim());
  if (out.length === lines && words.join(" ").length > out.join(" ").length) out[lines - 1] = out[lines - 1].replace(/.{0,2}$/, "…");
  return out;
}

export function musicCardSvg(d: PublicDrop, theme: "day" | "night", url: string | null): string {
  // mood-layer palette (design/mood-kit/tokens/theme.css)
  const bg = theme === "night" ? "#212121" : "#FFF6EF";
  const ink = theme === "night" ? "#F4F1EC" : "#111111";
  const muted = theme === "night" ? "#9A9690" : "#8A847E";
  const line = theme === "night" ? "#3A3A3A" : "#EADFD5";
  const accent = ink;
  const c = emotionColor(d.emotion);
  const cover = coverSvg(d.id, d.emotion, undefined, "card").replace('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160">', "").replace(/<\/svg>$/, "");
  const title = wrap(d.title, 24, 2);
  const msg = d.message ? wrap(`“${d.message}”`, 44, 3) : [];
  const tracks = d.items.slice(0, 4);
  let y = 560;
  const parts: string[] = [];
  parts.push(`<text x="56" y="${y}" font-size="20" fill="${muted}" font-family="Geist, Arial, sans-serif">${esc(d.place.name)} · ${esc(CONTEXT_LABELS[d.context].label)}</text>`);
  y += 56;
  for (const t of title) {
    parts.push(`<text x="56" y="${y}" font-size="48" font-weight="700" letter-spacing="-2" fill="${ink}" font-family="Geist, Arial, sans-serif">${esc(t)}</text>`);
    y += 56;
  }
  y += 4;
  for (const m of msg) {
    parts.push(`<text x="56" y="${y}" font-size="22" fill="${ink}" font-family="Geist, Arial, sans-serif">${esc(m)}</text>`);
    y += 32;
  }
  y += 14;
  for (const t of tracks) {
    parts.push(`<text x="56" y="${y}" font-size="20" fill="${ink}" font-family="Geist, Arial, sans-serif" font-weight="600">${esc(t.title)}</text><text x="664" y="${y}" font-size="18" text-anchor="end" fill="${muted}" font-family="Geist, Arial, sans-serif">${esc(t.artist.slice(0, 26))}</text>`);
    y += 34;
  }
  if (!tracks.length) {
    parts.push(`<text x="56" y="${y}" font-size="20" fill="${muted}" font-family="Geist, Arial, sans-serif">A moment — song not identified yet</text>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="1080" viewBox="0 0 720 1080">
<rect width="720" height="1080" fill="${bg}"/>
<text x="56" y="84" font-size="30" font-weight="770" letter-spacing="-2" fill="${ink}" font-family="Geist, Arial, sans-serif">soundscape<tspan fill="${accent}">.</tspan></text>
<text x="664" y="84" font-size="16" text-anchor="end" fill="${muted}" font-family="Geist, Arial, sans-serif">${d.kind === "playlist" ? "PLAYLIST DROP" : "MOMENT DROP"}</text>
<svg x="56" y="120" width="608" height="380" viewBox="0 30 160 100" preserveAspectRatio="xMidYMid slice">${cover}</svg>
<rect x="56" y="120" width="608" height="380" rx="18" fill="none" stroke="${line}"/>
${parts.join("\n")}
<circle cx="66" cy="${1080 - 92}" r="9" fill="${c}"/>
<text x="84" y="${1080 - 86}" font-size="18" fill="${ink}" font-family="Geist, Arial, sans-serif">${esc(d.emotion ? emotionLabel(d.emotion) : "Feeling not shared")} · left by ${esc(d.alias || "an anonymous listener")}</text>
<line x1="56" x2="664" y1="${1080 - 60}" y2="${1080 - 60}" stroke="${line}"/>
<text x="56" y="${1080 - 28}" font-size="16" fill="${muted}" font-family="Geist, Arial, sans-serif">${esc(url ? url.replace(/^https?:\/\//, "") : "Every place has a soundtrack.")}</text>
<text x="664" y="${1080 - 28}" font-size="16" text-anchor="end" fill="${muted}" font-family="Geist, Arial, sans-serif">Pick up songs. Keep the moments.</text>
</svg>`;
}

/** Render the SVG card to a PNG blob in the browser. Falls back to SVG if the canvas is unavailable. */
export async function musicCardPng(svg: string): Promise<Blob> {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error("svg"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 1440;
    canvas.height = 2160;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas");
    ctx.drawImage(img, 0, 0, 1440, 2160);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
    if (!blob) throw new Error("png");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const t = document.createElement("textarea");
    t.value = text;
    t.setAttribute("readonly", "");
    t.style.position = "fixed";
    t.style.opacity = "0";
    (document.querySelector("dialog[open]") ?? document.body).appendChild(t);
    t.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    t.remove();
    return ok;
  }
}
