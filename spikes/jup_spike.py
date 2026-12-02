"""Jupiter lite-api depth probe: buy/sell $10k/$50k/$250k/$1M of each token vs USDC.
Records priceImpactPct and the effective price vs a $100 reference quote. ~1 req/s.
Usage: python -I jup_spike.py
"""
import json, os, time, urllib.request, urllib.error

RAW = os.path.join(os.path.dirname(os.path.abspath(__file__)), "raw")
USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
TOKENS = {
    "WIF": "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    "BONK": "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    "POPCAT": "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
    "FARTCOIN": "9BB6NFEcjBCtnNLFko2FqVQBq8HHM13kCyYcdQbgpump",
    "PENGU": "2zMMhcVQEXDtdE6vsFS7S7D5oUodfJHE8vd1gnBouauv",
    "TRUMP": "6p6xgHyF7AeE6TZkSmFsko444wqoP15icUSqi2jfGiPN",
    "JUP": "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    "JTO": "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL",
    "PYTH": "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3",
    "RAY": "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
}
SIZES = [100, 10_000, 50_000, 250_000, 1_000_000]

def quote(inp, out, amount):
    url = (f"https://lite-api.jup.ag/swap/v1/quote?inputMint={inp}&outputMint={out}"
           f"&amount={int(amount)}&slippageBps=5000&restrictIntermediateTokens=true")
    for i in range(4):
        try:
            req = urllib.request.Request(url, headers={"user-agent": "tinderbox-spike/0.1"})
            with urllib.request.urlopen(req, timeout=30) as r:
                q = json.loads(r.read())
            time.sleep(1.2)
            return q
        except urllib.error.HTTPError as e:
            print("HTTP", e.code, url)
            time.sleep(5 * (i + 1))
        except Exception as e:
            print("ERR", e)
            time.sleep(5)
    return None

def dec(mint):
    # decimals from a $100 quote ratio is enough for impact; we only need ratios
    return None

if __name__ == "__main__":
    out = {}
    for sym, mint in TOKENS.items():
        rows = {"buy": {}, "sell": {}}
        ref = None
        for usd in SIZES:
            q = quote(USDC, mint, usd * 1e6)
            if not q or "outAmount" not in q:
                rows["buy"][usd] = None; continue
            per_usd = int(q["outAmount"]) / usd  # token base units per $1
            if usd == 100:
                ref = per_usd
            rows["buy"][usd] = {"outAmount": q["outAmount"], "priceImpactPct": q.get("priceImpactPct"),
                                 "eff_vs_ref_pct": None if ref is None else round((ref / per_usd - 1) * 100, 4),
                                 "route": [r["swapInfo"].get("label") for r in q.get("routePlan", [])]}
        # sells: token amount worth ~usd at reference price
        ref_sell = None
        for usd in SIZES:
            if not ref:
                break
            amt = ref * usd
            q = quote(mint, USDC, amt)
            if not q or "outAmount" not in q:
                rows["sell"][usd] = None; continue
            usd_out = int(q["outAmount"]) / 1e6
            per_tok = usd_out / amt
            if usd == 100:
                ref_sell = per_tok
            rows["sell"][usd] = {"usd_out": round(usd_out, 2), "priceImpactPct": q.get("priceImpactPct"),
                                  "eff_vs_ref_pct": None if ref_sell is None else round((1 - per_tok / ref_sell) * 100, 4),
                                  "route": [r["swapInfo"].get("label") for r in q.get("routePlan", [])]}
        out[sym] = rows
        print(sym, {k: (v or {}).get("eff_vs_ref_pct") for k, v in rows["buy"].items()},
              {k: (v or {}).get("eff_vs_ref_pct") for k, v in rows["sell"].items()}, flush=True)
    out["_ts"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    json.dump(out, open(os.path.join(RAW, "jup_depth.json"), "w"), indent=1)
