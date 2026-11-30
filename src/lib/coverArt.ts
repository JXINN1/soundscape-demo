import { emotionColor } from "@/lib/domain/emotions";
import { hashString } from "@/lib/domain/fieldLayout";
import type { Emotion } from "@/lib/domain/types";

/**
 * Original, deterministic geometric cover art (no licensed artwork, no image-generation API).
 * Same title + feeling + variant → same picture. Used for Drops, collections, albums and exports.
 */
export function coverSvg(seed: string, emotion: Emotion | null, variant = hashString(seed) % 3, idSuffix = ""): string {
  const c = emotionColor(emotion);
  const n = hashString(seed);
  const dark = ["#232730", "#36314D", "#49333E", "#24334D"][n % 4];
  const a = (n % 75) - 35;
  const g = `g${idSuffix || n.toString(36)}`;
  const grain = `gr${idSuffix || n.toString(36)}`;
  const body =
    variant % 3 === 0
      ? `<circle cx="80" cy="80" r="57" fill="${dark}"/><path d="M80 23A57 57 0 0 1 137 80H80Z" fill="${c}"/>${[16, 25, 34, 43, 52]
          .map((r) => `<circle cx="80" cy="80" r="${r}" fill="none" stroke="#FFFFFF" stroke-opacity=".37" stroke-width=".8"/>`)
          .join("")}<circle cx="80" cy="80" r="11" fill="#F6F6F8"/><circle cx="80" cy="80" r="3" fill="${dark}"/>`
      : variant % 3 === 1
        ? `<rect x="20" y="20" width="120" height="120" rx="60" fill="${dark}"/><circle cx="57" cy="69" r="38" fill="${c}"/><circle cx="100" cy="100" r="40" fill="#E5E7EF" opacity=".75"/><path d="M22 101Q70 35 139 62M22 109Q70 43 139 70M22 117Q70 51 139 78" fill="none" stroke="${dark}" stroke-width=".8"/>`
        : `<path d="M0 105Q54 41 160 70V160H0Z" fill="${dark}"/><path d="M0 124Q70 58 160 100V160H0Z" fill="${c}"/><circle cx="116" cy="43" r="23" fill="#F3D98F"/><path d="M-10 143Q70 80 170 125M-10 150Q70 87 170 132" fill="none" stroke="#F7F7FA" stroke-width="1.1"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160"><defs><linearGradient id="${g}" x2="1" y2="1"><stop stop-color="${c}"/><stop offset="1" stop-color="#F6F6F8"/></linearGradient><pattern id="${grain}" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M0 1h1M3 4h1" stroke="${dark}" stroke-opacity=".14" stroke-width=".5"/></pattern></defs><rect width="160" height="160" fill="url(#${g})"/><g transform="rotate(${a} 80 80)">${body}</g><rect width="160" height="160" fill="url(#${grain})"/></svg>`;
}

export function coverDataUrl(seed: string, emotion: Emotion | null, variant?: number): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(coverSvg(seed, emotion, variant))}`;
}
