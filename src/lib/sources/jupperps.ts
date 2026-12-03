// Jupiter Perpetuals, read straight from Solana mainnet (READ-ONLY: no keys, no signing, no transactions).
//
// Program PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu, JLP pool 5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq.
// Accounts are Anchor accounts (8-byte discriminator = sha256("account:<Name>")[0..8], then borsh). There is no
// published IDL from Jupiter; the layouts below follow the community IDL (github.com/julianfssen/jupiter-perps-anchor-idl-parsing,
// src/idl/jupiter-perpetuals-idl-json.json) and were checked field by field against live accounts on Dec 3 2026:
// - Position: live accounts are 216 bytes (the IDL's 210 plus 6 zero bytes of padding); entry price, size and collateral
//   decode to exactly what Jupiter's own API (perps-api.jup.ag/v1/positions) reports for the same position.
// - Custody: owned, locked, guaranteedUsd, globalShortSizes and globalShortAveragePrices decode to exactly what
//   perps-api.jup.ag/v1/jlp-info reports; accounts are reallocated to 2,000 bytes (1,128 for the newer JUPUSD custody),
//   we decode the 1,060-byte prefix the IDL describes.
// - Pool: aumUsd matches jlp-info's aumUsd.
// Prices come from the Doves oracle feeds each custody points at (program DoVEsk76QybCEHQGzkvYPWLQu9gzNoZZZt3TPiL597e).
//
// Open interest per market, from the custody account (one getMultipleAccounts call, exact on-chain aggregates):
// - short: `assets.globalShortSizes` (USD at entry) and `assets.globalShortAveragePrices`.
// - long: the custody keeps no USD total for longs. It keeps `assets.locked` (the tokens reserved to pay longs, which equals
//   the sum of long positions' size in tokens at entry) and `assets.guaranteedUsd` (sum of long size minus collateral).
//   Long OI at mark = locked x oracle price. Long size at entry (what Jupiter shows as "size") needs the positions themselves:
//   the optional position scan (`scanPositions`) sums them and checks itself against both custody aggregates.
// Measured Dec 3 2026 on a full scan of the 585,029 SOL position accounts: open longs summed to 465,818 SOL against
// locked 464,779 (0.22%), size minus collateral $24.60M against guaranteedUsd $24.53M (0.27%), open shorts $5.746M against
// globalShortSizes $5.734M (0.2%, the reads were seconds apart).
import { Gate, fetchJSON } from "./http";
import { rpcUrl } from "./solana";

export const PERPS_PROGRAM = "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";
export const JLP_POOL = "5BUwFW4nRbftYTDMbgxykoFWqWHPzahFSNAaaaJtVKsq";
/** The pool's custodies as of Dec 3 2026 (the live list is read from the pool account; these save a round trip). */
export const KNOWN_CUSTODIES: Record<string, string> = {
  SOL: "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz",
  ETH: "AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn",
  BTC: "5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm",
  USDC: "G18jKKXQwBbrHeiK3C9MRXhkHsLHf7XgCSisykV46EZa",
  USDT: "4vkNeXiYEUizLdrpdPS1eC2mccyM4NUPRtERrk6ZETkk",
  JUPUSD: "DdwY1ELc9rRK7xNL3hTXabSFBmVrTPpfsUZSv2Y3LL1U",
};
export const MINT_SYMBOL: Record<string, string> = {
  So11111111111111111111111111111111111111112: "SOL",
  "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs": "ETH",
  "3NZ9JMVBmGAqocybic2c7LQCJScmgsAZ6vQqTDzcqmJh": "BTC",
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC",
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT",
  JuprjznTrTSp2UFa3ZBUFgwdAmtZCq4MQCwysN55USD: "JUPUSD",
};
export const DISC = { position: "aabc8fe47a40f7d0", custody: "01b830515d833f91", pool: "f19a6d0411b16dbc", priceFeed: "bd67fc179823f39c", agPriceFeed: "70f98bd9d7d0f936" } as const;
/** live Position account size (bytes) */
export const POSITION_SIZE = 216;
export const USD_DECIMALS = 6;
export const BPS = 10_000n;
export const DBPS = 100_000n;
export const RATE_POWER = 1_000_000_000n;
const HOURS_PER_YEAR = 24n * 365n;

// ---------- base58 (no dependency, so the decoder runs in tests and on the edge alike) ----------

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function b58encode(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let s = "";
  while (n > 0n) {
    s = B58[Number(n % 58n)] + s;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    s = "1" + s;
  }
  return s;
}
export function b58decode(s: string): Uint8Array {
  let n = 0n;
  for (const c of s) {
    const i = B58.indexOf(c);
    if (i < 0) throw new Error("not base58");
    n = n * 58n + BigInt(i);
  }
  const out: number[] = [];
  while (n > 0n) {
    out.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  for (const c of s) {
    if (c !== "1") break;
    out.unshift(0);
  }
  return Uint8Array.from(out);
}
/** A Solana address: base58 that decodes to exactly 32 bytes. */
export function isAddress(s: string): boolean {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s)) return false;
  try {
    return b58decode(s).length === 32;
  } catch {
    return false;
  }
}

