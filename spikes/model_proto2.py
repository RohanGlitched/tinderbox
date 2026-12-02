"""Tinderbox model v0.2 (spike). Same inputs as model_proto.py, plus: hedged share h (not liquidatable),
a 1% brink floor (positions closer than 1% to liquidation assumed topped up), and the primary metric
Spark@Q = $ of spot needed to trigger Q $ of liquidations, Q = 10% of leveraged OI; ignition k = Q / Spark@Q.
Usage: python -I model_proto2.py [central|cautious|hot]
"""
import sys, os, json, bisect
sys.argv += [] ; import importlib.util
here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("m", os.path.join(here, "model_proto.py")); m = importlib.util.module_from_spec(spec)
scen = sys.argv[1] if len(sys.argv) > 1 else "central"
sys.argv = [sys.argv[0], scen]; spec.loader.exec_module(m)
H = {"cautious": .7, "central": .5, "hot": .3}[scen]
def fuel(coin, hl, side):
    Lx, oi = m.fuel_map(coin, hl, side)
    lev_oi = oi * (1 - H)
    floor = 0.01
    return (lambda x: 0.0 if x < floor else Lx(x) * (1 - H)), lev_oi
def band(k):
    return "Extreme" if k >= 10 else "Very High" if k >= 4 else "High" if k >= 1.5 else "Moderate" if k >= 0.5 else "Low"
out = {}
print(f"scenario={scen} hedged={H} lev_mix={m.LEV_MIX} depth_exp={m.DEPTH_EXP}")
for coin, (hl, js, _) in m.TOK.items():
    for side in ("buy", "sell"):
        F, d2, dex2 = m.firebreak(coin, js, side)
        Lx, lev = fuel(coin, hl, side)
        Q = 0.10 * lev
        lo, hi = 0.0, 3.0
        for _ in range(60):
            mid = (lo + hi) / 2
            if Lx(mid) < Q: lo = mid
            else: hi = mid
        x = hi; S = F(x); k = Q / S
        out.setdefault(coin, {})[side] = dict(lev_oi=lev, Q=Q, move=x, spark=S, k=k, band=band(k), cex2=d2, dex2=dex2)
        print(f"{coin:24s} {'up  ' if side=='buy' else 'down'} lev.OI ${lev/1e6:6.1f}M  Q ${Q/1e6:5.2f}M at {x*100:5.1f}%  spark ${S/1e3:7.0f}k (Solana share {m.interp(m.dex_curve(js, side), x)/S*100:4.0f}%)  k={k:5.1f}  {band(k)}")
json.dump(out, open(os.path.join(here, "raw", f"model_proto2_{scen}.json"), "w"), indent=1)
