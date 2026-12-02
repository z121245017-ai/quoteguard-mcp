"""Capture public UTF-8 JSON bodies verbatim. Writes a fresh file exclusively."""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import subprocess
import time
from urllib.parse import quote

GT = "https://api.geckoterminal.com/api/v2"
CG = "https://api.coingecko.com/api/v3"
SOL = "So11111111111111111111111111111111111111112"
USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
core = [
    ("SOL", SOL, "solana", "smart-contract-platform"),
    ("USDC", USDC, "usd-coin", "stablecoins"),
    ("JUP", "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", "jupiter-exchange-solana", "decentralized-exchange"),
    ("BONK", "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", "bonk", "solana-meme-coins"),
    ("POPCAT", "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr", "popcat", "solana-meme-coins"),
]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("output", type=Path)
args = parser.parse_args()
if args.output.exists():
    raise SystemExit("Output exists. Choose a new capture filename.")
args.output.parent.mkdir(exist_ok=True, parents=True)
records = {}
def utc():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="milliseconds").replace("+00:00","Z")

def get(key, url):
    for attempt in range(4):
        request = subprocess.run(["curl","-sS","--max-time","25","-w","\n%{http_code}",url],capture_output=True)
        body, _, status = request.stdout.rpartition(b"\n")
        if request.returncode == 0 and status == b"200":
            doc = json.loads(body)
            records[key] = dict(endpoint=url, fetched_at_utc=utc(), response_sha256=hashlib.sha256(body).hexdigest(), raw=body.decode("utf-8"))
            print(key.split(":")[0], status.decode(), len(body), flush=True)
            return doc
        print(key.split(":")[0], status.decode(errors="replace"), "attempt", attempt+1, flush=True)
        if status != b"429" and request.returncode == 0 and not status.startswith(b"5"):
            break
        if attempt < 3:
            time.sleep([12,35,65][attempt])
    return {}

new = get("newPools",GT+"/networks/solana/new_pools?page=1&include=base_token,quote_token")
included = {x["id"]:x["attributes"] for x in new["included"]}
assets = [dict(symbol=s,mint=m,coin_id=c,category=g) for s,m,c,g in core]
for row in new["data"]:
    attr = row["attributes"]
    rel = row["relationships"]
    info = included[rel["base_token"]["data"]["id"]]
    symbol = info["symbol"]
    if not (rel["quote_token"]["data"]["id"]=="solana_"+SOL
            and re.fullmatch(r"[$A-Za-z][A-Za-z0-9$]{1,13}", symbol)
            and 100 < float(attr["reserve_in_usd"] or "0") < 10000
            and abs(float(attr["price_change_percentage"]["h24"] or "0")) >= 7
            and all(a["symbol"]!=symbol and a["mint"]!=info["address"] for a in assets)):
        continue
    assets.append(dict(symbol=symbol,mint=info["address"],coin_id=info.get("coingecko_coin_id"),category=None,discovery_pool=attr["address"]))
    if len(assets)==7:
        break
if len(assets)<7:
    raise SystemExit("Could not select two distinct qualifying new pools.")
print("Assets:", [a["symbol"] for a in assets], flush=True)
get("categories", CG+"/coins/categories/list")
for group in sorted({a["category"] for a in assets if a["category"]}):
    get("peers:"+group,CG+"/coins/markets?vs_currency=usd&category="+group+"&order=market_cap_desc&per_page=4&page=1&sparkline=false")
    time.sleep(2)
for a in assets:
    m = a["mint"]
    pfx = GT+"/networks/solana/tokens/"+m
    get("info:"+m,pfx+"/info")
    time.sleep(2)
    pools = get("pools:"+m,pfx+"/pools?include=base_token,quote_token&page=1").get("data",[])
    if not pools:
        raise SystemExit("Missing pool response for "+m)
    def side(p):
        return "base" if p["relationships"]["base_token"]["data"]["id"]=="solana_"+m else "quote"
    def rank(p):
        return (p["attributes"]["address"]==a.get("discovery_pool") or
                {p["relationships"][k+"_token"]["data"]["id"] for k in ("base","quote")}=={"solana_"+SOL,"solana_"+USDC},
                float(p["attributes"]["reserve_in_usd"] or "0"))
    pool = max(pools,key=rank)
    a["pool"] = pool["attributes"]["address"]
    a["side"] = side(pool)
    if a.get("coin_id") and a.get("category"):
        get("coin:"+m,CG+"/coins/"+quote(a["coin_id"])+"?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false")
    time.sleep(2)
    get("ohlcv:"+m,GT+"/networks/solana/pools/"+a["pool"]+"/ohlcv/minute?aggregate=1&limit=60&currency=usd&token="+a["side"])
    time.sleep(2)
ids = ",".join(a["coin_id"] for a in assets if a.get("coin_id"))
mints = ",".join(a["mint"] for a in assets)
get("onchain",GT+"/simple/networks/solana/token_price/"+mints+"?include_24hr_price_change=true&include_total_reserve_in_usd=true")
get("simple",CG+"/simple/price?ids="+ids+"&vs_currencies=usd&include_last_updated_at=true&precision=full")
if not ("simple" in records and "onchain" in records):
    raise SystemExit("Required prices unavailable. No freeze created.")
snapshot = dict(format="quoteguard.capture.v1",captured_at_utc=utc(),assets=assets,records=records)
with args.output.open("x",encoding="utf-8") as out:
    json.dump(snapshot,out,ensure_ascii=False,separators=(",",":"))
    out.write("\n")
print("Frozen",len(records),"responses at",snapshot["captured_at_utc"],flush=True)