// ---------- borsh reader ----------

export class Reader {
  constructor(readonly b: Buffer, public o = 8) {}
  pk() { const v = b58encode(this.b.subarray(this.o, this.o + 32)); this.o += 32; return v; }
  u8() { return this.b.readUInt8(this.o++); }
  i8() { return this.b.readInt8(this.o++); }
  bool() { return this.u8() !== 0; }
  u32() { const v = this.b.readUInt32LE(this.o); this.o += 4; return v; }
  f32() { const v = this.b.readFloatLE(this.o); this.o += 4; return v; }
  u64() { const v = this.b.readBigUInt64LE(this.o); this.o += 8; return v; }
  i64() { const v = this.b.readBigInt64LE(this.o); this.o += 8; return v; }
  u128() { const lo = this.b.readBigUInt64LE(this.o); const hi = this.b.readBigUInt64LE(this.o + 8); this.o += 16; return (hi << 64n) | lo; }
  str() { const n = this.u32(); const v = this.b.subarray(this.o, this.o + n).toString("utf8"); this.o += n; return v; }
  skip(n: number) { this.o += n; return this; }
}

function checkDisc(b: Buffer, hex: string, what: string) {
  if (b.length < 8 || b.subarray(0, 8).toString("hex") !== hex) throw new Error(`not a Jupiter Perpetuals ${what} account`);
}

// ---------- accounts ----------

export type Side = "long" | "short";
export type Position = {
  owner: string; pool: string; custody: string; collateralCustody: string;
  openTime: number; updateTime: number; side: Side | "none";
  /** entry price, USD with 6 decimals */
  price: bigint; sizeUsd: bigint; collateralUsd: bigint; realisedPnlUsd: bigint;
  cumulativeInterestSnapshot: bigint; lockedAmount: bigint;
};
export function decodePosition(b: Buffer): Position {
  checkDisc(b, DISC.position, "Position");
  const r = new Reader(b);
  const owner = r.pk(), pool = r.pk(), custody = r.pk(), collateralCustody = r.pk();
  const openTime = Number(r.i64()), updateTime = Number(r.i64());
  const s = r.u8();
  const side = s === 1 ? "long" : s === 2 ? "short" : "none";
  return { owner, pool, custody, collateralCustody, openTime, updateTime, side, price: r.u64(), sizeUsd: r.u64(), collateralUsd: r.u64(), realisedPnlUsd: r.i64(), cumulativeInterestSnapshot: r.u128(), lockedAmount: r.u64() };
}

export type FundingRateState = { cumulativeInterestRate: bigint; lastUpdate: number; hourlyFundingDbps: bigint };
export type Custody = {
  pool: string; mint: string; tokenAccount: string; decimals: number; isStable: boolean;
  oracleAccount: string;
  pricing: { tradeImpactFeeScalar: bigint; swapSpread: bigint; maxLeverage: bigint; maxGlobalLongSizes: bigint; maxGlobalShortSizes: bigint };
  permissions: { increase: boolean; decrease: boolean; liquidate: boolean };
  targetRatioBps: bigint;
  assets: { feesReserves: bigint; owned: bigint; locked: bigint; guaranteedUsd: bigint; globalShortSizes: bigint; globalShortAveragePrices: bigint };
  fundingRateState: FundingRateState;
  increasePositionBps: bigint; decreasePositionBps: bigint; maxPositionSizeUsd: bigint;
  dovesOracle: string;
  jumpRateState: { minRateBps: bigint; maxRateBps: bigint; targetRateBps: bigint; targetUtilizationRate: bigint };
  dovesAgOracle: string;
  priceImpact: { feeFactor: bigint; exponent: number; deltaImbalanceThresholdDecimal: bigint; maxFeeBps: bigint };
  debt: bigint; borrowLendInterestsAccured: bigint;
};
export function decodeCustody(b: Buffer): Custody {
  checkDisc(b, DISC.custody, "Custody");
  const r = new Reader(b);
  const pool = r.pk(), mint = r.pk(), tokenAccount = r.pk();
  const decimals = r.u8(), isStable = r.bool();
  const oracleAccount = r.pk(); r.u8(); r.u64(); r.u32(); // oracleType, buffer, maxPriceAgeSec
  const pricing = { tradeImpactFeeScalar: r.u64(), swapSpread: (r.u64(), r.u64()), maxLeverage: r.u64(), maxGlobalLongSizes: r.u64(), maxGlobalShortSizes: r.u64() };
  const p = [r.bool(), r.bool(), r.bool(), r.bool(), r.bool(), r.bool(), r.bool()];
  const targetRatioBps = r.u64();
  const assets = { feesReserves: r.u64(), owned: r.u64(), locked: r.u64(), guaranteedUsd: r.u64(), globalShortSizes: r.u64(), globalShortAveragePrices: r.u64() };
  const fundingRateState = { cumulativeInterestRate: r.u128(), lastUpdate: Number(r.i64()), hourlyFundingDbps: r.u64() };
  r.u8(); r.u8(); // bump, tokenAccountBump
  const increasePositionBps = r.u64(), decreasePositionBps = r.u64(), maxPositionSizeUsd = r.u64();
  const dovesOracle = r.pk();
  const jumpRateState = { minRateBps: r.u64(), maxRateBps: r.u64(), targetRateBps: r.u64(), targetUtilizationRate: r.u64() };
  const dovesAgOracle = r.pk();
  r.skip(60 * 8 + 8); // priceImpactBuffer.openInterest[60], lastUpdated
  const priceImpact = { feeFactor: r.u64(), exponent: r.f32(), deltaImbalanceThresholdDecimal: r.u64(), maxFeeBps: r.u64() };
  r.skip(5 * 8 + 32); // borrowLendParameters, borrowsFundingRateState
  const debt = r.u128(), borrowLendInterestsAccured = r.u128();
  return {
    pool, mint, tokenAccount, decimals, isStable, oracleAccount, pricing,
    permissions: { increase: p[3], decrease: p[4], liquidate: p[6] },
    targetRatioBps, assets, fundingRateState, increasePositionBps, decreasePositionBps, maxPositionSizeUsd,
    dovesOracle, jumpRateState, dovesAgOracle, priceImpact, debt, borrowLendInterestsAccured,
  };
}

