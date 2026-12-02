import {readFile,mkdir,copyFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const manifest=JSON.parse(await readFile(path.join(root,'vendor/bank.json'),'utf8'));
const cache=path.join(root,'.work/offline-cache');
for(const f of manifest.files) {
  const p=path.join(root,'vendor/npm',f.sha512+'.tgz');
  const data=await readFile(p);
  if(createHash('sha512').update(data).digest('hex')!==f.sha512) throw Error('Offline package digest mismatch: '+f.name);
  const target=path.join(cache,'_cacache/content-v2/sha512',f.sha512.slice(0,2),f.sha512.slice(2,4),f.sha512.slice(4));
  await mkdir(path.dirname(target),{recursive:true});
  await copyFile(p,target);
}
const result=spawnSync('npm',['ci','--offline','--no-audit','--no-fund','--cache',cache],{cwd:root,stdio:'inherit'});
if(result.error)throw result.error;
process.exitCode=result.status??1;
