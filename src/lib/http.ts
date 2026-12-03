// Headers shared by the public /api/v1 routes. Responses are CDN-cached and open (CORS *): there is no key and no quota,
// and the headers say so instead of pretending to a limit.
import { RATE_HEADERS } from "./ratelimit";
export const QUOTA_NOTE = "edge-cached, no quota";
export const DATA_SOURCE_NOTE = "Coingecko (attribution required, see terms)";

/** `public, s-maxage=<s>[, stale-while-revalidate=<swr>]` */
export const cc = (sMaxAge: number, swr?: number) => `public, s-maxage=${sMaxAge}${swr != null ? `, stale-while-revalidate=${swr}` : ""}`;

/**
 * The CDN keeps the route's policy (s-maxage, stale-while-revalidate) via `cdn-cache-control`. Vercel strips s-maxage from the
 * client-visible Cache-Control, so that header also carries a small max-age (min(s-maxage, 30)) that a client can read and honour.
 */
export function cacheHeaders(value: string): Record<string, string> {
  const s = /s-maxage=(\d+)/.exec(value);
  if (!s || /no-store|private/.test(value)) return { "cache-control": value };
  const sMax = Number(s[1]);
  const swr = /stale-while-revalidate=(\d+)/.exec(value);
  const tail = swr ? `, stale-while-revalidate=${swr[1]}` : "";
  return {
    "cache-control": `public, max-age=${Math.min(sMax, 30)}, s-maxage=${sMax}${tail}`,
    "cdn-cache-control": `public, s-maxage=${sMax}${tail}`,
  };
}

/** Common API headers; `extra` (content-type, a route's own cache-control, ...) wins over the defaults. */
export function apiHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const merged: Record<string, string> = { "cache-control": cc(60, 300), ...extra };
  const { "cache-control": value, ...rest } = merged;
  return {
    "access-control-allow-origin": "*",
    ...cacheHeaders(value),
    "x-tinderbox-quota": QUOTA_NOTE,
    "x-data-source": DATA_SOURCE_NOTE,
    ...RATE_HEADERS,
    ...rest,
  };
}