export type Pool = { name: string; custodies: string[]; aumUsd: bigint };
export function decodePool(b: Buffer): Pool {
  checkDisc(b, DISC.pool, "Pool");
  const r = new Reader(b);
  const name = r.str();
  const n = r.u32();
  const custodies = Array.from({ length: n }, () => r.pk());
  return { name, custodies, aumUsd: r.u128() };
}

/**
 * Doves oracle feeds. PriceFeed (discriminator bd67fc179823f39c): pair [u8;32], signer [u8;33], price u64, expo i8, timestamp i64.
 * AgPriceFeed (70f98bd9d7d0f936, the aggregate of Edge, Chainlink and Pyth the custody's `dovesAgOracle` points at):
 * mint, edgeFeed, clFeed, pythFeed, pythFeedId (5 x 32 bytes), price u64, expo i8, timestamp i64.
 * On Dec 3 2026 the plain feeds were last written in June 2026; the aggregate feeds are the live ones.
 */
export type OraclePrice = { price: bigint; expo: number; timestamp: number; usd: number; kind: "ag" | "plain" };
export function decodePriceFeed(b: Buffer): OraclePrice {
  const d = b.subarray(0, 8).toString("hex");
  const at = d === "70f98bd9d7d0f936" ? { o: 8 + 160, kind: "ag" as const } : d === "bd67fc179823f39c" ? { o: 8 + 32 + 33, kind: "plain" as const } : null;
  if (!at || b.length < at.o + 17) throw new Error("not a Doves price feed");
  const r = new Reader(b, at.o);
  const price = r.u64(), expo = r.i8(), timestamp = Number(r.i64());
  return { price, expo, timestamp, usd: Number(price) * 10 ** expo, kind: at.kind };
}

// ---------- pool math (integer, as the program does it) ----------

export const divCeil = (a: bigint, b: bigint) => (b === 0n ? 0n : a % b === 0n ? a / b : a / b + (a > 0n === b > 0n ? 1n : 0n));
export const usd6 = (x: bigint) => Number(x) / 1e6;

export function debtOf(c: Custody) {
  const d = c.debt - c.borrowLendInterestsAccured;
  return divCeil(d > 0n ? d : 0n, RATE_POWER);
}
/** tokens the custody owns (including what it has lent out) and tokens reserved for open positions */
export const ownedOf = (c: Custody) => c.assets.owned + debtOf(c);
export const lockedOf = (c: Custody) => c.assets.locked + debtOf(c);

