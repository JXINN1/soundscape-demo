import { createClient } from "@supabase/supabase-js";
import { issueVisitor, readCookie, verifyVisitor, VISITOR_COOKIE } from "@/lib/activity/visitor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Observed listening activity (live mode only). The browser reports a play start (from the official Spotify embed's
 * playback_started event) or an external Spotify open. This route:
 *   - accepts same-origin JSON only, with a small per-IP rate limit (per server instance),
 *   - identifies the visitor by a daily, HMAC-signed random cookie (no account, no fingerprint),
 *   - forwards to public.record_listen_event with the server-held ACTIVITY_SECRET, which validates the Drop/item,
 *     the field and deduplicates per visitor/track/place/day inside the database.
 * Client-supplied counters are never accepted. Failures never affect listening or saving.
 */

const KINDS = new Set(["play_start", "external_open"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WINDOW_MS = 60_000;
const PER_IP = 60;
const hits = new Map<string, { n: number; at: number }>();

function limited(ip: string): boolean {
  const now = Date.now();
  const cur = hits.get(ip);
  if (!cur || now - cur.at > WINDOW_MS) {
    hits.set(ip, { n: 1, at: now });
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v.at > WINDOW_MS) hits.delete(k);
    return false;
  }
  cur.n++;
  return cur.n > PER_IP;
}

const out = (body: { recorded: boolean; reason: string | null }, status = 200, cookie?: string) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...(cookie ? { "Set-Cookie": cookie } : {}) } });

export async function POST(req: Request) {
  if (process.env.NEXT_PUBLIC_APP_MODE !== "live") return out({ recorded: false, reason: "demo_mode_local" }, 404);
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const secret = process.env.ACTIVITY_SECRET;
  if (!url || !key) return out({ recorded: false, reason: "live_not_configured" }, 503);
  if (!secret || secret.length < 32) return out({ recorded: false, reason: "activity_not_configured" }, 503);

  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host || new URL(origin).host !== host) return out({ recorded: false, reason: "forbidden" }, 403);

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (limited(ip)) return out({ recorded: false, reason: "rate_limited" }, 429);

  let body: { kind?: unknown; dropId?: unknown; position?: unknown };
  try {
    body = await req.json();
  } catch {
    return out({ recorded: false, reason: "bad_request" }, 400);
  }
  const kind = String(body.kind ?? "");
  const dropId = String(body.dropId ?? "");
  const position = Number(body.position);
  if (!KINDS.has(kind) || !UUID.test(dropId) || !Number.isInteger(position) || position < 0 || position > 4) {
    return out({ recorded: false, reason: "bad_request" }, 400);
  }

  let visitor = verifyVisitor(secret, readCookie(req.headers.get("cookie"), VISITOR_COOKIE));
  let cookie: string | undefined;
  if (!visitor) {
    const v = issueVisitor(secret);
    visitor = v.id;
    const secure = new URL(req.url).protocol === "https:" ? "; Secure" : "";
    cookie = `${VISITOR_COOKIE}=${encodeURIComponent(v.value)}; Path=/api/activity; Max-Age=${v.maxAge}; HttpOnly; SameSite=Lax${secure}`;
  }

  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await sb.rpc("record_listen_event", {
    p_ingest_secret: secret, p_actor: `v1:${visitor}`, p_kind: kind, p_drop_id: dropId, p_position: position,
  });
  if (error) {
    const reason = /activity_not_configured/.test(error.message) ? "activity_not_configured"
      : /not_authorized/.test(error.message) ? "activity_secret_mismatch"
      : /drop_unavailable/.test(error.message) ? "drop_unavailable"
      : /invalid_positions/.test(error.message) ? "invalid_item" : "unavailable";
    return out({ recorded: false, reason }, reason === "drop_unavailable" || reason === "invalid_item" ? 404 : 503, cookie);
  }
  const r = data as { recorded: boolean; reason: string | null };
  return out({ recorded: !!r.recorded, reason: r.reason ?? null }, 200, cookie);
}
