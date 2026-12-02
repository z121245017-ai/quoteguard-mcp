import {loadSnapshot} from '../core/snapshot-node.mjs';
import {market} from '../core/market.mjs';
const ctx=await loadSnapshot();
console.log(JSON.stringify({snapshot_sha256:ctx.id,clock:ctx.now(),responses:ctx.evidence.records.size,
  coverage:ctx.assets.map(a=>{const f=market(ctx.evidence,a);return {symbol:a.symbol,mint:a.mint,pool:a.pool,
    price:f.price?.value,price_time:f.time?.value,reserve:f.liquidity?.value,holder_share:f.info('holders/distribution_percentage/top_10')?.value,
    candles:f.candles.length};})},null,2));