/** Hourly borrow rate in RATE_POWER units (linear when hourlyFundingDbps is set, else the jump-rate curve). */
export function hourlyBorrowRate(c: Custody): bigint {
  const owned = ownedOf(c), locked = lockedOf(c);
  if (c.fundingRateState.hourlyFundingDbps !== 0n) {
    const h = (c.fundingRateState.hourlyFundingDbps * RATE_POWER) / DBPS;
    return owned > 0n && locked > 0n ? divCeil(locked * h, owned) : 0n;
  }
  const { minRateBps, maxRateBps, targetRateBps, targetUtilizationRate: tu } = c.jumpRateState;
  const util = owned > 0n && locked > 0n ? (locked * RATE_POWER) / owned : 0n;
  let yearly: bigint;
  if (util <= tu) yearly = ((divCeil((targetRateBps - minRateBps) * util, tu || 1n) + minRateBps) * RATE_POWER) / BPS;
  else {
    const rd = maxRateBps > targetRateBps ? maxRateBps - targetRateBps : 0n;
    const ud = util > tu ? util - tu : 0n;
    const den = RATE_POWER > tu ? RATE_POWER - tu : 1n;
    yearly = ((divCeil(rd * ud, den) + targetRateBps) * RATE_POWER) / BPS;
  }
  return yearly / HOURS_PER_YEAR;
}

/** Cumulative interest now (the stored value plus the accrual since its last update). */
export function cumulativeInterestNow(c: Custody, nowSec: number): bigint {
  const st = c.fundingRateState;
  if (nowSec <= st.lastUpdate || c.assets.owned === 0n) return st.cumulativeInterestRate;
  return st.cumulativeInterestRate + divCeil(hourlyBorrowRate(c) * BigInt(nowSec - st.lastUpdate), 3600n);
}

export type Liquidation = {
  /** USD, 6 decimals */
  liquidationPrice: bigint;
  closeFeeUsd: bigint; borrowFeeUsd: bigint; priceImpactFeeBps: bigint; closeFeeBps: bigint;
  /** the loss at which the position is liquidated: size / max leverage + close fee + borrow fee */
  maxLossUsd: bigint;
  maxLeverage: number;
};
/**
 * Jupiter Perpetuals liquidation price (the program's rule, as in Jupiter's docs and the community example
 * src/examples/get-liquidation-price.ts):
 *   closeFeeUsd  = sizeUsd x (decreasePositionBps + priceImpactFeeBps) / 10_000, priceImpactFeeBps = ceil(sizeUsd x 10_000 / tradeImpactFeeScalar)
 *   borrowFeeUsd = (cumulativeInterest(collateral custody, now) - position.cumulativeInterestSnapshot) x sizeUsd / 1e9
 *   maxLossUsd   = sizeUsd x 10_000 / maxLeverage(bps) + closeFeeUsd + borrowFeeUsd
 *   priceDiff    = |maxLossUsd - collateralUsd| x entryPrice / sizeUsd
 *   long:  entry - priceDiff (entry + priceDiff when the fees already exceed the collateral); short: the mirror.
 * The position is liquidated when collateral minus losses and fees falls to size / max leverage.
 */
export function liquidationOf(p: Position, custody: Custody, collateralCustody: Custody, nowSec: number): Liquidation {
  const scalar = custody.pricing.tradeImpactFeeScalar;
  const priceImpactFeeBps = scalar > 0n ? divCeil(p.sizeUsd * BPS, scalar) : 0n;
  const closeFeeBps = custody.decreasePositionBps + priceImpactFeeBps;
  const closeFeeUsd = (p.sizeUsd * closeFeeBps) / BPS;
  const ci = cumulativeInterestNow(collateralCustody, nowSec) - p.cumulativeInterestSnapshot;
  const borrowFeeUsd = ci > 0n ? divCeil(ci * p.sizeUsd, RATE_POWER) : 0n;
  const maxLev = custody.pricing.maxLeverage > 0n ? custody.pricing.maxLeverage : 1n;
  const maxLossUsd = (p.sizeUsd * BPS) / maxLev + closeFeeUsd + borrowFeeUsd;
  const margin = p.collateralUsd;
  const gap = maxLossUsd > margin ? maxLossUsd - margin : margin - maxLossUsd;
  const diff = p.sizeUsd > 0n ? (gap * p.price) / p.sizeUsd : 0n;
  const over = maxLossUsd > margin;
  let liq: bigint;
  if (p.side === "long") liq = over ? p.price + diff : p.price - diff;
  else liq = over ? p.price - diff : p.price + diff;
  return { liquidationPrice: liq > 0n ? liq : 0n, closeFeeUsd, borrowFeeUsd, priceImpactFeeBps, closeFeeBps, maxLossUsd, maxLeverage: Number(maxLev) / 10_000 };
}

// ---------- RPC (mainnet reads only) ----------

const gate = new Gate({ name: "jupperps-rpc", maxInFlight: 2, minSpacingMs: 150, perMinute: 60 });
type AccountB64 = { data: [string, string]; owner: string; lamports: number } | null;

