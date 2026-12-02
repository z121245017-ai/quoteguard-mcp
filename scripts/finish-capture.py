"""Align the working-set valuation with a final direct SOL/USDC pool observation before sealing."""
import datetime,hashlib,json,subprocess,sys,time
from pathlib import Path
p=Path(sys.argv[1])
if p.with_name('snapshot.seal.json').exists():raise SystemExit('Release already sealed')
d=json.loads(p.read_bytes());records=d['records']
main=d['assets'][:2]
if main[0]['pool']!=main[1]['pool']:raise SystemExit('Choose a direct pair present in both pool lists')
queries=[('directPool','https://api.geckoterminal.com/api/v2/networks/solana/pools/'+main[0]['pool']+'?include=base_token,quote_token'),
         ('onchain',records['onchain']['endpoint']),('simple',records['simple']['endpoint'])]
def now():return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
for key,url in queries:
    for delay in [0,15,35,65]:
        time.sleep(delay)
        r=subprocess.run(['curl','-sS','--max-time','25','-w','\n%{http_code}',url],capture_output=True)
        raw,_,status=r.stdout.rpartition(b'\n')
        if r.returncode==0 and status==b'200':break
        print(key,status.decode(),'retry pending',flush=True)
    else:raise SystemExit('Could not refresh '+key)
    json.loads(raw)
    if key in records:records['initial:'+key]=records[key]
    records[key]=dict(endpoint=url,fetched_at_utc=now(),response_sha256=hashlib.sha256(raw).hexdigest(),raw=raw.decode())
    print(key,'ok',flush=True)
d['captured_at_utc']=now()
temp=p.with_suffix('.partial')
temp.write_text(json.dumps(d,ensure_ascii=False,separators=(',',':'))+'\n')
temp.replace(p)
