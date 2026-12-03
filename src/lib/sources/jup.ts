// Jupiter quote client. Measured Dec 3 2026: api.jup.ag/swap/v1/quote answers without a key and
// reports its own limit in x-ratelimit-* headers (100 per window, shared with lite-api.jup.ag by IP).
// We pace at 1 request a second either way. With JUPITER_API_KEY the key is sent as x-api-key.
// If the keyless host ever answers 401/403 the client falls back to lite-api.jup.ag, and the
// source is recorded on every ladder. Quotes are cached briefly so a sweep is reproducible.
import { Gate, fetchJSON } from "./http";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

function cfg() {
  const key = process.env.JUPITER_API_KEY;
  const base = process.env.JUPITER_BASE || "https://api.jup.ag";
  return { key, base, rps: 1 };
}
let gate: Gate | null = null;
function g() {
  if (!gate) {
    const { rps } = cfg();
    gate = new Gate({ name: "jupiter", maxInFlight: 1, minSpacingMs: Math.ceil(1000 / rps), perMinute: Math.floor(rps * 60) });
  }
  return gate;
}

export type JupQuote = {
  inputMint: string; outputMint: string; inAmount: string; outAmount: string; priceImpactPct: string;
  routePlan: { swapInfo: { label?: string; ammKey: string }; percent: number }[];
};

export async function jupQuote(inputMint: string, outputMint: string, amount: bigint | number, ttlMs = 60_000) {
  const { key, base } = cfg();
  const amt = typeof amount === "bigint" ? amount : BigInt(Math.floor(amount));
  const q = `/swap/v1/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amt}&slippageBps=5000&restrictIntermediateTokens=true`;
  const go = (b: string) => fetchJSON<JupQuote>({ source: "jupiter", gate: g(), url: b + q, logPath: q, headers: key ? { "x-api-key": key } : {}, ttlMs, retries: 3 });
  try {
    return await go(base);
  } catch (e) {
    const st = (e as { status?: number }).status;
    if (!key && (st === 401 || st === 403)) return go("https://lite-api.jup.ag");
    throw e;
  }
}

export function jupMode() {
  const { key, rps } = cfg();
  return { keyed: Boolean(key), rps };
}
