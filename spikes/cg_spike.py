"""Keyless Coingecko + GeckoTerminal + Jupiter spike for Tinderbox (Dec 2 2026).
Paced to stay under the keyless public limits. Writes raw JSON to spikes/raw/.
Usage: python -I cg_spike.py <step>
"""
import json, sys, time, urllib.request, urllib.error, os

RAW = os.path.join(os.path.dirname(os.path.abspath(__file__)), "raw")
CG = "https://api.coingecko.com/api/v3"
GT = "https://api.geckoterminal.com/api/v2"

def get(url, name, pause=7.0, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"accept": "application/json", "user-agent": "tinderbox-spike/0.1"})
            with urllib.request.urlopen(req, timeout=60) as r:
                body = r.read()
            open(os.path.join(RAW, name), "wb").write(body)
            time.sleep(pause)
            return json.loads(body)
        except urllib.error.HTTPError as e:
            print("HTTP", e.code, url, file=sys.stderr)
            time.sleep(20 * (i + 1))
        except Exception as e:
            print("ERR", e, url, file=sys.stderr)
            time.sleep(10)
    return None

COINS = ["dogwifcoin", "bonk", "popcat", "fartcoin", "pudgy-penguins", "official-trump",
         "jupiter-exchange-solana", "jito-governance-token", "pyth-network", "raydium"]

if __name__ == "__main__":
    step = sys.argv[1]
    if step == "exchanges":
        get(f"{CG}/derivatives/exchanges?per_page=100", "deriv_exchanges.json")
        for ex in ["hyperliquid", "binance_futures", "drift_protocol", "jupiter_perpetuals"]:
            get(f"{CG}/derivatives/exchanges/{ex}?include_tickers=all", f"dx_{ex}.json", pause=12)
    elif step == "coins":
        for c in COINS:
            get(f"{CG}/coins/{c}?localization=false&tickers=false&market_data=true&community_data=false&developer_data=false", f"coin_{c}.json", pause=10)
    elif step == "tickers":
        for c in COINS[:4]:
            get(f"{CG}/coins/{c}/tickers?depth=true&order=volume_desc", f"tickers_{c}.json", pause=12)
    elif step == "pools":
        mints = json.load(open(os.path.join(RAW, "mints.json")))
        for c, m in mints.items():
            get(f"{GT}/networks/solana/tokens/{m}/pools?page=1", f"gt_pools_{c}.json", pause=3)
    elif step == "ohlc":
        # daily OHLC for back-test windows (keyless market_chart/range is limited to 365 days back)
        for c in sys.argv[2:]:
            get(f"{CG}/coins/{c}/market_chart?vs_currency=usd&days=365&interval=daily", f"chart365_{c}.json", pause=12)
