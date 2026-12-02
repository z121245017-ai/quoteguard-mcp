"""Extract a review ZIP into a fresh directory, install it offline and check the delivered bytes."""
import argparse
import base64
import datetime
import hashlib
import json
import os
import platform
import re
import stat
import subprocess
import tempfile
import zipfile
from pathlib import Path, PurePosixPath

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('zip',type=Path)
parser.add_argument('--receipt',required=True,type=Path)
parser.add_argument('--expect-sha256',help='Independently supplied archive fingerprint')
args=parser.parse_args()
project=Path(__file__).resolve().parent.parent
scratch=project/'.work'
scratch.mkdir(exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='unpacked-',dir=scratch))

def require(condition,message):
    if not condition:
        raise ValueError(message)

def sha(data):
    return hashlib.sha256(data).hexdigest()

archive_hash=sha(args.zip.read_bytes())
if args.expect_sha256:
    require(archive_hash==args.expect_sha256,'Unexpected ZIP fingerprint')
with zipfile.ZipFile(args.zip) as archive:
    names=archive.namelist()
    require(len(set(names))==len(names),'Duplicate ZIP member')
    for item in archive.infolist():
        path=PurePosixPath(item.filename)
        require(path.parts and not path.is_absolute() and '..' not in path.parts and str(path)==item.filename
                and '\\' not in item.filename and not item.is_dir() and not stat.S_ISLNK(item.external_attr>>16),
                'Invalid archive layout')
    require(archive.testzip() is None,'Archive CRC mismatch')
    archive.extractall(out)
rows={}
for line in (out/'SHA256SUMS').read_text().splitlines():
    digest,name=line.split('  ',1)
    require(name not in rows and re.fullmatch(r'[a-f0-9]{64}',digest),'Invalid manifest entry')
    rows[name]=digest
require(set(names)==set(rows)|{'SHA256SUMS'},'Archive and manifest have different members')
for name,digest in rows.items():
    require(sha((out/name).read_bytes())==digest,'Checksum mismatch for '+name)
payload=sha(''.join(n+'\0'+h+'\n' for n,h in sorted(rows.items()) if not n.startswith('docs/receipts/')).encode())

cache=out/'.work'
cache.mkdir()
base=dict(os.environ,NPM_CONFIG_CACHE=str(cache/'npm'),NO_COLOR='1')
offline=dict(base,NPM_CONFIG_OFFLINE='true',NODE_OPTIONS='--import='+(out/'scripts/offline-network.mjs').as_uri())
def run(cmd,env=offline,cwd=out):
    result=subprocess.run(cmd,cwd=cwd,env=env,capture_output=True,text=True,timeout=180)
    if result.returncode:
        raise RuntimeError('Failed '+str(cmd)+'\n'+result.stdout[-6000:]+'\n'+result.stderr[-3000:])
    return result.stdout.strip()

node=run(['node','-v'])
require(node.startswith('v24.'),'Review requires Node 24')
run(['node','scripts/offline-install.mjs'])
test_output=cache/'test-report.json'
run(['node','node_modules/vitest/vitest.mjs','run','--dir','tests','--reporter=json','--outputFile='+str(test_output)])
tests=json.loads(test_output.read_bytes())
require(tests['success'] and tests['numFailedTests']==tests['numPendingTests']==0 and tests['numPassedTests']>0,
        'Vitest requires a complete passing run')
suites=[dict(suite=Path(r['name']).name,passed=sum(x['status']=='passed' for x in r['assertionResults'])) for r in tests['testResults']]
stdio=next(x['passed'] for x in suites if x['suite']=='stdio.test.mjs')
require(stdio>=6,'The stdio and export suite was incomplete')
run(['npm','run','build'])
require(sha((out/'dist/offline.html').read_bytes())==rows['dist/offline.html'],'Rebuilt HTML differs')
snapshot=json.loads(run(['node','scripts/check-snapshot.mjs']))
decisions={}
for name in ['wide','tight','thin','stale','buffer']:
    v=json.loads(run(['node','cli/index.mjs','demo',name]))
    decisions[name]=dict(decision=v['decision'],reasons=v['reasons'],deviation_bps=v['deviation_bps'])
