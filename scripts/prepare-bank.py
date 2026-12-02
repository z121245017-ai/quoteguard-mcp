"""Collect lockfile-verified npm tarballs for the offline review platforms."""
import base64, hashlib, json, shutil, subprocess
from pathlib import Path
lock=json.loads(Path('package-lock.json').read_text())['packages']
cache=Path('.work/npm-cache/_cacache/content-v2/sha512')
out=Path('vendor/npm')
out.mkdir(parents=True,exist_ok=True)
bank={}
for loc,p in lock.items():
    if not loc or 'integrity' not in p: continue
    systems=p.get('os',[]); cpus=p.get('cpu',[])
    if systems and not (('darwin' in systems and (not cpus or 'arm64' in cpus)) or ('linux' in systems and (not cpus or 'x64' in cpus))):continue
    if cpus and not set(cpus).intersection(['x64','arm64']):continue
    sha=base64.b64decode(p['integrity'].split('-',1)[1]).hex()
    dest=out/(sha+'.tgz')
    if sha in bank:continue
    src=cache/sha[:2]/sha[2:4]/sha[4:]
    if src.is_file():shutil.copyfile(src,dest)
    else:
        if not p['resolved'].startswith('https://registry.npmjs.org/'):raise ValueError('Unexpected registry')
        subprocess.run(['curl','--fail','--silent','--show-error','--retry','2',p['resolved'],'-o',str(dest)],check=True)
    if hashlib.sha512(dest.read_bytes()).hexdigest()!=sha:raise ValueError('Package digest mismatch')
    bank[sha]=dict(name=loc.split('node_modules/')[-1],version=p['version'],sha512=sha,origin=p['resolved'])
Path('vendor/bank.json').write_text(json.dumps(dict(platforms=['darwin-arm64','linux-x64'],files=list(bank.values())),indent=2)+'\n')
print(len(bank),'verified npm tarballs;',sum(p.stat().st_size for p in out.iterdir()),'bytes')