export async function rpcCall<T>(method: string, params: unknown[], o: { retries?: number; timeoutMs?: number } = {}): Promise<T> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  const r = await fetchJSON<{ result?: T; error?: { code: number; message: string } }>({
    source: "solana-mainnet", gate, url: rpcUrl("mainnet"), logPath: method, method: "POST", body, ttlMs: 0, retries: o.retries ?? 2, timeoutMs: o.timeoutMs ?? 30_000,
  });
  if (r.data.error) throw new Error(`rpc ${method}: ${r.data.error.message}`);
  return r.data.result as T;
}

export async function getAccounts(keys: string[], o?: { retries?: number; timeoutMs?: number }) {
  const out = new Map<string, Buffer | null>();
  let slot = 0;
  for (let i = 0; i < keys.length; i += 100) {
    const chunk = keys.slice(i, i + 100);
    const r = await rpcCall<{ context: { slot: number }; value: AccountB64[] }>("getMultipleAccounts", [chunk, { encoding: "base64", commitment: "confirmed" }], o);
    slot = Math.max(slot, r.context.slot);
    chunk.forEach((k, j) => {
      const v = r.value[j];
      out.set(k, v && v.owner ? Buffer.from(v.data[0], "base64") : null);
    });
  }
  return { accounts: out, slot };
}

export type PerpsState = {
  slot: number; at: number;
  pool: Pool;
  custodies: Map<string, Custody>;
  /** mark price per custody address, from its Doves feed */
  prices: Map<string, { usd: number; source: "doves-ag" | "doves"; timestamp: number; ag: number | null; doves: number | null }>;
};

/** Pool, every custody and their oracle feeds, in two getMultipleAccounts calls (three if the pool gained a custody). */
export async function readPerpsState(o?: { retries?: number; timeoutMs?: number }): Promise<PerpsState> {
  const first = await getAccounts([JLP_POOL, ...Object.values(KNOWN_CUSTODIES)], o);
  const poolBuf = first.accounts.get(JLP_POOL);
  if (!poolBuf) throw new Error("JLP pool account not found");
  const pool = decodePool(poolBuf);
  const missing = pool.custodies.filter((k) => !first.accounts.has(k));
  if (missing.length) for (const [k, v] of (await getAccounts(missing, o)).accounts) first.accounts.set(k, v);
  const custodies = new Map<string, Custody>();
  for (const k of pool.custodies) {
    const b = first.accounts.get(k);
    if (b) custodies.set(k, decodeCustody(b));
  }
  const feedKeys = [...new Set([...custodies.values()].flatMap((c) => [c.dovesAgOracle, c.dovesOracle]))];
  const feeds = await getAccounts(feedKeys, o);
  const prices: PerpsState["prices"] = new Map();
  const nowSec = Math.floor(Date.now() / 1000);
  for (const [k, c] of custodies) {
    const read = (key: string) => {
      const b = feeds.accounts.get(key);
      try {
        return b ? decodePriceFeed(b) : null;
      } catch {
        return null;
      }
    };
    const ag = read(c.dovesAgOracle), dv = read(c.dovesOracle);
    // whichever feed was written last (the aggregate one, in practice); a price older than 10 minutes is not used
    const best = [ag && { f: ag, source: "doves-ag" as const }, dv && { f: dv, source: "doves" as const }].filter((x): x is NonNullable<typeof x> => Boolean(x)).sort((a, b) => b.f.timestamp - a.f.timestamp)[0];
    const pick = best && nowSec - best.f.timestamp < 600 && best.f.usd > 0 ? best : null;
    if (pick) prices.set(k, { usd: pick.f.usd, source: pick.source, timestamp: pick.f.timestamp, ag: ag?.usd ?? null, doves: dv?.usd ?? null });
  }
  return { slot: Math.max(first.slot, feeds.slot), at: Date.now(), pool, custodies, prices };
}

// ---------- the stored snapshot (solana/jupperps.json) ----------

