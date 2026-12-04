import { emotionLabel } from "@/lib/domain/emotions";
import type { Emotion } from "@/lib/domain/types";
import { HUBS_BY_KEY, type TrackEntry } from "./entries";

/**
 * Registered-content search for the shared field. Deterministic and pure: it only sees PUBLIC fields of field
 * Drops (song title, artist, public Drop title and message, place names/aliases, mood labels, curated tags).
 * Private notes, photos, recipient reflections, auth ids and emails are never part of a PublicDrop, so they cannot
 * match. No Spotify-catalog or AI call is involved.
 */

/** Unicode NFKC, case-folded, Latin diacritics removed (Hangul is kept intact), whitespace collapsed. */
export function normalizeText(s: string): string {
  const nfkc = s.normalize("NFKC").toLowerCase();
  // strip combining marks from Latin letters only (decomposing Hangul syllables would break Korean matching)
  const noMarks = nfkc.replace(/[a-zà-ÿĀ-ž]+/gi, (w) => w.normalize("NFD").replace(/[̀-ͯ]/g, ""));
  return noMarks.replace(/[\s 　]+/g, " ").trim();
}

/** Documented mood aliases (English + Korean) → feeling. "unspecified" means no feeling was tagged. */
export const MOOD_ALIASES: Record<Emotion | "unspecified", string[]> = {
  sad: ["sad", "sadness", "슬픔", "슬픈", "우울"],
  anger: ["anger", "angry", "화남", "분노", "화"],
  romantic: ["romantic", "romance", "love", "로맨틱", "사랑", "설렘"],
  happy: ["happy", "happiness", "joy", "행복", "기쁨", "즐거움"],
  nostalgic: ["nostalgic", "nostalgia", "그리움", "추억", "향수"],
  excited: ["excited", "energy", "신남", "신나는", "흥분", "에너지"],
  calm: ["calm", "peaceful", "relaxing", "차분", "차분한", "평온", "잔잔한", "편안"],
  unspecified: ["unspecified", "no feeling", "미지정"],
};

export type MatchField = "song" | "artist" | "title" | "message" | "place" | "mood" | "tag";

export interface SearchHit {
  entry: TrackEntry;
  matched: MatchField[];
  /** the public message, when it matched */
  excerpt: string | null;
  score: number;
}

function fieldsOf(e: TrackEntry): [MatchField, string][] {
  const d = e.drop;
  const hub = d.place.catalogKey ? HUBS_BY_KEY.get(d.place.catalogKey) : undefined;
  const moodKey = (e.emotion ?? "unspecified") as Emotion | "unspecified";
  const out: [MatchField, string][] = [];
  if (e.item) {
    out.push(["song", e.item.title]);
    out.push(["artist", e.item.artist]);
  }
  out.push(["title", d.title]);
  if (d.message) out.push(["message", d.message]);
  out.push(["place", d.place.name]);
  if (hub) for (const a of [hub.nameKo, hub.buildingCode ?? "", hub.collectionTitle]) if (a) out.push(["place", a]);
  out.push(["mood", emotionLabel(e.emotion)]);
  for (const a of MOOD_ALIASES[moodKey]) out.push(["mood", a]);
  for (const t of d.tags ?? []) out.push(["tag", t]);
  return out;
}

const WEIGHT: Record<MatchField, number> = { song: 6, artist: 5, tag: 4, title: 3, place: 3, mood: 2, message: 1 };

export function searchEntries(entries: TrackEntry[], query: string): SearchHit[] {
  const q = normalizeText(query);
  if (!q) return entries.map((entry) => ({ entry, matched: [], excerpt: null, score: 0 }));
  const tokens = q.split(" ").filter(Boolean);
  const hits: SearchHit[] = [];
  for (const entry of entries) {
    const fields = fieldsOf(entry).map(([f, v]) => [f, normalizeText(v)] as const);
    const matched = new Set<MatchField>();
    let score = 0;
    let all = true;
    for (const tok of tokens) {
      let any = false;
      for (const [f, v] of fields) {
        if (v.includes(tok)) {
          any = true;
          matched.add(f);
          score += WEIGHT[f] * (v === tok || v.startsWith(tok) ? 2 : 1);
        }
      }
      if (!any) {
        all = false;
        break;
      }
    }
    // a whole-phrase hit ranks above scattered tokens
    if (all && tokens.length > 1) for (const [f, v] of fields) if (v.includes(q)) score += WEIGHT[f] * 3;
    if (all) hits.push({ entry, matched: [...matched], excerpt: matched.has("message") ? entry.drop.message : null, score });
  }
  return hits.sort((a, b) => b.score - a.score || a.entry.key.localeCompare(b.entry.key));
}
