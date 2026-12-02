import {SOL,USDC,market} from './market.mjs';
import {expectedOutput,scale,cmp,decimal} from './math.mjs';

export const scenarioList=[
  {id:'wide',title:'Wide spread',detail:'Target 500 bps',symbol:'↗'},
  {id:'tight',title:'Tight spread',detail:'Target 18 bps',symbol:'≈'},
  {id:'thin',title:'Thin pool',detail:'Observed long-tail reserve',symbol:'≋'},
  {id:'stale',title:'Expired quote',detail:'Delayed caller timestamp',symbol:'◷'},
  {id:'buffer',title:'Narrow reserve buffer',detail:'Stricter liquidity policy',symbol:'≃'}
];
export function scenario(ctx,id='wide') {
  if(!scenarioList.some(s=>s.id===id)) throw Error('Unknown scenario');
  const usdc=ctx.assets.find(a=>a.mint===USDC), sol=ctx.assets.find(a=>a.mint===SOL);
  const source=id==='thin'?ctx.assets.find(a=>a.discovery_pool && market(ctx.evidence,a).price && market(ctx.evidence,a).liquidity && cmp(market(ctx.evidence,a).liquidity.value,'10000')<0):sol;
  if(!source) throw Error('No observed thin pool in this capture');
  const a=market(ctx.evidence,source), b=market(ctx.evidence,usdc);
  // A sample input generated from the observed cross-rate. It never represents a fill.
  const amount=(scale(a.decimals.value)*(id==='thin'?1000n:1n)).toString();
  const [n,d]=expectedOutput(amount,a.price.value,b.price.value,a.decimals.value,b.decimals.value);
  const target=id==='wide'?500n:18n, denominator=d*10000n;
  const output=(n*(10000n-target)+denominator/2n)/denominator;
  const quote={inputMint:source.mint,outputMint:USDC,inAmount:amount,outAmount:String(output>0n?output:1n),
    quotedAt:new Date(Date.parse(ctx.captured_at_utc)-(id==='stale'?600000:0)).toISOString()};
  if (source.mint===SOL && source.pool===usdc.pool) quote.poolAddress=source.pool;
  const policy={};
  if(id==='buffer') {
    const [v,u]=decimal(cmp(a.liquidity.value,b.liquidity.value)<0?a.liquidity.value:b.liquidity.value);
    policy.minLiquidityUsd=String(v*3n/(4n*u));
  }
  return {quote,policy};
}
