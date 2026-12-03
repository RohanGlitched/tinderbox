// A SOFT, best-effort rate limit for the routes that reach origin (position, spark, tick, watch/webhook GET).
// It is an in-memory counter per server instance: serverless instances do not share it, a cold start resets it, and responses served
// from the CDN never reach it. It stops one client hammering one instance; it is not a global or guaranteed limit.
export const RATE_LIMIT = { advisory: 60, hard: 120, windowSec: 60 } as const;
export const RATE_NOTE = "Advisory limit 60 requests a minute (the RateLimit-Policy header); responses are edge-cached. Over 120 requests a minute (twice the advisory figure, the x-ratelimit-hard header) a best-effort in-memory limit per server instance and per IP answers 429 with Retry-After. Not a global limit.";

/** headers every API response carries: the advisory policy (60 a minute) and the note */
export const RATE_HEADERS = {
  "ratelimit-policy": `${RATE_LIMIT.advisory};w=${RATE_LIMIT.windowSec}`,
  "x-ratelimit-hard": `${RATE_LIMIT.hard};w=${RATE_LIMIT.windowSec}`,
  "x-ratelimit-note": RATE_NOTE,
} as const;

export type Hit = { ok: boolean; limit: number; remaining: number; resetSec: number; retryAfterSec: number };

export function createLimiter(opts: { limit?: number; windowMs?: number; maxKeys?: number } = {}) {
  const limit = opts.limit ?? RATE_LIMIT.hard;
  const windowMs = opts.windowMs ?? RATE_LIMIT.windowSec * 1000;
  const maxKeys = opts.maxKeys ?? 5000;
  const seen = new Map<string, { start: number; n: number }>();
  return function hit(key: string, now = Date.now()): Hit {
    let e = seen.get(key);
    if (!e || now - e.start >= windowMs) {
      if (seen.size >= maxKeys) for (const [k, v] of seen) if (now - v.start >= windowMs) seen.delete(k);
      if (seen.size >= maxKeys) seen.clear(); // memory guard: forget everyone rather than grow without bound
      e = { start: now, n: 0 };
      seen.set(key, e);
    }
    e.n++;
    const resetSec = Math.max(1, Math.ceil((e.start + windowMs - now) / 1000));
    return { ok: e.n <= limit, limit, remaining: Math.max(0, limit - e.n), resetSec, retryAfterSec: resetSec };
  };
}

export const clientIp = (req: Request) => (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown";

const shared = createLimiter();

/**
 * null when the request may proceed; otherwise the 429 response to return. The per-request RateLimit header (remaining count) goes only on the
 * 429: success responses are CDN-cached and shared, so a count for one client's IP would be wrong for everyone else. `rl` is therefore empty on success.
 */
export function softLimit(req: Request, now = Date.now()): { blocked: Response | null; rl: Record<string, string> } {
  const h = shared(clientIp(req), now);
  const rl = { ratelimit: `limit=${h.limit}, remaining=${h.remaining}, reset=${h.resetSec}` };
  if (h.ok) return { blocked: null, rl: {} as Record<string, string> };
  return {
    blocked: new Response(JSON.stringify({ error: "Too many requests from this address on this server instance (over 120 a minute). Slow down, or use the edge-cached URLs.", note: RATE_NOTE }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": String(h.retryAfterSec), "cache-control": "no-store", "access-control-allow-origin": "*", ...RATE_HEADERS, ...rl },
    }),
    rl,
  };
}