export type JupPerpsMarket = {
  symbol: string; custody: string; mint: string; decimals: number;
  /** max leverage the custody allows (x) */
  maxLeverage: number;
  price: { usd: number; source: string; at: number };
  /** long OI: tokens reserved for longs (= long size in tokens at entry) and their value at the oracle price */
  long: {
    oiUsd: number; tokens: number; guaranteedUsd: number; maxSizeUsd: number;
    /** from the position scan when it ran, else null: summed size at entry, collateral, size-weighted entry price, position count */
    sizeUsd: number | null; collateralUsd: number | null; avgEntryPrice: number | null; positions: number | null;
    /** share of the reserved long tokens the scan found (sizeUsd and collateralUsd cover this share) */
    scanCoverage: number | null;
  };
  /** short OI: size at entry and its size-weighted entry price, as the custody keeps them; oiUsd is that size valued at the oracle price */
  short: {
    sizeUsd: number; avgEntryPrice: number; oiUsd: number; tokens: number; maxSizeUsd: number;
    collateralUsd: number | null; positions: number | null; scanCoverage: number | null;
  };
  /** long + short at the oracle price (the pool is the counterparty, so each position counts once) */
  oiUsd: number;
  /** custody value at the oracle price (its share of the pool) */
  aumUsd: number;
  /** tokens reserved for open longs, and the same in USD */
  reserved: { tokens: number; usd: number };
  /** locked / owned of this custody (longs borrow it); shorts borrow the stablecoin custodies (see `stables`) */
  utilisation: number;
  borrowHourlyPct: number;
  fees: { openBps: number; closeBps: number; tradeImpactFeeScalar: string };
  permissions: Custody["permissions"];
};
/** stablecoin custodies: shorts lock these (and JLP loans borrow them); owned and locked include what is lent out, as Jupiter's API reports them */
export type JupPerpsStable = { symbol: string; custody: string; mint: string; ownedUsd: number; lockedUsd: number; utilisation: number; borrowHourlyPct: number };
export type LiqBands = {
  /** liquidation distance from the oracle price in 1% bands (index 0 = 0-1%), USD of position size; longs below, shorts above */
  down: number[]; up: number[];
  within: { down: Record<"2" | "5" | "10", number>; up: Record<"2" | "5" | "10", number> };
};
export type JupPerpsScan = {
  at: number; slot: number;
  /** update-time windows scanned (each 2^24 s, about 194 days, by byte 3 of Position.updateTime) */
  windows: { byte: number; from: number; to: number }[];
  accounts: number;
  markets: Record<string, {
    longs: number; shorts: number; longSizeUsd: number; shortSizeUsd: number; longCollateralUsd: number; shortCollateralUsd: number;
    /** scanned share of the custody aggregates (1 = complete): long tokens vs locked, long size-collateral vs guaranteedUsd, short size vs globalShortSizes */
    coverage: { longTokens: number; longGuaranteed: number; shortSize: number };
    bands: LiqBands;
  }>;
};
export type JupPerpsSnapshot = {
  version: 1;
  at: number;
  slot: number;
  program: string;
  source: string;
  pool: { address: string; name: string; aumUsd: number; custodies: number };
  markets: JupPerpsMarket[];
  stables: JupPerpsStable[];
  scan: JupPerpsScan | null;
  note: string;
};

const pct = (x: bigint, y: bigint) => (y > 0n ? Number((x * 1_000_000n) / y) / 1_000_000 : 0);
const tok = (x: bigint, dec: number) => Number(x) / 10 ** dec;
const r2 = (x: number) => Math.round(x * 100) / 100;

export function symbolOf(c: Custody) {
  return MINT_SYMBOL[c.mint] ?? c.mint.slice(0, 4);
}

export function summarise(st: PerpsState, scan: JupPerpsScan | null = null): JupPerpsSnapshot {
  const markets: JupPerpsMarket[] = [];
  const stables: JupPerpsStable[] = [];
  for (const [key, c] of st.custodies) {
    const sym = symbolOf(c);
    const px = st.prices.get(key);
    const mark = px?.usd ?? 0;
    const hourly = (Number(hourlyBorrowRate(c)) / Number(RATE_POWER)) * 100;
    if (c.isStable) {
      const unit = mark || 1;
      stables.push({ symbol: sym, custody: key, mint: c.mint, ownedUsd: r2(tok(ownedOf(c), c.decimals) * unit), lockedUsd: r2(tok(lockedOf(c), c.decimals) * unit), utilisation: pct(lockedOf(c), ownedOf(c)), borrowHourlyPct: hourly });
      continue;
    }
    const lockedTokens = tok(c.assets.locked, c.decimals);
    const shortSize = usd6(c.assets.globalShortSizes);
    const shortAvg = usd6(c.assets.globalShortAveragePrices);
    const shortTokens = shortAvg > 0 ? shortSize / shortAvg : 0;
    const sc = scan?.markets[sym];
    const long = {
      oiUsd: r2(lockedTokens * mark), tokens: lockedTokens, guaranteedUsd: r2(usd6(c.assets.guaranteedUsd)), maxSizeUsd: usd6(c.pricing.maxGlobalLongSizes),
      sizeUsd: sc ? r2(sc.longSizeUsd) : null, collateralUsd: sc ? r2(sc.longCollateralUsd) : null,
      avgEntryPrice: sc && sc.coverage.longTokens > 0 && lockedTokens > 0 ? r2(sc.longSizeUsd / (lockedTokens * sc.coverage.longTokens)) : null,
      positions: sc ? sc.longs : null, scanCoverage: sc ? sc.coverage.longTokens : null,
    };
    markets.push({
      symbol: sym, custody: key, mint: c.mint, decimals: c.decimals,
      maxLeverage: Number(c.pricing.maxLeverage) / 10_000,
      price: { usd: mark, source: px?.source ?? "none", at: (px?.timestamp ?? 0) * 1000 },
      long,
      short: { sizeUsd: r2(shortSize), avgEntryPrice: shortAvg, oiUsd: r2(shortTokens * mark), tokens: shortTokens, maxSizeUsd: usd6(c.pricing.maxGlobalShortSizes), collateralUsd: sc ? r2(sc.shortCollateralUsd) : null, positions: sc ? sc.shorts : null, scanCoverage: sc ? sc.coverage.shortSize : null },
      oiUsd: r2(lockedTokens * mark + shortTokens * mark),
      aumUsd: r2(tok(ownedOf(c), c.decimals) * mark),
      reserved: { tokens: lockedTokens, usd: r2(lockedTokens * mark) },
      utilisation: pct(lockedOf(c), ownedOf(c)),
      borrowHourlyPct: hourly,
      fees: { openBps: Number(c.increasePositionBps), closeBps: Number(c.decreasePositionBps), tradeImpactFeeScalar: c.pricing.tradeImpactFeeScalar.toString() },
      permissions: c.permissions,
    });
  }
  const order = ["SOL", "ETH", "BTC"];
  markets.sort((a, b) => (order.indexOf(a.symbol) + 99 * +(order.indexOf(a.symbol) < 0)) - (order.indexOf(b.symbol) + 99 * +(order.indexOf(b.symbol) < 0)));
  return {
    version: 1, at: st.at, slot: st.slot, program: PERPS_PROGRAM,
    source: "Solana mainnet getMultipleAccounts (read-only): the Jupiter Perpetuals JLP pool, its custody accounts and their Doves oracle feeds, decoded by hand from the community Anchor IDL and checked against perps-api.jup.ag",
    pool: { address: JLP_POOL, name: st.pool.name, aumUsd: r2(usd6(st.pool.aumUsd)), custodies: st.pool.custodies.length },
    markets, stables, scan,
    note: "Short OI is the custody's own total (USD at entry, valued at the oracle price in oiUsd). Long OI is the tokens the pool has reserved for longs valued at the oracle price; the long size at entry needs the positions themselves (scan). Shorts borrow from the stablecoin custodies, so their utilisation is under stables.",
  };
}