require([r['decision'] for r in decisions.values()]==['BLOCK','ALLOW','BLOCK','BLOCK','WARN'],'Unexpected scenario verdict')
lock=json.loads((out/'package-lock.json').read_bytes())
packages=lock['packages']
require(not any('tinypool' in key.split('/') for key in packages),'Tinypool in lock')
vitest=packages['node_modules/vitest']['version']
require(tuple(map(int,vitest.split('.'))) >= (4,1,12),'Vitest version below requested minimum')

# Exercise the distribution boundary from an independent consuming package.
consumer=cache/'consumer'
consumer.mkdir()
packed=json.loads(run(['npm','pack','--json','--ignore-scripts','--pack-destination',str(consumer)]))[0]
filename=packed['filename']
manifest=json.loads((out/'package.json').read_text())
spec='file:'+filename
host={'name':'quoteguard-consumer-check','version':'1.0.0','private':True,'type':'module','dependencies':{manifest['name']:spec}}
(consumer/'package.json').write_text(json.dumps(host))
installed_packages={key:value for key,value in packages.items() if key and not value.get('dev')}
entry=dict(name=manifest['name'],version=manifest['version'],resolved=spec,dependencies=manifest['dependencies'],bin=manifest['bin'],
           integrity='sha512-'+base64.b64encode(hashlib.sha512((consumer/filename).read_bytes()).digest()).decode())
installed_packages.update({'':host,'node_modules/'+manifest['name']:entry})
(consumer/'package-lock.json').write_text(json.dumps(dict(name=host['name'],version=host['version'],lockfileVersion=3,requires=True,packages=installed_packages)))
run(['npm','ci','--offline','--omit=dev','--no-audit','--no-fund','--cache',str(cache/'offline-cache')],cwd=consumer)
consumer_code="""import {createQuoteGuardMiddleware} from 'quoteguard-mcp';
const result=await createQuoteGuardMiddleware({mode:'snapshot'}).evaluate({});
if(result.decision!=='BLOCK'||!result.reasons.includes('INVALID_QUOTE')||!result.source_index)throw Error('Consumer SDK contract');"""
run(['node','--input-type=module','-e',consumer_code],cwd=consumer)
cli=json.loads(run([str(consumer/'node_modules/.bin/quoteguard'),'demo','tight'],cwd=consumer))
require(cli['decision']=='ALLOW' and cli['deviation_bps']=='18','Installed CLI contract')

audits={}
for scope,extra in [('full',[]),('production',['--omit=dev'])]:
    result=json.loads(run(['npm','audit','--registry=https://registry.npmjs.org','--json']+extra,base))
    audits[scope]=result['metadata']['vulnerabilities']
    require(audits[scope]['total']==0,'npm audit findings in '+scope)
receipt=dict(at_utc=datetime.datetime.now(datetime.timezone.utc).isoformat(),input_zip_sha256=archive_hash,payload_sha256=payload,
    verified_file_checksums=len(rows),platform=platform.system()+' '+platform.machine(),node=node,npm=run(['npm','-v']),vitest=vitest,
    offline_install=True,packed_consumer_offline_npm_ci=True,packed_consumer_sdk_and_cli=True,node_network_disabled_for_install_test_build=True,
    tinypool_in_lock=0,suites=suites,passed=tests['numPassedTests'],failed=tests['numFailedTests'],skipped=tests['numPendingTests'],
    real_stdio_suite_passed=stdio,rebuild_byte_identical=True,offline_html_sha256=rows['dist/offline.html'],
    snapshot_sha256=snapshot['snapshot_sha256'],snapshot_response_count=snapshot['responses'],snapshot_asset_count=len(snapshot['coverage']),
    replay_decisions=decisions,online_npm_audits=audits)
args.receipt.parent.mkdir(exist_ok=True,parents=True)
args.receipt.write_text(json.dumps(receipt,indent=2)+'\n')
print(json.dumps(receipt,indent=2))
