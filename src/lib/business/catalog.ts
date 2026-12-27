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
    id: "partner_insights",
    audience: "partner",
    name: "Place Insights",
    price: "₩29,000",
    unit: "per month",
    pitch: "Know how your place feels. A monthly report on the moods, songs and hours people connect with around your spot — to set the playlist, plan events and time promotions.",
    includes: ["Mood mix and top songs near you, month over month", "Busiest hours and weekdays for music moments", "Returning listeners and what brings them back", "Anonymous and aggregated — never individuals"],
  },
  {
    id: "partner_featured",
    audience: "partner",
    name: "Featured Pick",
    price: "₩49,000",
    unit: "per month",
    pitch: "Put your place on the music map. Your songs greet everyone who opens Soundscape nearby — with your name on them and one tap to find you.",
    includes: ["Up to 5 songs labelled “Picked by” your place", "Highlighted pin and a song page with your note", "Optional sponsored rewards for top contributors", "Monthly pickup report"],
  },
  {
    id: "campus_event",
    audience: "partner",
    name: "Campus & Event Field",
    price: "Custom",
    unit: "per event",
    pitch: "Festivals, open days and club weeks get their own music field — and every attendee leaves with a shared recap of the day.",
    includes: ["Event map with your own Picks", "Shared recap and Wrapped-style cards for attendees", "Aggregate report for organisers"],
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
