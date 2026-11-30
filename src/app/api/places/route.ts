/**
 * Optional place lookup proxy (server-only key). Provider: Kakao Local REST API
 *   - coord2address: https://dapi.kakao.com/v2/local/geo/coord2address.json?x=<lng>&y=<lat>
 *   - keyword search: https://dapi.kakao.com/v2/local/search/keyword.json?query=..&x=..&y=..&radius=..&sort=distance
 * Header: Authorization: KakaoAK <KAKAO_REST_API_KEY>
 * Before enabling, review Kakao's quota, terms and storage rules. Results are suggestions the person confirms;
 * only the confirmed place NAME and coordinates are saved by Soundscape.
 * Without the key this route reports configured:false and the app uses its catalog + manual naming.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KAKAO = "https://dapi.kakao.com/v2/local";

interface Candidate {
  name: string;
  detail: string | null;
  lat: number;
  lng: number;
  distanceM: number | null;
  source: "provider_place" | "provider_address";
  catalogKey: null;
}

function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function num(v: string | null, min: number, max: number): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

async function kakao(path: string, params: Record<string, string>, key: string) {
  const res = await fetch(`${KAKAO}/${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `KakaoAK ${key}` },
    signal: AbortSignal.timeout(6000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`provider_${res.status}`);
  return res.json() as Promise<{ documents?: Record<string, unknown>[] }>;
}

export async function GET(req: Request) {
  const key = process.env.KAKAO_REST_API_KEY;
  const url = new URL(req.url);
  if (url.searchParams.get("status")) return json({ configured: !!key, provider: key ? "kakao" : null });
  if (!key) return json({ configured: false, candidates: [] });

  const lat = num(url.searchParams.get("lat"), -90, 90);
  const lng = num(url.searchParams.get("lng"), -180, 180);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 60);

  try {
    const out: Candidate[] = [];
    if (q) {
      const params: Record<string, string> = { query: q, size: "10" };
      if (lat != null && lng != null) Object.assign(params, { x: String(lng), y: String(lat), radius: "20000", sort: "distance" });
      const r = await kakao("search/keyword.json", params, key);
      for (const d of r.documents ?? []) out.push(toPlace(d));
      return json({ configured: true, candidates: out.filter(valid) });
    }
    if (lat == null || lng == null) return json({ error: "lat and lng are required" }, 400);
    // Address for the coordinate + nearby cafés (the beta's most common capture venue). Both are only suggestions.
    const [addr, cafes] = await Promise.allSettled([
      kakao("geo/coord2address.json", { x: String(lng), y: String(lat) }, key),
      kakao("search/keyword.json", { query: "카페", x: String(lng), y: String(lat), radius: "250", sort: "distance", size: "5" }, key),
    ]);
    if (cafes.status === "fulfilled") for (const d of cafes.value.documents ?? []) out.push(toPlace(d));
    if (addr.status === "fulfilled") {
      const d = addr.value.documents?.[0] as { address?: { address_name?: string; region_3depth_name?: string; region_2depth_name?: string }; road_address?: { address_name?: string; building_name?: string } } | undefined;
      if (d) {
        const area = [d.address?.region_3depth_name, d.address?.region_2depth_name].filter(Boolean).join(", ");
        const building = d.road_address?.building_name?.trim();
        if (building) out.unshift({ name: building, detail: d.road_address?.address_name ?? null, lat, lng, distanceM: null, source: "provider_address", catalogKey: null });
        if (area) out.push({ name: area, detail: "Area from your coordinates (not a specific venue)", lat, lng, distanceM: null, source: "provider_address", catalogKey: null });
      }
    }
    if (addr.status === "rejected" && cafes.status === "rejected") return json({ error: "Place lookup failed." }, 502);
    return json({ configured: true, candidates: out.filter(valid) });
  } catch {
    return json({ error: "Place lookup failed." }, 502);
  }
}

function toPlace(d: Record<string, unknown>): Candidate {
  return {
    name: String(d.place_name ?? "").slice(0, 80),
    detail: (d.road_address_name as string) || (d.address_name as string) || null,
    lat: Number(d.y),
    lng: Number(d.x),
    distanceM: d.distance ? Number(d.distance) : null,
    source: "provider_place",
    catalogKey: null,
  };
}

function valid(c: Candidate) {
  return c.name && Number.isFinite(c.lat) && Number.isFinite(c.lng);
}