// ---------- position scan (worker only: one getProgramAccounts per market and update-time window) ----------

const SLICE = { offset: 104, length: 105 }; // collateralCustody .. lockedAmount
export function decodeSlice(b: Buffer) {
  return {
    collateralCustody: b58encode(b.subarray(0, 32)),
    updateTime: Number(b.readBigInt64LE(40)), side: b[48],
    price: b.readBigUInt64LE(49), sizeUsd: b.readBigUInt64LE(57), collateralUsd: b.readBigUInt64LE(65),
    cumulativeInterestSnapshot: b.readBigUInt64LE(81) + (b.readBigUInt64LE(89) << 64n), lockedAmount: b.readBigUInt64LE(97),
  };
}

/** Band USD by liquidation distance from the mark (1% bands to 25%), longs below and shorts above. */
export function bandLiquidations(rows: { side: Side; liq: number; sizeUsd: number }[], mark: number, maxPct = 25): LiqBands {
  const down = new Array(maxPct).fill(0), up = new Array(maxPct).fill(0);
  const w = { down: { "2": 0, "5": 0, "10": 0 }, up: { "2": 0, "5": 0, "10": 0 } };
  for (const r of rows) {
    if (!(mark > 0) || !(r.liq > 0)) continue;
    const dir = r.side === "long" ? "down" : "up";
    const x = r.side === "long" ? 1 - r.liq / mark : r.liq / mark - 1;
    if (x < 0) continue; // already past its liquidation price (awaiting the keeper)
    const i = Math.floor(x * 100);
    if (i < maxPct) (dir === "down" ? down : up)[i] += r.sizeUsd;
    for (const k of ["2", "5", "10"] as const) if (x <= Number(k) / 100) w[dir][k] += r.sizeUsd;
  }
  const round = (a: number[]) => a.map((v) => Math.round(v));
  return { down: round(down), up: round(up), within: w };
}

/**
 * Sum the open positions of each market from Position accounts updated in the last `windows` update-time windows.
 * Filters: dataSize 216, custody, and byte 3 of updateTime (so a window is 2^24 s); dataSlice keeps 105 bytes a position.
 * SOL, Dec 3 2026: the current window held 8,813 accounts (2.5 MB), the one before 44,280 (12.6 MB), together 96.6% of
 * open long size; older windows hold the long-closed history. Coverage against the custody aggregates is reported, never assumed.
 */
