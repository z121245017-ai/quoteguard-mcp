import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {fileURLToPath} from 'node:url';
import {writeFile} from 'node:fs/promises';
const proxy=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(https?_proxy|all_proxy|no_proxy)$/i.test(k)));
const client=new Client({name:'independent-memo-check',version:'1.0.0'});
await client.connect(new StdioClientTransport({command:process.execPath,args:['--use-env-proxy',fileURLToPath(new URL('../mcp/server.mjs',import.meta.url)),'--live'],env:proxy}));
try{
  const get=async(name,args)=>(await client.callTool({name,arguments:args},undefined,{timeout:120000})).structuredContent;
  const m=await get('solana_token_dd_memo',{token:'BONK'}),verification=await get('solana_verify_memo_citations',{memo:m});
  const fields=m.claims.filter(c=>c.citation_id).map(c=>({claim:c.key,value:c.value,source:m.source_index[c.citation_id]}));
  const r={at_utc:new Date().toISOString(),transport:'public keyless --live stdio',subject:m.subject,coverage:m.coverage,verification,
    missing:m.claims.filter(c=>c.value===null).map(c=>c.key),acquisition_errors:m.acquisition_errors,fields};
  await writeFile(new URL('../docs/receipts/live-memo.json',import.meta.url),JSON.stringify(r,null,2)+'\n');
  console.log(JSON.stringify({coverage:r.coverage,verified:verification.checked,missing:r.missing,errors:r.acquisition_errors.map(x=>x.reason)}));
}finally{await client.close()}
