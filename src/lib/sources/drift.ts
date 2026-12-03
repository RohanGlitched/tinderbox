// Drift perpetuals, read on-chain from Solana mainnet (READ-ONLY: no keys, no signing). Drift's public data API does not resolve
// from the worker network and Coingecko has no tickers for it, so open interest is decoded from the PerpMarket accounts of the
// Drift program (dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH). PerpMarket is a 1,216-byte Anchor account at PDA ["perp_market", index u16 LE].
// Offsets (bytes, from the account start; layout of protocol-v2 state/perp_market.rs, AMM at 40, 936 bytes):
//   amm.oracle 40 (pubkey) | amm.base_asset_amount_long 304 (i128) | base_asset_amount_short 320 (i128) | base_asset_amount_with_amm 336 (i128)
//   | base_asset_amount_with_unsettled_lp 352 (i128) | name 1000 (32 bytes) | margin_ratio_initial 1136 (u32, 1e4) | market_index 1160 (u16)
//   | status 1162 (u8, 1 = active) | contract_type 1163 (u8, 0 = perpetual).
// Base amounts are in BASE_PRECISION (1e9) units of the market's base asset (a "1M" or "1K" prefix in the name means the unit is a million or a thousand tokens).
// Verification (no external published figure exists for it): Drift's own accounting identity
//   long + short = with_amm + with_unsettled_lp
// holds exactly on every market read (four independently stored i128 fields), and the decoded name and market_index agree with the account's PDA index
// on every market; a decode that fails either check is marked unverified and kept out of the rating (src/lib/model/params.ts DRIFT_IN_RATING).
// The oracle price stored in the account (last_oracle_price) is not used: it is the price at the last AMM update and can be far from the market.
// Open interest in dollars is counted as the mean of the users' long and short base amounts times Coingecko's price for the token, the same
// one-sided convention as the exchange rows.
import { PublicKey } from "@solana/web3.js";
import { rpc } from "./solana";

export const DRIFT_PROGRAM = "dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH";
export const DRIFT_PERP_MARKET_SIZE = 1216;
const BASE = 1e9;

export type DriftMarket = {
  index: number; name: string; symbol: string; /** tokens per base unit (1e6 for "1M", 1e3 for "1K") */ mult: number;
  long: number; short: number; withAmm: number; withLp: number; maxLev: number; status: number; contract: number; address: string;
  /** |long + short - (withAmm + withLp)| in base units: zero when the decode is right */
  identityGap: number; verified: boolean;
};

const i128 = (b: Buffer, o: number) => Number(b.readBigInt64LE(o + 8) * (1n << 64n) + b.readBigUInt64LE(o)) / BASE;

export function marketAddress(index: number) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(index);
  return PublicKey.findProgramAddressSync([Buffer.from("perp_market"), b], new PublicKey(DRIFT_PROGRAM))[0].toBase58();
}

/** "1MBONK-PERP" -> { symbol: "BONK", mult: 1e6 }; "SOL-PERP" -> { symbol: "SOL", mult: 1 } */
export function symbolOf(name: string): { symbol: string; mult: number } | null {
  const m = /^(1M|1K)?([A-Z0-9]+)-PERP$/.exec(name);
  if (!m) return null;
  return { symbol: m[2], mult: m[1] === "1M" ? 1e6 : m[1] === "1K" ? 1e3 : 1 };
}

export function decodePerpMarket(b: Buffer, expectIndex: number, address = ""): DriftMarket | null {
  if (b.length < DRIFT_PERP_MARKET_SIZE) return null;
  const name = b.subarray(1000, 1032).toString("utf8").replace(/\0.*$/, "").trim();
  const index = b.readUInt16LE(1160);
  const long = i128(b, 304), short = i128(b, 320), withAmm = i128(b, 336), withLp = i128(b, 352);
  const sym = symbolOf(name);
  const mri = b.readUInt32LE(1136);
  const gap = Math.abs(long + short - (withAmm + withLp));
  const scale = Math.max(1, Math.abs(long), Math.abs(short));
  return {
    index, name, symbol: sym?.symbol ?? "", mult: sym?.mult ?? 1, long, short, withAmm, withLp, maxLev: mri > 0 ? Math.round(1e4 / mri) : 0,
    status: b[1162], contract: b[1163], address, identityGap: gap,
    verified: index === expectIndex && Boolean(sym) && gap / scale < 1e-6 && long >= 0 && short <= 0,
  };
}

export type DriftSnapshot = { at: number; slot: number; markets: DriftMarket[]; checks: { read: number; verified: number; identityMaxGap: number; indexMismatch: number } };

export async function readDriftMarkets(maxIndex = 128): Promise<DriftSnapshot> {
  const keys = Array.from({ length: maxIndex }, (_, i) => marketAddress(i));
  const markets: DriftMarket[] = [];
  let slot = 0, mismatch = 0;
  for (let i = 0; i < keys.length; i += 100) {
    const chunk = keys.slice(i, i + 100);
    const r = await rpc<{ context: { slot: number }; value: ({ data: [string, string]; owner: string } | null)[] }>("mainnet", "getMultipleAccounts", [chunk, { encoding: "base64", commitment: "confirmed" }]);
    slot = Math.max(slot, r.context.slot);
    r.value.forEach((v, j) => {
      if (!v || v.owner !== DRIFT_PROGRAM) return;
      const m = decodePerpMarket(Buffer.from(v.data[0], "base64"), i + j, chunk[j]);
      if (!m) return;
      if (m.index !== i + j) mismatch++;
      markets.push(m);
    });
  }
  const active = markets.filter((m) => m.status === 1 && m.contract === 0);
  return { at: Date.now(), slot, markets: active, checks: { read: active.length, verified: active.filter((m) => m.verified).length, identityMaxGap: Math.max(0, ...active.map((m) => m.identityGap)), indexMismatch: mismatch } };
}

/** one-sided open interest in dollars at the given token price: the mean of the users' long and short sides */
export function driftOiUsd(m: Pick<DriftMarket, "long" | "short" | "mult">, tokenPrice: number) {
  return ((m.long + Math.abs(m.short)) / 2) * m.mult * tokenPrice;
}
