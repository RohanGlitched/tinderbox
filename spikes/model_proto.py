"""Tinderbox model prototype on the Dec 2 2026 spike snapshot (raw/*.json). No network.
Computes, per token: firebreak F(x) (CEX oracle venues +-2% depth extrapolated + Solana DEX from Jupiter ladder),
fuel map L(x) (aggregate OI spread over 7-day volume-weighted entries x a leverage mix), the cascade
fixed point, the spark S*, the burn and a danger rating. Central assumptions; ranges via --scenario.
Usage: python -I model_proto.py [central|cautious|hot]
"""
import json, os, sys, math, bisect

RAW = os.path.join(os.path.dirname(os.path.abspath(__file__)), "raw")
L = lambda f: json.load(open(os.path.join(RAW, f), encoding="utf-8"))

SCEN = sys.argv[1] if len(sys.argv) > 1 else "central"
LEV_MIX = {  # share of OI by effective leverage (truncated to the venue cap, renormalised)
    "cautious": {2: .45, 3: .25, 5: .18, 10: .09, 20: .03},
    "central":  {2: .35, 3: .25, 5: .20, 10: .12, 20: .08},
    "hot":      {2: .20, 3: .20, 5: .25, 10: .20, 20: .15},
}[SCEN]
DEPTH_EXP = {"cautious": 0.8, "central": 0.5, "hot": 0.3}[SCEN]   # CEX depth(x) = D2 * (x/2%)^exp
ALPHA = {"cautious": 0.4, "central": 0.6, "hot": 0.9}[SCEN]       # share of forced flow that reaches spot
ORACLE_VENUES = {"binance": 3, "okex": 2, "bybit_spot": 2, "kraken": 1, "kucoin": 1, "gate": 1, "mxc": 1, "hyperliquid-spot": 1}
CEX_CAP = 20  # assumed max leverage on CEX perps for these tokens (venue tables to be loaded in the build)

TOK = {  # coin id -> (HL symbol, Jupiter symbol, underlyings ids)
    "dogwifcoin": ("WIF", "WIF", ["dogwifcoin"]),
    "bonk": ("kBONK", "BONK", ["bonk", "1000bonk"]),
    "popcat": ("POPCAT", "POPCAT", ["popcat"]),
    "fartcoin": ("FARTCOIN", "FARTCOIN", ["fartcoin"]),
    "pudgy-penguins": ("PENGU", "PENGU", ["pudgy-penguins"]),
    "official-trump": ("TRUMP", "TRUMP", ["official-trump"]),
    "jupiter-exchange-solana": ("JUP", "JUP", ["jupiter-exchange-solana"]),
    "jito-governance-token": ("JTO", "JTO", ["jito-governance-token"]),
    "pyth-network": ("PYTH", "PYTH", ["pyth-network"]),
    "raydium": ("RAY", "RAY", ["raydium"]),
}

und = {u["id"]: u for u in L("pro_underlyings.json") + L("pro_und_bonk.json")}
hlm, hlc = L("hl_meta.json")
hl_cap = {a["name"]: a["maxLeverage"] for a in hlm["universe"]}
jup = L("jup_depth.json")

def dex_curve(sym, side):
    """[(move_fraction, usd)] from the Jupiter ladder using marginal prices between rungs."""
    rows = jup[sym][side]
    sizes = sorted(int(k) for k, v in rows.items() if v)
    if side == "buy":
        q = {s: int(rows[str(s)]["outAmount"]) for s in sizes}       # tokens out (base units)
        ref = q[100] / 100                                           # tokens per $ at $100
        pts, prev_s, prev_q = [(0.0, 0.0)], 100, q[100]
        for s in sizes[1:]:
            marg = (q[s] - prev_q) / (s - prev_s)                    # tokens per $ at the margin
            pts.append((ref / marg - 1, s)); prev_s, prev_q = s, q[s]
    else:
        u = {s: rows[str(s)]["usd_out"] for s in sizes}              # $ out for tokens worth s at ref
        pts, prev_s, prev_u = [(0.0, 0.0)], 100, u[100]
        for s in sizes[1:]:
            marg = (u[s] - prev_u) / (s - prev_s) / (u[100] / 100)   # $ per token at margin vs ref
            pts.append((1 - marg, s)); prev_s, prev_u = s, u[s]
    # keep monotone
    out, best = [], -1
    for m, s in pts:
        if m > best:
            out.append((m, s)); best = m
    return out

def interp(pts, x):
    """usd needed to move x (linear between points, linear extrapolation from the last segment)."""
    for (m0, s0), (m1, s1) in zip(pts, pts[1:]):
        if x <= m1:
            return s0 + (s1 - s0) * (x - m0) / max(m1 - m0, 1e-9)
    (m0, s0), (m1, s1) = pts[-2], pts[-1]
    return s1 + (s1 - s0) * (x - m1) / max(m1 - m0, 1e-9)

