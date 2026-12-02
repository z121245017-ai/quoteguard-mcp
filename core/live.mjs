import {Evidence,digest} from './evidence.mjs';
import {MINT,SOL,poolChoice,resolveAsset} from './market.mjs';
const GT='https://api.geckoterminal.com/api/v2', CG='https://api.coingecko.com/api/v3';
const maxBytes=3_000_000;
async function readBody(res) {
  const reader=res.body?.getReader();
  if (!reader) throw Error('EMPTY_RESPONSE');
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
  const chunks=[];
  let size=0;
  try {
    if (Number(res.headers.get('content-length'))>maxBytes) throw Error('RESPONSE_TOO_LARGE');
    while (true) {
      const {done,value}=await reader.read();
      if (done) break;
      size+=value.byteLength;
      if (size>maxBytes) throw Error('RESPONSE_TOO_LARGE');
      chunks.push(decoder.decode(value,{stream:true}));
    }
    chunks.push(decoder.decode());
    return chunks.join('');
  } catch (error) {
    await reader.cancel().catch(()=>{});
    throw error;
  } finally {reader.releaseLock()}
}
export function liveProvider(catalog,{fetchImpl=globalThis.fetch,now=()=>new Date().toISOString(),apiKey,timeoutMs=6500,minIntervalMs=2100,callBudgetMs=27000}={}) {
  const cache=new Map(),nextSlot=new Map();
  async function acquire(url,deadline) {
    const previous=cache.get(url);
    if (previous && Date.parse(now())-previous.start<20000) return previous.promise;
    if (cache.size>160) cache.delete(cache.keys().next().value);
    const promise=(async()=>{
      try {
        const origin=new URL(url).origin;
        const slot=Math.max(Date.now(),nextSlot.get(origin)||0);
        if (slot>=deadline) throw Error('CALL_DEADLINE');
        nextSlot.set(origin,slot+minIntervalMs);
        const wait=slot-Date.now();if(wait>0)await new Promise(resolve=>setTimeout(resolve,wait));
        const headers={accept:'application/json'};
        if (apiKey && new URL(url).origin===new URL(CG).origin) headers['x-cg-demo-api-key']=apiKey;
        const remaining=deadline-Date.now();
        if (remaining<=0) throw Error('CALL_DEADLINE');
        const res=await fetchImpl(url,{headers,redirect:'error',signal:AbortSignal.timeout(Math.min(timeoutMs,remaining))});
        if(!res.ok) {await res.body?.cancel();throw Error('HTTP_'+res.status)}
        const raw=await readBody(res);
        JSON.parse(raw);
        return {raw,endpoint:url,fetched_at_utc:now()};
      } catch(err) {
        const reason=/^(?:HTTP_\d{3}|RESPONSE_TOO_LARGE|CALL_DEADLINE)$/.test(err.message)?err.message:
          ['TimeoutError','AbortError'].includes(err.name)?'TIMEOUT':'UPSTREAM_UNAVAILABLE';
        return {error:reason,endpoint:url,fetched_at_utc:now(),raw:JSON.stringify({reason,requested_endpoint:url})};
      }
    })();
    cache.set(url,{start:Date.parse(now()),promise});
    const res=await promise;
    if(res.error && cache.get(url)?.promise===promise) cache.delete(url);
    return res;
  }
  return async function load(kind, queries=[], options={}) {
    const e=new Evidence(), deadline=Date.now()+callBudgetMs;
    const save=async(k,u)=>{
      const r=await acquire(u,deadline);
      if(r.error){await e.add('error:'+k,r,'acquisition-error');return undefined}
      return (await e.add(k,r)).body;
    };
    const unique=new Map();
    for(const query of queries){
      if(typeof query!=='string')continue;
      let a;
      try {a=resolveAsset(catalog,query)} catch {
        if(MINT.test(query)) a={mint:query,symbol:query};
        else if(kind==='memo' && query.trim().length>0 && query.trim().length<=32) {
          const found=await save('discovery',GT+'/search/pools?query='+encodeURIComponent(query.trim())+'&network=solana&include=base_token,quote_token&page=1');
          if(!found) throw Error('Ticker lookup unavailable. Retry or use a Solana mint.');
          const matches=(found.included||[]).filter(t=>t.type==='token' && t.id.startsWith('solana_') &&
            MINT.test(t.attributes?.address) && t.id==='solana_'+t.attributes.address && t.attributes.symbol?.toLowerCase()===query.trim().toLowerCase());
          const mints=new Set(matches.map(t=>t.attributes.address));
          if(mints.size!==1) throw Error(mints.size?'Ambiguous ticker; use the mint':'No exact Solana ticker; use the mint');
          const info=matches[0].attributes;
          a={mint:info.address,symbol:info.symbol,coin_id:info.coingecko_coin_id};
        }
      }
      if(a) unique.set(a.mint,{...a});
    }
    const assets=[...unique.values()];
    if(kind==='screen') {
      const feed=await save('newPools',GT+'/networks/solana/new_pools?page=1&include=base_token,quote_token');
      const matches=(feed?.data||[]).slice(0,options.limit??10).filter(row=>
        Number(row.attributes?.reserve_in_usd)>=Number(options.minLiquidityUsd??10000));
      const targets=[...new Set(matches.map(row=>row.relationships?.base_token?.data?.id?.slice(7)).filter(m=>MINT.test(m)))].slice(0,3);
      for(const m of targets)await save('info:'+m,GT+'/networks/solana/tokens/'+m+'/info');
    } else {
      for(const a of assets) {
        const prefix=GT+'/networks/solana/tokens/'+a.mint;
        const [info,pools]=await Promise.all([save('info:'+a.mint,prefix+'/info'),
          save('pools:'+a.mint,prefix+'/pools?include=base_token,quote_token&page=1')]);
        if(info?.data?.attributes?.address===a.mint) {
          a.symbol=info.data.attributes.symbol;
          a.coin_id=info.data.attributes.coingecko_coin_id || (a.mint===SOL?'solana':a.coin_id);
        }
        const selected=poolChoice(pools?.data,a)?.row;
        if(selected) {
          a.pool=selected.attributes.address;
          a.side=selected.relationships.base_token.data.id==='solana_'+a.mint?'base':'quote';
          if(kind==='memo' || !a.coin_id) await save('ohlcv:'+a.mint,GT+'/networks/solana/pools/'+a.pool+'/ohlcv/minute?aggregate=1&limit=60&currency=usd&token='+a.side);
        }
        if(kind==='memo' && a.coin_id) {
          const coin=await save('coin:'+a.mint,CG+'/coins/'+encodeURIComponent(a.coin_id)+'?localization=false&tickers=false&market_data=false&community_data=false&developer_data=false&sparkline=false');
          const categories=await save('categories',CG+'/coins/categories/list');
          if(Array.isArray(categories)&&Array.isArray(coin?.categories)) {
            const group=categories.find(row=>row.category_id===a.category && coin.categories.includes(row.name)) ||
              categories.find(row=>coin.categories.includes(row.name));
            if(group) {
              a.category=group.category_id;
              await save('peers:'+a.category,CG+'/coins/markets?vs_currency=usd&category='+encodeURIComponent(a.category)+'&order=market_cap_desc&per_page=4&page=1&sparkline=false');
            }
          }
        }
      }
      for (const pool of new Set(options.pools || [])) {
        if (MINT.test(pool)) await save('route:'+pool,GT+'/networks/solana/pools/'+pool+'?include=base_token,quote_token');
      }
      if(assets.length) {
        const ids=assets.map(a=>a.coin_id).filter(Boolean);
        const calls=[save('onchain',GT+'/simple/networks/solana/token_price/'+assets.map(a=>a.mint).join(',')+'?include_24hr_price_change=true&include_total_reserve_in_usd=true')];
        if(ids.length) calls.push(save('simple',CG+'/simple/price?ids='+ids.map(encodeURIComponent).join(',')+'&vs_currencies=usd&include_last_updated_at=true&precision=full'));
        await Promise.all(calls);
      }
    }
    const id=await digest(JSON.stringify([...e.records].map(([k,v])=>[k,v.commitment]).sort()));
    return {mode:'live',id,evidence:e,assets,now};
  };
}
