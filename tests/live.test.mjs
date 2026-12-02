import {beforeAll,it,expect} from 'vitest';
import {loadSnapshot} from '../core/snapshot-node.mjs';
import {liveProvider} from '../core/live.mjs';
import {dispatcher} from '../core/tools.mjs';
import {scenario} from '../core/scenarios.mjs';
import {quote,at,testPool,marketFetch} from './fixtures.mjs';
let frozen;
beforeAll(async()=>{frozen=await loadSnapshot()});
it.each(['HTTP_429','TIMEOUT'])('fails closed on live %s with an evidence receipt and no snapshot fallback',async(reason)=>{
  const fn=async()=>{if(reason==='TIMEOUT')throw new DOMException('timed out','TimeoutError');return new Response('{}',{status:429})};
  const loadLive=liveProvider(frozen.assets,{fetchImpl:fn,now:frozen.now,minIntervalMs:0});
  const call=dispatcher({snapshot:frozen,loadLive});
  const result=await call('solana_guard_swap_quote',scenario(frozen,'tight'));
  expect(result.mode).toBe('live');expect(result.decision).toBe('BLOCK');
  expect(Object.values(result.local_evidence).join('\n')).toContain(reason);
  expect(Object.values(result.source_index).some(c=>c.source_kind==='acquisition-error')).toBe(true);
  expect((await call('solana_screen_new_pools',{})).status).toBe('UNAVAILABLE');
});
it('routes keys only to the intended Demo origin; verifies live memo in its owning session',async()=>{
  const calls=[];
  const fetchImpl=async(url,opts)=>{
    calls.push({url,headers:opts.headers,signal:opts.signal});
    const path=new URL(url).pathname;
    let r=[...frozen.evidence.records.values()].find(r=>new URL(r.endpoint).pathname===path);
    if(path.includes('/token_price/'))r=frozen.evidence.records.get('onchain');
    return r?new Response(r.raw):new Response('{}',{status:404});
  };
  const load=liveProvider(frozen.assets,{fetchImpl,now:frozen.now,minIntervalMs:0,apiKey:'unit-test-placeholder'});
  const call=dispatcher({loadLive:load});const m=await call('solana_token_dd_memo',{token:'BONK'});
  expect(m.mode).toBe('live');expect((await call('solana_verify_memo_citations',{memo:m})).valid).toBe(true);
  expect((await dispatcher({loadLive:load})('solana_verify_memo_citations',{memo:m})).valid).toBe(false);
  for(const c of calls){expect(Boolean(c.headers['x-cg-demo-api-key'])).toBe(c.url.startsWith('https://api.coingecko.com/'));expect(c.signal).toBeTruthy()}
});

it.each(['429','timeout','no reserve','wrong pair','wrong address','thin'])('blocks when only the direct pool is unusable: %s',async kind=>{
  const failed=row=>{
    if(kind==='timeout')throw new DOMException('timed out','TimeoutError');
    if(kind==='429')return new Response('{}',{status:429});
    if(kind==='no reserve')row.attributes.reserve_in_usd=null;
    if(kind==='thin')row.attributes.reserve_in_usd='9999';
    if(kind==='wrong address')row.attributes.address=quote.outputMint;
    if(kind==='wrong pair')row.relationships.base_token.data.id='solana_'+testPool;
    return Response.json({data:row});
  };
  const requests=[],load=liveProvider(frozen.assets,{fetchImpl:marketFetch({direct:failed,requests}),minIntervalMs:0,now:()=>at});
  const call=dispatcher({loadLive:load}),r=await call('solana_guard_swap_quote',{quote:{...quote,poolAddress:testPool}});
  expect(r.decision).toBe('BLOCK');
  expect(r.reasons).toContain(kind==='thin'?'LOW_ROUTE_LIQUIDITY':'UNVERIFIED_ROUTE_POOL');
  expect(Object.values(r.source_index).some(c=>c.record_key.endsWith('route:'+testPool))).toBe(true);
  expect(requests.filter(u=>new URL(u).pathname.endsWith('/pools/'+testPool))).toHaveLength(1);
});
it('fetches a route outside the token pool page and de-duplicates identical batch pools',async()=>{
  const requests=[],base=marketFetch({requests});
  const fn=async url=>{
    const response=await base(url);
    if(!new URL(url).pathname.endsWith('/pools'))return response;
    const page=await response.json();page.data[0].attributes.address=quote.outputMint;return Response.json(page);
  };
  const call=dispatcher({loadLive:liveProvider(frozen.assets,{fetchImpl:fn,minIntervalMs:0,now:()=>at})});
  const route={...quote,poolAddress:testPool};
  const r=await call('solana_compare_quotes_batch',{quotes:[route,route],policies:[{},{minLiquidityUsd:'75000'}]});
  expect(r.results.map(x=>x.decision)).toEqual(['ALLOW','WARN']);
  expect(requests.filter(u=>new URL(u).pathname.endsWith('/pools/'+testPool))).toHaveLength(1);
  await expect(call('solana_compare_quotes_batch',{quotes:[route],policy:{},policies:[{}]})).rejects.toThrow();
});
it('rejects invalid screening limits before external reads and closes a backed-up endpoint queue',async()=>{
  const requests=[],fetchImpl=marketFetch({requests});
  const call=dispatcher({loadLive:liveProvider(frozen.assets,{fetchImpl,minIntervalMs:1000,callBudgetMs:15,now:()=>at})});
  await expect(call('solana_screen_new_pools',{limit:-1})).rejects.toThrow('Invalid pool screen policy');expect(requests).toHaveLength(0);
  const r=await call('solana_guard_swap_quote',{quote:{...quote,poolAddress:testPool}});
  expect(r.decision).toBe('BLOCK');expect(Object.values(r.local_evidence).join('')).toContain('CALL_DEADLINE');
});
it('cancels an oversized streaming body with no declared content length',async()=>{
  let cancelled=false;
  const fetchImpl=async()=>new Response(new ReadableStream({pull(c){c.enqueue(new Uint8Array(1_000_001))},cancel(){cancelled=true}}));
  const r=await dispatcher({loadLive:liveProvider(frozen.assets,{fetchImpl,minIntervalMs:0})})('solana_screen_new_pools',{});
  expect(r.status).toBe('UNAVAILABLE');expect(cancelled).toBe(true);
});

it('aborts a real pending direct read at the HTTP deadline and retries the failed URL on demand',async()=>{
  let attempts=0;
  const base=marketFetch();
  const fetchImpl=async(url,opts)=>{
    if(new URL(url).pathname.endsWith('/pools/'+testPool) && ++attempts===1)
      return new Promise((_,reject)=>opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true}));
    return base(url);
  };
  const call=dispatcher({loadLive:liveProvider(frozen.assets,{fetchImpl,now:()=>at,minIntervalMs:0,timeoutMs:25})});
  const query={quote:{...quote,poolAddress:testPool}};
  const first=await call('solana_guard_swap_quote',query);
  expect(first.decision).toBe('BLOCK');expect(first.local_evidence['error:route:'+testPool]).toContain('TIMEOUT');
  expect((await call('solana_guard_swap_quote',query)).decision).toBe('ALLOW');expect(attempts).toBe(2);
});
