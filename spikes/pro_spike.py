"""Coingecko Analyst (pro) spike for Tinderbox. Reads COINGECKO_API_KEY from ../../.env.local
(never printed or written). Gate: one request at a time, 0.4 s spacing, backoff on 429.
Every response is saved to spikes/raw/pro_<name>.json; a call ledger goes to raw/pro_ledger.json.
Usage: python -I pro_spike.py <step> [...]
"""
import json, os, sys, time, urllib.request, urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, "raw")
ENV = os.path.join(HERE, "..", "..", ".env.local")
BASE = "https://pro-api.coingecko.com/api/v3"

def key():
    for line in open(ENV, encoding="utf-8"):
        if line.startswith("COINGECKO_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"')
    raise SystemExit("no key")

KEY = key()
LEDGER = os.path.join(RAW, "pro_ledger.json")

def log(path, status, nbytes):
    led = json.load(open(LEDGER)) if os.path.exists(LEDGER) else []
    led.append({"t": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "path": path, "status": status, "bytes": nbytes})
    json.dump(led, open(LEDGER, "w"), indent=0)

def cg(path, name, tries=4):
    url = BASE + path
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"accept": "application/json", "x-cg-pro-api-key": KEY,
                                                       "user-agent": "tinderbox-spike/0.1"})
            with urllib.request.urlopen(req, timeout=60) as r:
                body = r.read()
            open(os.path.join(RAW, f"pro_{name}.json"), "wb").write(body)
            log(path, 200, len(body))
            time.sleep(0.4)
            return json.loads(body)
        except urllib.error.HTTPError as e:
            log(path, e.code, 0)
            print("HTTP", e.code, path, file=sys.stderr)
            if e.code in (400, 401, 403, 404):
                return None
            time.sleep(3 * (i + 1))
        except Exception as e:
            print("ERR", type(e).__name__, path, file=sys.stderr)
            time.sleep(3)
    return None

COINS = ["dogwifcoin", "bonk", "popcat", "fartcoin", "pudgy-penguins", "official-trump",
         "jupiter-exchange-solana", "jito-governance-token", "pyth-network", "raydium"]

if __name__ == "__main__":
    step = sys.argv[1]
    if step == "derivs":
        cg("/derivatives?include_tickers=unexpired", "derivatives_full")
        cg("/derivatives/underlyings?coin_ids=" + ",".join(COINS + ["solana", "jelly-my-jelly"]), "underlyings")
        for ex in ["flash-trade", "backpack-futures", "bybit", "okex_swap"]:
            cg(f"/derivatives/exchanges/{ex}?include_tickers=all", f"dx_{ex}")
    elif step == "coins":
        for c in COINS:
            cg(f"/coins/{c}?localization=false&tickers=false&community_data=false&developer_data=false", f"coin_{c}")
            cg(f"/coins/{c}/tickers?depth=true&order=volume_desc", f"tickers_{c}")
    elif step == "pools":
        mints = json.load(open(os.path.join(RAW, "mints.json")))
        for c, m in mints.items():
            cg(f"/onchain/networks/solana/tokens/{m}/pools?page=1&include=dex", f"pools_{c}")
    elif step == "path":
        # arbitrary single call: python pro_spike.py path "/coins/x" name
        cg(sys.argv[2], sys.argv[3])
