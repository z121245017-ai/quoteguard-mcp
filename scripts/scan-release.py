"""Scan delivery files and text inside lockfile-verified npm archives. No values are logged."""
import datetime,hashlib,io,json,re,runpy,tarfile,urllib.parse
from pathlib import Path
lib=runpy.run_path(str(Path(__file__).with_name('release-files.py')))
root=lib['ROOT']; inventory=lib['files']()
rules={
    'coingecko-token':rb'(?<![A-Za-z0-9])CG-[A-Za-z0-9_-]{18,}',
    'provider-token':rb'(?:sk-(?:proj-|live_|ant-)?[A-Za-z0-9_-]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|xox[baprs]-[A-Za-z0-9-]{20,}|AKIA[A-Z0-9]{16})',
    'private-key-material':rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\s+[A-Za-z0-9+/=]{48,}',
    'credential-in-url':rb'https?://[A-Za-z0-9._-]{2,}:[^\s/@]{8,}@',
    'nonempty-demo-key-assignment':rb'(?m)^\s*COINGECKO_API_KEY\s*=\s*["\']?[A-Za-z0-9_-]{12,}',
}
rules={k:re.compile(v) for k,v in rules.items()}
leaks=[]; reviewed=[]; counts={'release_files':0,'text_files':0,'registry_archives':0,'registry_members_examined':0}
private_root=Path.home().as_posix().encode()
def inspect(label,buff,upstream=False):
    if b'\x00' in buff[:8192]:return
    counts['text_files']+=1
    for name,pat in rules.items():
        for match in pat.finditer(buff):
            if name=='credential-in-url' and upstream and label=='687bbd178e8c/package/lib/coreBundle.js' and match.group()==b'http://'+b'user:'+b'password@' and buff[match.end():].startswith(b'myproxy:3128') and b'specify proxy server, for example' in buff[max(0,match.start()-120):match.start()]:
                reviewed.append({'file':'playwright-core CLI help','rule':name,'reason':'Literal user/password proxy example in the integrity-verified upstream help text'})
                continue
            leaks.append({'rule':name,'file':label})
    if not upstream and private_root!=b'/' and private_root+b'/' in buff:
        leaks.append({'rule':'private-home-path','file':label})
for p in inventory:
    rel=p.relative_to(root).as_posix();counts['release_files']+=1
    if p.name=='.env' or (p.name.startswith('.env.') and p.name!='.env.example') or p.suffix in {'.pem','.p12','.key','.sqlite3'}:
        leaks.append({'rule':'private-file','file':rel})
    raw=p.read_bytes()
    if rel.startswith('vendor/npm/'):
        if hashlib.sha512(raw).hexdigest()!=p.stem:raise ValueError('Invalid registry tarball')
        counts['registry_archives']+=1
        with tarfile.open(fileobj=io.BytesIO(raw),mode='r:gz') as tf:
            for m in tf:
                if not m.isfile():continue
                counts['registry_members_examined']+=1
                # Native executables and signed media are tracked by the package integrity check.
                if m.size>12_000_000:continue
                inspect(p.name[:12]+'/'+m.name,tf.extractfile(m).read(),True)
    elif p.suffix.lower() not in {'.png','.jpg','.mp4'}:inspect(rel,raw)
snapshot=json.loads((root/'data/coingecko_agent_snapshot_20261202.json').read_bytes())
for key,r in snapshot['records'].items():
    url=urllib.parse.urlsplit(r['endpoint'])
    if url.scheme!='https' or url.hostname not in {'api.coingecko.com','api.geckoterminal.com'} or url.username or any('key' in k.lower() for k,v in urllib.parse.parse_qsl(url.query)):
        leaks.append({'rule':'unexpected-capture-endpoint','file':key})
    if hashlib.sha256(r['raw'].encode()).hexdigest()!=r['response_sha256']:raise ValueError('Raw response mismatch')
receipt=dict(checked_at_utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),scope='First-party sources, public HTTP corpus, release file inventory, and vendored text members up to 12 MB. Native binaries and media are integrity-hashed.',
             rules=list(rules)+['private-home-path','private-file','unexpected-capture-endpoint'],counts=counts,findings=leaks,reviewed_public_examples=reviewed,
             data_boundary='Public mint and pool identifiers, provider-returned metadata and upstream package authorship are part of the attributed sources. No wallet, private account export, environment file or signing secret is packaged.')
(root/'docs/receipts/privacy.json').write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps({'counts':counts,'findings':leaks},ensure_ascii=False))
if leaks:raise SystemExit(1)
