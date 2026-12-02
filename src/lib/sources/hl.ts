// Hyperliquid info API (public, weight-limited 1200/min per IP). We stay far below it.
import { Gate, fetchJSON } from "./http";

const gate = new Gate({ name: "hyperliquid", maxInFlight: 1, minSpacingMs: 400, perMinute: 100 });
const URL_ = "https://api.hyperliquid.xyz/info";

async function info<T>(body: Record<string, unknown>, ttlMs: number) {
  const b = JSON.stringify(body);
  const tag = `info:${body.type}${body.coin ? ":" + body.coin : ""}${body.req ? ":" + JSON.stringify(body.req) : ""}`;
  return fetchJSON<T>({ source: "hyperliquid", gate, url: URL_, logPath: tag, method: "POST", body: b, ttlMs });
}

export type HlAsset = { name: string; szDecimals: number; maxLeverage: number; isDelisted?: boolean; onlyIsolated?: boolean };
export type HlCtx = { funding: string; openInterest: string; markPx: string; oraclePx: string; midPx: string | null; impactPxs: string[] | null; dayNtlVlm: string; premium: string | null };
export type HlLevel = { px: string; sz: string; n: number };

export const hlApi = {
  metaAndCtxs: () => info<[{ universe: HlAsset[] }, HlCtx[]]>({ type: "metaAndAssetCtxs" }, 50_000),
  l2Book: (coin: string, nSigFigs?: number) =>
    info<{ coin: string; time: number; levels: [HlLevel[], HlLevel[]] }>({ type: "l2Book", coin, ...(nSigFigs ? { nSigFigs } : {}) }, 4 * 60_000),
  candles: (coin: string, interval: string, startTime: number, endTime: number) =>
    info<{ t: number; o: string; h: string; l: string; c: string; v: string }[]>({ type: "candleSnapshot", req: { coin, interval, startTime, endTime } }, 365 * 86_400_000),
};
