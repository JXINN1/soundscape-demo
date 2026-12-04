import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Minimal signed visitor id for deduplicating play/open activity (server-only). It is a random id, valid for ONE
 * Asia/Seoul calendar day (the dedup window), HMAC-signed with ACTIVITY_SECRET. No fingerprinting, no account.
 * Cookie value: v1.<32 hex id>.<YYYY-MM-DD>.<signature>
 */

export const VISITOR_COOKIE = "ss_vid";

export function seoulDay(at: Date = new Date()): string {
  return new Date(at.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
}

function sign(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url").slice(0, 32);
}

export function issueVisitor(secret: string, now: Date = new Date()): { id: string; value: string; maxAge: number } {
  const id = randomBytes(16).toString("hex");
  const day = seoulDay(now);
  const payload = `v1.${id}.${day}`;
  // seconds until the end of the Seoul day
  const end = Date.parse(`${day}T24:00:00+09:00`);
  return { id, value: `${payload}.${sign(secret, payload)}`, maxAge: Math.max(60, Math.floor((end - now.getTime()) / 1000)) };
}

/** Returns the id if the cookie is authentic and from today (Seoul); otherwise null. */
export function verifyVisitor(secret: string, value: string | null | undefined, now: Date = new Date()): string | null {
  const m = value?.match(/^v1\.([0-9a-f]{32})\.(\d{4}-\d{2}-\d{2})\.([A-Za-z0-9_-]{32})$/);
  if (!m) return null;
  const [, id, day, sig] = m;
  if (day !== seoulDay(now)) return null;
  const want = Buffer.from(sign(secret, `v1.${id}.${day}`));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}
