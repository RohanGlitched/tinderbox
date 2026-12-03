// Headers shared by the public /api/v1 routes. Responses are CDN-cached and open (CORS *): there is no key and no quota,
// and the headers say so instead of pretending to a limit.
export const QUOTA_NOTE = "edge-cached, no quota";
export const DATA_SOURCE_NOTE = "Coingecko (attribution required, see terms)";

/** `public, s-maxage=<s>[, stale-while-revalidate=<swr>]` */
export const cc = (sMaxAge: number, swr?: number) => `public, s-maxage=${sMaxAge}${swr != null ? `, stale-while-revalidate=${swr}` : ""}`;

/** Common API headers; `extra` (content-type, a route's own cache-control, ...) wins over the defaults. */
export function apiHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "cache-control": cc(60, 300),
    "x-tinderbox-quota": QUOTA_NOTE,
    "x-data-source": DATA_SOURCE_NOTE,
    ...extra,
  };
}
