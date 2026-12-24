/**
 * What Soundscape could sell — proposals being validated with a real waitlist (no orders, no payments).
 * B2C keepsakes turn private memories into objects; B2B partner offers let places take part in the map.
 * Prices are proposed for the beta. Waitlist counts shown in the app are real (migration 0008), never invented.
 */
export type WaitlistProduct = "nfc_tag" | "printed_album" | "partner_featured" | "partner_insights" | "campus_event";

export interface Offer {
  id: WaitlistProduct;
  audience: "listener" | "partner";
  name: string;
  price: string;
  unit: string;
  pitch: string;
  includes: string[];
}

export const KEEPSAKES: Offer[] = [
  {
    id: "printed_album",
    audience: "listener",
    name: "Printed Memory Album",
    price: "₩19,900",
    unit: "from · 24 pages",
    pitch: "Your album, printed and bound — the songs, places, feelings and the words you chose to keep.",
    includes: ["Cover in your album's mood colours", "Tracklist with a scan-to-listen code per song", "Feeling timeline and places map", "Notes and photos only if you include them"],
  },
  {
    id: "nfc_tag",
    audience: "listener",
    name: "NFC Memory Tag",
    price: "₩9,900",
    unit: "per tag",
    pitch: "A small tag for a keyring, a gift or a frame. Tap it with a phone to open a collection.",
    includes: ["Opens a playlist or album you choose", "Works on iPhone and Android, no app", "Change what it opens any time"],
  },
];

export const PARTNER_OFFERS: Offer[] = [
  {
    id: "partner_featured",
    audience: "partner",
    name: "Featured Pick",
    price: "₩49,000",
    unit: "per month",
    pitch: "Your café or venue curates the Soundscape Picks at its spot on the map, labelled as yours.",
    includes: ["Up to 5 curated songs at your place", "'Picked by' label and link", "Monthly pickup report"],
  },
  {
    id: "partner_insights",
    audience: "partner",
    name: "Place Insights",
    price: "₩29,000",
    unit: "per month",
    pitch: "Anonymous, aggregated music and mood trends around your place — what people keep, when and how it felt.",
    includes: ["Feelings and top songs near you", "Pickups by hour and weekday", "Never individual listeners or their memories"],
  },
  {
    id: "campus_event",
    audience: "partner",
    name: "Campus & Event Field",
    price: "Custom",
    unit: "per event",
    pitch: "A festival, open day or club week gets its own shared music field and a recap for everyone who came.",
    includes: ["Event map with its own Picks", "Shared recap for attendees", "Aggregate report for organisers"],
  },
];

export const ALL_OFFERS: Offer[] = [...KEEPSAKES, ...PARTNER_OFFERS];
export const offerById = (id: WaitlistProduct) => ALL_OFFERS.find((o) => o.id === id)!;

export interface WaitlistState {
  /** listeners on each waitlist (preview: this browser only), including offline sign-ups if configured */
  counts: Partial<Record<WaitlistProduct, number>>;
  /** my place on the waitlists I joined (after any offline sign-ups) */
  mine: Partial<Record<WaitlistProduct, { position: number; since: string }>>;
  source: "live" | "preview";
  /** sign-ups collected outside the app (booth, survey), included in counts and shown as such */
  offline?: Partial<Record<WaitlistProduct, number>>;
}

/**
 * Sign-ups collected outside the app before in-app waitlists existed (e.g. a booth or survey sheet), set by the team
 * in NEXT_PUBLIC_WAITLIST_OFFLINE as JSON, e.g. {"printed_album":31,"nfc_tag":47}. Only real sign-ups belong here —
 * the app always labels them ("incl. 31 offline sign-ups"). Unset = 0.
 */
export function offlineSignups(raw = process.env.NEXT_PUBLIC_WAITLIST_OFFLINE): Partial<Record<WaitlistProduct, number>> {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    const ids = new Set(ALL_OFFERS.map((o) => o.id as string));
    return Object.fromEntries(Object.entries(v).filter(([k, n]) => ids.has(k) && Number.isInteger(n) && (n as number) > 0 && (n as number) < 100_000)) as Partial<Record<WaitlistProduct, number>>;
  } catch {
    return {};
  }
}

/** Adds the offline sign-ups to the counts; in-app sign-ups come after them in line. */
export function withOffline(s: Omit<WaitlistState, "offline">, off = offlineSignups()): WaitlistState {
  const counts = { ...s.counts };
  const mine = { ...s.mine };
  for (const [k, n] of Object.entries(off) as [WaitlistProduct, number][]) {
    counts[k] = (counts[k] ?? 0) + n;
    if (mine[k]) mine[k] = { ...mine[k]!, position: mine[k]!.position + n };
  }
  return { ...s, counts, mine, offline: off };
}

/** Minimum number of distinct contributors at a place before its insights are shown (privacy floor). */
export const INSIGHT_MIN_CONTRIBUTORS = 3;