export async function scanPositions(st: PerpsState, symbols = ["SOL"], windows = 2): Promise<JupPerpsScan> {
  const nowSec = Math.floor(Date.now() / 1000);
  const cur = Math.floor(nowSec / 2 ** 24) & 0xff;
  const ws = Array.from({ length: windows }, (_, i) => cur - i).filter((b) => b >= 0);
  const out: JupPerpsScan = { at: Date.now(), slot: st.slot, windows: ws.map((b) => ({ byte: b, from: b * 2 ** 24 * 1000, to: (b + 1) * 2 ** 24 * 1000 })), accounts: 0, markets: {} };
  const bySym = new Map([...st.custodies].map(([k, c]) => [symbolOf(c), k] as const));
  for (const sym of symbols) {
    const key = bySym.get(sym);
    const c = key ? st.custodies.get(key) : undefined;
    if (!key || !c) continue;
    const mark = st.prices.get(key)?.usd ?? 0;
    const agg = { longs: 0, shorts: 0, longSizeUsd: 0, shortSizeUsd: 0, longCollateralUsd: 0, shortCollateralUsd: 0, longTokens: 0n, longGuar: 0n, shortSize: 0n };
    const rows: { side: Side; liq: number; sizeUsd: number }[] = [];
    for (const byte of ws) {
      const res = await rpcCall<{ pubkey: string; account: { data: [string, string] } }[]>("getProgramAccounts", [PERPS_PROGRAM, {
        encoding: "base64", commitment: "confirmed", dataSlice: SLICE,
        filters: [{ dataSize: POSITION_SIZE }, { memcmp: { offset: 72, bytes: key } }, { memcmp: { offset: 147, bytes: b58encode(Uint8Array.from([byte])) } }],
      }], { retries: 2, timeoutMs: 90_000 });
      out.accounts += res.length;
      for (const a of res) {
        const s = decodeSlice(Buffer.from(a.account.data[0], "base64"));
        if (s.sizeUsd === 0n || (s.side !== 1 && s.side !== 2)) continue;
        const side: Side = s.side === 1 ? "long" : "short";
        const pos: Position = { owner: "", pool: JLP_POOL, custody: key, collateralCustody: s.collateralCustody, openTime: 0, updateTime: s.updateTime, side, price: s.price, sizeUsd: s.sizeUsd, collateralUsd: s.collateralUsd, realisedPnlUsd: 0n, cumulativeInterestSnapshot: s.cumulativeInterestSnapshot, lockedAmount: s.lockedAmount };
        const liq = liquidationOf(pos, c, st.custodies.get(s.collateralCustody) ?? c, nowSec);
        rows.push({ side, liq: usd6(liq.liquidationPrice), sizeUsd: usd6(s.sizeUsd) });
        if (side === "long") {
          agg.longs++; agg.longSizeUsd += usd6(s.sizeUsd); agg.longCollateralUsd += usd6(s.collateralUsd);
          agg.longTokens += s.lockedAmount; agg.longGuar += s.sizeUsd - s.collateralUsd;
        } else {
          agg.shorts++; agg.shortSizeUsd += usd6(s.sizeUsd); agg.shortCollateralUsd += usd6(s.collateralUsd); agg.shortSize += s.sizeUsd;
        }
      }
    }
    out.markets[sym] = {
      longs: agg.longs, shorts: agg.shorts,
      longSizeUsd: r2(agg.longSizeUsd), shortSizeUsd: r2(agg.shortSizeUsd), longCollateralUsd: r2(agg.longCollateralUsd), shortCollateralUsd: r2(agg.shortCollateralUsd),
      coverage: { longTokens: pct(agg.longTokens, c.assets.locked), longGuaranteed: pct(agg.longGuar, c.assets.guaranteedUsd), shortSize: pct(agg.shortSize, c.assets.globalShortSizes) },
      bands: bandLiquidations(rows, mark),
    };
  }
  return out;
}

/** The fuel-source read: pool + custodies + oracle prices, and (optionally) the position scan. */
export async function fetchJupiterPerps(o: { scan?: boolean; scanSymbols?: string[]; windows?: number } = {}): Promise<JupPerpsSnapshot> {
  const st = await readPerpsState();
  const scan = o.scan ? await scanPositions(st, o.scanSymbols ?? ["SOL"], o.windows ?? 2) : null;
  return summarise(st, scan);
}

/** A wallet's Position accounts (open and closed), full data: discriminator + owner memcmp, no dataSize (robust to a realloc). */
export async function walletPositions(wallet: string, o?: { retries?: number; timeoutMs?: number }) {
  const res = await rpcCall<{ pubkey: string; account: { data: [string, string] } }[]>("getProgramAccounts", [PERPS_PROGRAM, {
    encoding: "base64", commitment: "confirmed",
    filters: [{ memcmp: { offset: 0, bytes: b58encode(Buffer.from(DISC.position, "hex")) } }, { memcmp: { offset: 8, bytes: wallet } }],
  }], o);
  return res.map((a) => ({ address: a.pubkey, position: decodePosition(Buffer.from(a.account.data[0], "base64")) }));
}
