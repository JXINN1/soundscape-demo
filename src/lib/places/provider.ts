"use client";

import { nearbyCatalog } from "./catalog";

/**
 * Place suggestions for a coordinate. Sources, in order:
 *   1. the small verified-on-site KAIST catalog (approximate coordinates),
 *   2. an optional server-side provider (/api/places → Kakao Local) when KAKAO_REST_API_KEY is configured,
 *   3. the person's own previously saved place names (added by the caller).
 * Reverse geocoding returns addresses or nearby venues — candidates the person must confirm.
 * It never claims GPS identified a specific café or building.
 */
export interface PlaceCandidate {
  name: string;
  detail: string | null;
  lat: number;
  lng: number;
  distanceM: number | null;
  source: "catalog" | "provider_place" | "provider_address";
  catalogKey: string | null;
}

export interface ProviderStatus {
  configured: boolean;
  provider: string | null;
}

let statusCache: Promise<ProviderStatus> | null = null;

export function providerStatus(): Promise<ProviderStatus> {
  if (!statusCache) {
    statusCache = fetch("/api/places?status=1", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<ProviderStatus>) : { configured: false, provider: null }))
      .catch(() => ({ configured: false, provider: null }));
  }
  return statusCache;
}

export async function suggestPlaces(lat: number, lng: number, signal?: AbortSignal): Promise<{ candidates: PlaceCandidate[]; providerError: string | null }> {
  const catalog: PlaceCandidate[] = nearbyCatalog(lat, lng).map((p) => ({
    name: p.name, detail: "Soundscape beta place", lat: p.lat, lng: p.lng, distanceM: Math.round(p.distanceM),
    source: "catalog", catalogKey: p.key,
  }));
  let provider: PlaceCandidate[] = [];
  let providerError: string | null = null;
  const st = await providerStatus();
  if (st.configured) {
    try {
      const res = await fetch(`/api/places?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}`, { signal, cache: "no-store" });
      const body = (await res.json()) as { candidates?: PlaceCandidate[]; error?: string };
      if (!res.ok) providerError = body.error ?? "Place lookup failed.";
      else provider = body.candidates ?? [];
    } catch (e) {
      if ((e as Error).name !== "AbortError") providerError = "Place lookup is unavailable right now.";
    }
  }
  const seen = new Set<string>();
  const out: PlaceCandidate[] = [];
  for (const c of [...catalog, ...provider]) {
    const k = c.name.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return { candidates: out.slice(0, 8), providerError };
}

export async function searchPlaces(query: string, near: { lat: number; lng: number } | null): Promise<PlaceCandidate[]> {
  const st = await providerStatus();
  if (!st.configured || !query.trim()) return [];
  const qs = new URLSearchParams({ q: query.trim().slice(0, 60) });
  if (near) {
    qs.set("lat", near.lat.toFixed(5));
    qs.set("lng", near.lng.toFixed(5));
  }
  const res = await fetch(`/api/places?${qs}`, { cache: "no-store" });
  if (!res.ok) return [];
  return ((await res.json()) as { candidates?: PlaceCandidate[] }).candidates ?? [];
}
