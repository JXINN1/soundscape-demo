/**
 * Per-song depth (mood kit v2 depth 1 light → 4 deep) for a single song, memory or Drop.
 *
 * Mood kit v2 defines depth for PLACES (how many songs of the dominant feeling are there). Single items had no
 * rule, so every song with the same feeling drew the same base orb (depth 3) and the map, the Archive and My
 * Musical World looked uniform. This module gives each item its own depth, from two signals, in order:
 *
 *  1. Words — how strongly the words around the song express the feeling: the person's own note or pickup
 *     reflection, a memory title, a Drop's public message/title, the curator's note on a Soundscape Pick.
 *     Intensifiers and strong feeling words (English + Korean) deepen it; softeners lighten it. Computed on the
 *     device from text the viewer can already see; nothing is sent anywhere and nothing new is stored.
 *  2. The song itself — when the words carry no intensity, a stable per-song shade from the song identity and
 *     feeling (FNV-1a hash, like the earlier mood-layer variants). The same song with the same feeling therefore
 *     has the same colour everywhere: map, Drop, pickup, Archive.
 *
 * Why not audio mood data: Spotify's audio-features endpoint (valence/energy) is closed to new apps since
 * 2024-11-27, and crowd mood tags (e.g. Last.fm) need another API key plus a network lookup per song on every
 * render. Either can be added later as an extra signal between 1 and 2 without changing callers.
 *
 * No feeling (unspecified) is always depth 1 — the whitish orb.
 */
import type { Emotion } from "@/lib/domain/types";
import type { Depth } from "./rules";

type Words = (string | null | undefined)[];

/** song identity: case/space-insensitive "title|artist" (the same song from Spotify or Apple Music matches) */
export function songKey(t: { title: string; artist: string } | null | undefined): string | null {
  if (!t) return null;
  const n = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
  const k = `${n(t.title)}|${n(t.artist)}`;
  return k === "|" ? null : k;
}

/* ---------- 1. words ---------- */

// Matched on lower-cased text. English entries are matched as words/phrases; Korean as substrings (agglutinative).
const INTENSIFIERS_EN = ["so", "very", "really", "extremely", "totally", "deeply", "completely", "truly", "absolutely", "incredibly", "forever", "most", "all night", "can't stop", "cannot stop", "on repeat"];
const INTENSIFIERS_KO = ["너무", "진짜", "정말", "완전", "엄청", "되게", "매우", "제일", "가장", "최고", "미친", "펑펑", "계속", "무한"];
const SOFTENERS_EN = ["a little", "a bit", "slightly", "kind of", "kinda", "sort of", "somewhat", "barely", "faintly", "a touch", "just a"];
const SOFTENERS_KO = ["조금", "살짝", "약간", "좀", "은은", "어렴풋", "그냥"];
// gentle descriptors: a light-to-middle shade
const GENTLE_EN = ["quiet", "soft", "gentle", "slow", "light", "easy", "mellow", "faint", "hush", "calm"];
const GENTLE_KO = ["잔잔", "조용", "고요", "포근", "편안", "느긋", "나른"];

