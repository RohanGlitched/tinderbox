// Jupiter quote client. Keyless lite-api is capped low (we pace at 0.45 req/s); with a free key
// on api.jup.ag the pace is 0.9 req/s. Quotes are cached briefly so a sweep is reproducible.
import { Gate, fetchJSON } from "./http";

export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

function cfg() {
  const key = process.env.JUPITER_API_KEY;
  const base = key ? process.env.JUPITER_BASE || "https://api.jup.ag" : "https://lite-api.jup.ag";
  return { key, base, rps: key ? 0.9 : 0.45 };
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
  return fetchJSON<JupQuote>({ source: "jupiter", gate: g(), url: base + q, logPath: q, headers: key ? { "x-api-key": key } : {}, ttlMs, retries: 3 });
}

export function jupMode() {
  const { key, rps } = cfg();
  return { keyed: Boolean(key), rps };
}
