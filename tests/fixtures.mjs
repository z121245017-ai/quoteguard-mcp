// Synthetic unit-test observations only. The signed market release never uses these fixtures.
import {Evidence} from '../core/evidence.mjs';
import {SOL,USDC} from '../core/market.mjs';
export const at='2026-12-02T00:00:00.000Z';
export const quote={inputMint:SOL,outputMint:USDC,inAmount:'1000000000',outAmount:'1000000',quotedAt:at};
export async function fixture({price='1',outputPrice='1',inputDecimals=9,outputDecimals=6,reserve='100000',seconds=0,missing=false,poolAge=0}={}) {
  const evidence=new Evidence(),assets=[{mint:SOL,symbol:'SOL',coin_id:'solana',pool:SOL,side:'base'},{mint:USDC,symbol:'USDC',coin_id:'usd-coin',pool:SOL,side:'quote'}];
  async function add(k,data,when=at){await evidence.add(k,{endpoint:'urn:test:'+k,fetched_at_utc:when,raw:JSON.stringify(data)},'test-fixture')}
  const time=Date.parse(at)/1000-seconds;
  await add('simple',{solana:missing?{}:{usd:price,last_updated_at:time},'usd-coin':{usd:outputPrice,last_updated_at:time}});
  await add('onchain',{data:{attributes:{token_prices:{[SOL]:price,[USDC]:outputPrice}}}});
  for(const [i,a] of assets.entries()){
    await add('info:'+a.mint,{data:{attributes:{address:a.mint,symbol:a.symbol,decimals:i?outputDecimals:inputDecimals}}});
    await add('pools:'+a.mint,{data:[{attributes:{address:SOL,reserve_in_usd:reserve},relationships:{base_token:{data:{id:'solana_'+SOL}},quote_token:{data:{id:'solana_'+USDC}}}}]},new Date(Date.parse(at)-poolAge*1000).toISOString());
  }
  return {mode:'snapshot',id:'synthetic-unit-test',now:()=>at,assets,evidence};
}

export const testPool='Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE';
// Deliberately synthetic provider values for deterministic pre-sign tests.
export function marketFetch({direct,lag=0,requests=[],observedAt=at}={}) {
  const pool={attributes:{address:testPool,reserve_in_usd:'100000'},relationships:{
    base_token:{data:{id:'solana_'+SOL}},quote_token:{data:{id:'solana_'+USDC}}}};
  return async url=>{
    requests.push(url);
    const path=new URL(url).pathname;
    if(path.endsWith('/pools/'+testPool)) return direct ? direct(structuredClone(pool)) : Response.json({data:pool});
    if(path.includes('/tokens/')) {
      const mint=path.split('/tokens/')[1].split('/')[0], sol=mint===SOL;
      if(path.endsWith('/info'))return Response.json({data:{attributes:{address:mint,symbol:sol?'SOL':'USDC',
        decimals:sol?9:6,coingecko_coin_id:sol?'solana':'usd-coin'}}});
      return Response.json({data:[pool]});
    }
    if(path.endsWith('/simple/price')){
      const value={usd:'1',last_updated_at:Math.floor(Date.parse(observedAt)/1000)-lag};
      return Response.json({solana:value,'usd-coin':value});
    }
    if(path.includes('/token_price/'))return Response.json({data:{attributes:{token_prices:{[SOL]:'1',[USDC]:'1'}}}});
    return new Response('{}',{status:404});
  };
}
