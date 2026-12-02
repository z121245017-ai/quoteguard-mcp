import {beforeAll,afterAll,it,expect} from 'vitest';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {loadSnapshot} from '../core/snapshot-node.mjs';
import {scenario} from '../core/scenarios.mjs';
import {createQuoteGuardMiddleware} from '../sdk/index.mjs';
import {quote,testPool} from './fixtures.mjs';
import {tools} from '../core/tools.mjs';
const file=p=>fileURLToPath(new URL(p,import.meta.url));
let client,ctx;
async function call(name,args){const r=await client.callTool({name,arguments:args});
  expect(r.isError).not.toBe(true);expect(JSON.parse(r.content[0].text)).toEqual(r.structuredContent);return r.structuredContent}
beforeAll(async()=>{ctx=await loadSnapshot();client=new Client({name:'independent-stdio-reviewer',version:'1.0.0'});
  await client.connect(new StdioClientTransport({command:process.execPath,args:[file('../mcp/server.mjs'),'--snapshot'],env:process.env.NODE_OPTIONS?{NODE_OPTIONS:process.env.NODE_OPTIONS}:{},stderr:'pipe'}));});
afterAll(async()=>{await client?.close()});
it('negotiates MCP, pings, and discovers exactly the five read-only tools',async()=>{
  await expect(client.ping()).resolves.toEqual({});
  const out=await client.listTools();expect(out.tools.map(t=>t.name)).toEqual(tools.map(t=>t.name));expect(out.tools.every(t=>t.annotations.readOnlyHint)).toBe(true);
});
it('returns real decisions, an ordered batch and new-pool screening over stdin/stdout',async()=>{
  const tight=scenario(ctx,'tight'),wide=scenario(ctx,'wide');
  expect((await call('solana_guard_swap_quote',wide)).decision).toBe('BLOCK');
  expect((await call('solana_guard_swap_quote',tight)).decision).toBe('ALLOW');
  const batch=await call('solana_compare_quotes_batch',{quotes:[tight.quote,wide.quote]});expect(batch.results.map(r=>r.decision)).toEqual(['ALLOW','BLOCK']);
  expect((await call('solana_screen_new_pools',{limit:3})).pools).toHaveLength(3);
});
it('returns memo evidence, rejects one altered decimal, and stays alive after invalid calls',async()=>{
  const memo=await call('solana_token_dd_memo',{token:'BONK'});
  expect((await call('solana_verify_memo_citations',{memo})).valid).toBe(true);
  const row=memo.claims.find(c=>c.key==='reserve');memo.text=memo.text.replace('['+row.value+']','['+row.value+'1]');
  expect((await call('solana_verify_memo_citations',{memo})).errors[0].claim).toBe('reserve');
  const bad=await client.callTool({name:'solana_compare_quotes_batch',arguments:{quotes:[]}});expect(bad.isError).toBe(true);await client.ping();
});
// Independent RFC 4180 reader and reconstruction, with no import from the exporter.
function decode(csv) {
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<csv.length;i++){
    const c=csv[i];
    if(c==='"'){if(quoted && csv[i+1]==='"'){cell+='"';i++}else quoted=!quoted}
    else if(c===',' && !quoted){row.push(cell);cell=''}
    else if(c==='\r' && csv[i+1]==='\n' && !quoted){row.push(cell);rows.push(row);row=[];cell='';i++}
    else cell+=c;
  }
  expect(rows.shift()).toEqual(['json_pointer','type','json_value']);
  const nodes=new Map();
  for(const [path,type,json] of rows){
    const value=JSON.parse(json);
    expect(value===null?'null':Array.isArray(value)?'array':typeof value).toBe(type);
    if(path){const i=path.lastIndexOf('/'),k=path.slice(i+1).replace(/~1/g,'/').replace(/~0/g,'~');nodes.get(path.slice(0,i))[k]=value}
    nodes.set(path,value);
  }return nodes.get('');
}
it.each([['demo','wide'],['memo','BONK'],['call','solana_screen_new_pools','{"limit":3}']])('round-trips every CLI JSON field through CSV for %s %s',(...args)=>{
  const run=extra=>{const r=spawnSync(process.execPath,[file('../cli/index.mjs'),...args,...extra],{encoding:'utf8',maxBuffer:8*1024*1024});
    expect(r.status,r.stderr).toBe(0);return r.stdout};
  expect(decode(run(['--csv']))).toEqual(JSON.parse(run([])));
});

it('passes a real --live child receipt through the SDK with controlled upstream observations',async()=>{
  const fixtureUrl=new URL('./fixtures.mjs',import.meta.url).href;
  const preload="import {marketFetch} from "+JSON.stringify(fixtureUrl)+";globalThis.fetch=marketFetch({observedAt:new Date().toISOString()});";
  const mockModule='data:text/javascript;base64,'+Buffer.from(preload).toString('base64');
  const live=new Client({name:'sdk-stdio-consumer',version:'1.0.0'});
  const transport=new StdioClientTransport({command:process.execPath,args:['--import',mockModule,file('../mcp/server.mjs'),'--live'],
    env:process.env.NODE_OPTIONS?{NODE_OPTIONS:process.env.NODE_OPTIONS}:{},stderr:'pipe'});
  try {
    await live.connect(transport);
    const host=createQuoteGuardMiddleware({callTool:async(name,args)=>{
      const response=await live.callTool({name,arguments:args});
      expect(response.isError).not.toBe(true);return response.structuredContent;
    }});
    const proposal={...quote,poolAddress:testPool,quotedAt:new Date().toISOString()};
    const result=await host.assertAllowed(proposal);
    expect(result.decision).toBe('ALLOW');expect(result.valid_until_utc).toBeTruthy();
    await expect(host.assertAllowed({...proposal,outAmount:'984900'})).rejects.toThrow('DEVIATION_EXCEEDED');
  } finally {await live.close()}
},40000);
