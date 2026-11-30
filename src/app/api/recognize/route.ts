import { createClient } from "@supabase/supabase-js";
import {
  errorResponse, isAllowedAudioType, MAX_CLIP_BYTES, normalizeAudd, type RecognizeResponse,
} from "@/lib/recognition/normalize";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const AUDD_ENDPOINT = "https://api.audd.io/";
const PROVIDER_TIMEOUT_MS = 20_000;

function json(body: RecognizeResponse, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function statusFor(body: RecognizeResponse): number {
  if (body.status !== "error") return 200;
  switch (body.code) {
    case "not_authenticated": return 401;
    case "rate_limited": case "monthly_limit": case "budget_reached": case "too_soon": case "provider_quota": return 429;
    case "too_large": return 413;
    case "empty_clip": case "unsupported_type": case "bad_request": case "bad_audio": return 400;
    case "timeout": return 504;
    case "missing_key": case "unavailable_in_demo": case "live_not_configured": return 503;
    default: return 502;
  }
}

const reply = (b: RecognizeResponse) => json(b, statusFor(b));

/**
 * In Live mode: verify the Supabase session, then consume one unit of the trusted recognition budget.
 * All limits (per-user daily/monthly, global monthly budget, minimum interval) are read inside the database
 * from prototype_config — nothing about the cap comes from the request.
 */
async function authorizeLive(req: Request): Promise<RecognizeResponse | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return errorResponse("live_not_configured");
  const token = req.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return errorResponse("not_authenticated");

  const sb = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: user, error: userErr } = await sb.auth.getUser(token);
  if (userErr || !user.user) return errorResponse("not_authenticated");

  const { data, error } = await sb.rpc("consume_recognition_quota_v2");
  if (error) return errorResponse(/consume_recognition_quota_v2/.test(error.message) ? "live_not_configured" : "provider_error");
  const q = data as { allowed: boolean; reason: string | null };
  if (q.allowed) return null;
  switch (q.reason) {
    case "global_budget": return errorResponse("budget_reached");
    case "user_monthly": return errorResponse("monthly_limit");
    case "too_soon": return errorResponse("too_soon");
    default: return errorResponse("rate_limited");
  }
}

export async function POST(req: Request) {
  const mode = process.env.NEXT_PUBLIC_APP_MODE === "live" ? "live" : "demo";
  if (mode === "demo" && process.env.DEMO_ALLOW_RECOGNITION !== "true") return reply(errorResponse("unavailable_in_demo"));

  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_CLIP_BYTES + 64 * 1024) return reply(errorResponse("too_large"));

  const token = process.env.AUDD_API_TOKEN;
  if (!token) return reply(errorResponse("missing_key"));

  if (mode === "live") {
    const denied = await authorizeLive(req);
    if (denied) return reply(denied);
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return reply(errorResponse("bad_request"));
  }
  const file = form.get("file");
  if (!(file instanceof File)) return reply(errorResponse("bad_request"));
  if (file.size === 0) return reply(errorResponse("empty_clip"));
  if (file.size > MAX_CLIP_BYTES) return reply(errorResponse("too_large"));
  if (!isAllowedAudioType(file.type)) return reply(errorResponse("unsupported_type"));

  // The clip is forwarded in memory only; it is never written to disk, storage or logs.
  const upstream = new FormData();
  upstream.set("api_token", token);
  upstream.set("return", "apple_music,spotify");
  upstream.set("file", file, file.name || "clip.webm");

  let res: Response;
  try {
    res = await fetch(AUDD_ENDPOINT, {
      method: "POST",
      body: upstream,
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (e) {
    const name = (e as Error)?.name;
    return reply(errorResponse(name === "TimeoutError" || name === "AbortError" ? "timeout" : "provider_error"));
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok && res.status !== 429) return reply(errorResponse("provider_error"));
  return reply(normalizeAudd(body, res.status));
}

export function GET() {
  return Response.json({ error: "Use POST with multipart/form-data (field: file)." }, { status: 405 });
}
