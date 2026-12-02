import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {loadSnapshot} from '../core/snapshot-node.mjs';
await loadSnapshot();
const home=new URL('../',import.meta.url);
const load=p=>readFile(new URL(p,home),'utf8');
const [html,css,raw,seal]=await Promise.all(['web/index.html','web/styles.css','data/coingecko_agent_snapshot_20261202.json','data/snapshot.seal.json'].map(load));
const bundle=await build({entryPoints:[fileURLToPath(new URL('web/app.mjs',home))],absWorkingDir:process.cwd(),bundle:true,write:false,
  format:'iife',target:'chrome124',platform:'browser',charset:'utf8',minify:false,legalComments:'none',
  define:{__CAPTURE__:JSON.stringify(raw),__SEAL__:seal.trim()}});
const js=bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
await mkdir(new URL('dist/',home),{recursive:true});
const rendered=html.replace('/* BUNDLE_CSS */',()=>css).replace('/* BUNDLE_JS */',()=>js);
await writeFile(new URL('dist/offline.html',home),rendered);
console.log('Built standalone signed replay ('+Buffer.byteLength(rendered)+' bytes).');