const STRONG: Record<Emotion, { en: string[]; ko: string[] }> = {
  sad: { en: ["heartbroken", "heartbreak", "devastat", "cry", "cried", "crying", "tears", "grief", "lonely", "alone", "hurt", "aching", "ache"], ko: ["눈물", "울었", "울고", "슬퍼", "슬프", "외로", "아프", "아팠", "서러", "먹먹"] },
  anger: { en: ["furious", "rage", "hate", "angry", "mad", "scream", "pissed", "fed up"], ko: ["화나", "화가", "빡", "짜증", "열받", "분노", "억울"] },
  romantic: { en: ["in love", "love you", "my love", "kiss", "butterflies", "crush", "forever yours", "heart"], ko: ["사랑", "설레", "설렘", "좋아해", "두근", "고백", "연애"] },
  happy: { en: ["joy", "best day", "smile", "laugh", "grateful", "blessed", "sunshine", "happiest", "glow"], ko: ["행복", "기뻐", "기쁘", "웃음", "웃었", "좋았", "신나", "감사"] },
  nostalgic: { en: ["miss", "missing", "remember", "memories", "back then", "used to", "childhood", "old days", "years ago"], ko: ["그립", "그리워", "추억", "그때", "예전", "옛날", "어릴", "생각나"] },
  excited: { en: ["hyped", "can't wait", "pumped", "thrill", "rush", "electric", "let's go", "wild", "dance"], ko: ["신나", "두근", "설레", "기대", "짜릿", "흥분", "미쳤"] },
  calm: { en: ["peace", "peaceful", "still", "serene", "breathe", "breathing", "rest", "settle", "unwind"], ko: ["평온", "평화", "쉬고", "쉬는", "숨", "차분", "안정", "힐링"] },
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordRe = (list: string[]) => new RegExp(`(^|[^a-z'])(${list.map(esc).join("|")})(?=$|[^a-z'])`, "g");
const RE_INT = wordRe(INTENSIFIERS_EN);
const RE_SOFT = wordRe(SOFTENERS_EN);
const RE_GENTLE = wordRe(GENTLE_EN);
const RE_STRONG = Object.fromEntries(
  (Object.keys(STRONG) as Emotion[]).map((e) => [e, new RegExp(`(^|[^a-z'])(${STRONG[e].en.map(esc).join("|")})`, "g")]),
) as Record<Emotion, RegExp>;

const countRe = (re: RegExp, s: string) => (s.match(re) ?? []).length;
const countSub = (list: string[], s: string) => list.reduce((n, w) => n + (s.includes(w) ? 1 : 0), 0);

/**
 * Depth from words alone, or null when the words carry no intensity (then the song decides).
 * strong (≥3 points) → 4 · clear (1–2) → 3 · gentle → 2 · softened → 1.
 */
export function wordsDepth(emotion: Emotion | null, words: Words): Depth | null {
  if (!emotion) return null;
  const s = words.filter(Boolean).join(" \n ").normalize("NFKC").toLowerCase();
  if (!s.trim()) return null;
  const soft = countRe(RE_SOFT, s) + countSub(SOFTENERS_KO, s);
  const strong = Math.min(2, countRe(RE_STRONG[emotion], s) + countSub(STRONG[emotion].ko, s));
  const int = Math.min(2, countRe(RE_INT, s) + countSub(INTENSIFIERS_KO, s));
  const marks = /!{2,}|ㅠ{2,}|ㅜ{2,}/.test(s) ? 1 : 0;
  const gentle = countRe(RE_GENTLE, s) + countSub(GENTLE_KO, s);
  const score = strong + int + marks;
  if (soft > 0 && score <= 1) return 1;
  if (score >= 3) return 4;
  if (score >= 1) return 3;
  if (gentle > 0) return 2;
  return null;
}

/* ---------- 2. the song ---------- */

function fnv1a(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Stable per-song shade. Weighted 15 / 25 / 30 / 30 % for depth 1 / 2 / 3 / 4, so every colour source of the kit
 * appears while most songs stay clearly coloured (depth 1 is the palest, close to the cream Day background).
 */
export function songDepth(emotion: Emotion | null, song: string): Depth {
  if (!emotion) return 1;
  const b = fnv1a(`${song}::${emotion}`) % 20;
  return (b < 3 ? 1 : b < 8 ? 2 : b < 14 ? 3 : 4) as Depth;
}

/* ---------- item depth ---------- */

/**
 * Depth for one item. `song` = songKey(track), or any stable id when there is no song (a song-less moment).
 * `words` = the texts around it, most personal first.
 */
export function itemDepth(emotion: Emotion | null, song: string | null, words: Words = []): Depth {
  if (!emotion) return 1;
  return wordsDepth(emotion, words) ?? songDepth(emotion, song ?? "");
}

/* ---------- helpers for the app's shapes ---------- */

interface MemoryLike {
  id: string;
  emotion: Emotion | null;
  track: { title: string; artist: string } | null;
  note?: string | null;
  memoryTitle?: string | null;
}
/** A memory in the Archive: its own note / title, else the song. */
export function memoryDepth(m: MemoryLike): Depth {
  return itemDepth(m.emotion, songKey(m.track) ?? m.id, [m.note, m.memoryTitle]);
}

interface DropLike {
  id: string;
  emotion: Emotion | null;
  title?: string | null;
  message?: string | null;
  items: { title: string; artist: string }[];
}
/** A public Drop: its message / title, else its first song (or the Drop itself when it has none). */
export function dropDepth(d: DropLike): Depth {
  return itemDepth(d.emotion, songKey(d.items[0]) ?? d.id, [d.message, d.title]);
}
/** One song inside a Drop (track lists): the Drop's words, else that song. */
export function dropItemDepth(d: DropLike, item: { title: string; artist: string } | null): Depth {
  return itemDepth(d.emotion, songKey(item) ?? d.id, [d.message, d.title]);
}