def cex_depth(coin):
    t = L(f"pro_tickers_{coin}.json")["tickers"]
    up = sum(x.get("cost_to_move_up_usd") or 0 for x in t if x["market"]["identifier"] in ORACLE_VENUES)
    dn = sum(x.get("cost_to_move_down_usd") or 0 for x in t if x["market"]["identifier"] in ORACLE_VENUES)
    return up, dn

def firebreak(coin, sym, side):
    d2 = cex_depth(coin)[0 if side == "buy" else 1]
    dex = dex_curve(sym, side)
    return lambda x: d2 * (x / 0.02) ** DEPTH_EXP + interp(dex, x), d2, interp(dex, 0.02)

def fuel_map(coin, hl_sym, side):
    oi = sum(und[i]["open_interest"] or 0 for i in TOK[coin][2])
    ch = L(f"pro_chart7_{coin}.json")
    prices, vols = [p for _, p in ch["prices"]], [v for _, v in ch["total_volumes"]]
    p0 = prices[-1]
    cap = max(hl_cap.get(hl_sym, 5), CEX_CAP)   # aggregate OI is mostly CEX; HL cap shown separately
    mix = {k: v for k, v in LEV_MIX.items() if k <= cap}
    z = sum(mix.values()); mix = {k: v / z for k, v in mix.items()}
    w = [v / sum(vols) for v in vols]
    pos = []  # (move needed to liquidate as fraction of p0, weight)
    for ph, wh in zip(prices, w):
        for lev, pl in mix.items():
            d = 1 / lev - 1 / (2 * lev)              # maintenance = half of initial (HL rule), approx
            liq = ph * (1 + d) if side == "buy" else ph * (1 - d)
            mv = liq / p0 - 1 if side == "buy" else 1 - liq / p0
            if mv > 0:
                pos.append((mv, wh * pl))
    z = sum(wt for _, wt in pos)
    pos.sort()
    xs = [m for m, _ in pos]; cum = []
    c = 0
    for _, wt in pos:
        c += wt / z * oi; cum.append(c)
    def Lx(x):
        i = bisect.bisect_right(xs, x)
        return cum[i - 1] if i else 0.0
    return Lx, oi

def invert(F, usd):
    lo, hi = 0.0, 3.0
    for _ in range(60):
        mid = (lo + hi) / 2
        if F(mid) < usd: lo = mid
        else: hi = mid
    return lo

def cascade(F, Lx, S):
    x0 = invert(F, S); x = x0
    for _ in range(200):
        nx = invert(F, S + ALPHA * Lx(x))
        if abs(nx - x) < 1e-6: break
        x = nx
    return x0, x, Lx(x)

def rate(S, B):
    if S is None: return "Low"
    r = B / S
    if S < 100_000 and r >= 10: return "Extreme"
    if S < 500_000 and r >= 5: return "Very High"
    if S < 2_000_000 and r >= 2: return "High"
    return "Moderate"

if __name__ == "__main__":
    grid = [int(1000 * 10 ** (i / 20)) for i in range(0, 81)]  # $1k .. $10M
    out = {}
    print(f"scenario={SCEN} alpha={ALPHA} depth_exp={DEPTH_EXP}")
    for coin, (hl_sym, jsym, _) in TOK.items():
        res = {}
        for side in ("buy", "sell"):
            F, d2, dex2 = firebreak(coin, jsym, side)
            Lx, oi = fuel_map(coin, hl_sym, side)
            spark = None
            for S in grid:
                x0, xf, B = cascade(F, Lx, S)
                if xf >= max(2 * x0, x0 + 0.05) and B >= S:
                    spark = (S, x0, xf, B); break
            res[side] = {"oi": oi, "cex2": d2, "dex2": dex2, "fuel_ratio_5": oi / F(0.05),
                         "spark": spark and spark[0], "own_move": spark and spark[1],
                         "final_move": spark and spark[2], "burn": spark and spark[3],
                         "rating": rate(spark and spark[0], spark and spark[3])}
            r = res[side]
            print(f"{coin:24s} {side:4s} OI ${oi/1e6:6.1f}M  CEX+-2% ${d2/1e3:6.0f}k  Solana+-2% ${dex2/1e3:5.0f}k  "
                  f"OI/F(5%) {r['fuel_ratio_5']:5.1f}x  spark {('$%.0fk' % (r['spark']/1e3)) if r['spark'] else '-':>8s}  "
                  + (f"own {r['own_move']*100:4.1f}% -> {r['final_move']*100:5.1f}%  burn ${r['burn']/1e6:5.1f}M" if r['spark'] else "")
                  + f"  {r['rating']}")
        out[coin] = res
    json.dump(out, open(os.path.join(RAW, f"model_proto_{SCEN}.json"), "w"), indent=1)
