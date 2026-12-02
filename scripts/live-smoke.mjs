// Read-only public network receipt; the proposed amount is a labelled scenario input.
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {fileURLToPath} from 'node:url';
import {mkdir,writeFile} from 'node:fs/promises';
import {loadSnapshot} from '../core/snapshot-node.mjs';
import {scenario} from '../core/scenarios.mjs';
const ctx=await loadSnapshot(), generated=scenario(ctx,'tight').quote;
const env={};for(const k of ['HTTPS_PROXY','HTTP_PROXY','ALL_PROXY','NO_PROXY','https_proxy','http_proxy','all_proxy','no_proxy'])if(process.env[k])env[k]=process.env[k];
const client=new Client({name:'public-live-smoke',version:'1.0.0'});
await client.connect(new StdioClientTransport({command:process.execPath,args:['--use-env-proxy',fileURLToPath(new URL('../mcp/server.mjs',import.meta.url)),'--live'],env}));
async function call(name,args){const r=await client.callTool({name,arguments:args},undefined,{timeout:120000});if(r.isError)throw Error(r.content[0].text);return r.structuredContent}
const started=new Date().toISOString();
try {
  const proposal={...generated,quotedAt:started,poolAddress:ctx.assets[0].pool};
  const decision=await call('solana_guard_swap_quote',{quote:proposal});
  const memo=await call('solana_token_dd_memo',{token:'BONK'});
  const check=await call('solana_verify_memo_citations',{memo});
  const receipt={started_at_utc:started,finished_at_utc:new Date().toISOString(),api_plan:'keyless public',transport:'stdio subprocess --live',
    caller_input:'Generated fixed amounts from the signed replay, stamped at smoke-test intake. No transaction.',quote:proposal,
    guard:{decision:decision.decision,reasons:decision.reasons,deviation_bps:decision.deviation_bps,as_of_utc:decision.as_of_utc,
      sources:Object.values(decision.source_index).filter(s=>['market','acquisition-error'].includes(s.source_kind)).map(({endpoint,fetched_at_utc,response_sha256,raw_json_path})=>({endpoint,fetched_at_utc,response_sha256,raw_json_path})),
      upstream_errors:Object.values(decision.local_evidence||{}).map(x=>JSON.parse(x)).filter(x=>x?.reason)},
    memo:{subject:memo.subject,context_id:memo.context_id,coverage:memo.coverage,upstream_errors:memo.acquisition_errors,verified:check,unavailable:memo.claims.filter(c=>c.value===null).map(c=>c.key)}};
  const dir=new URL('../docs/receipts/',import.meta.url);await mkdir(dir,{recursive:true});
  await writeFile(new URL('live-stdio.json',dir),JSON.stringify(receipt,null,2)+'\n');
  console.log(JSON.stringify({decision:receipt.guard.decision,reasons:receipt.guard.reasons,errors:receipt.guard.upstream_errors,verified:check,unavailable:receipt.memo.unavailable}));
} finally {await client.close()}
