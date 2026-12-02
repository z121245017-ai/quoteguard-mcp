import {renderBrief} from './brief.mjs';
import {attribution,indexCitations,liveBodies} from './evidence.mjs';
import {market,fact,resolveAsset} from './market.mjs';
import {cmp} from './math.mjs';

function peerFields(ctx,a) {
  const e=ctx.evidence, group=a.category;
  if (group) {
    const set=e.read('categories') || [], ci=set.findIndex(row=>row.category_id===group);
    const membership=e.read('coin:'+a.mint,'/categories') || [];
    const mi=ci<0?-1:membership.indexOf(set[ci].name);
    const key='peers:'+group, peers=e.read(key) || [];
    const pi=peers.findIndex(row=>row.id!==a.coin_id && row.current_price!=null);
    if (mi>=0 && pi>=0) return {
      category:fact(e,'coin:'+a.mint,'/categories/'+mi), name:fact(e,key,'/'+pi+'/name'),price:fact(e,key,'/'+pi+'/current_price'),
      links:[e.cite('categories','/'+ci+'/category_id'),e.cite('categories','/'+ci+'/name'),e.cite('coin:'+a.mint,'/categories/'+mi),e.cite(key,'/'+pi+'/id')]
    };
  }
  const key='info:'+a.mint, groups=e.read(key,'/data/attributes/gt_category_ids') || [];
  for (const b of ctx.assets) {
    if (b.mint===a.mint) continue;
    const other='info:'+b.mint, values=e.read(other,'/data/attributes/gt_category_ids') || [];
    const i=groups.findIndex(g=>values.includes(g));
    if (i<0) continue;
    const f=market(e,b);
    if (f.symbol && f.price) return {category:fact(e,key,'/data/attributes/gt_category_ids/'+i),name:f.symbol,price:f.price,
      links:[e.cite(key,'/data/attributes/gt_category_ids/'+i),e.cite(other,'/data/attributes/gt_category_ids/'+values.indexOf(groups[i])),f.mint?.cite].filter(Boolean)};
  }
  return {links:[]};
}

// Each semantic slot has a fixed field, label and unit. The verifier resolves this same
// public schema against its own trusted evidence, without reading the memo's source map.
export function memoEvidence(ctx, subject) {
  const a=resolveAsset(ctx.assets,subject), e=ctx.evidence, f=market(e,a), peers=peerFields(ctx,a);
  const n=f.candles.length;
  const defs=[
    ['symbol','Token symbol','',f.symbol],
    ['reference','Reference price','USD',f.price],['spot','Onchain routed price','USD',f.spot],
    ['old_close','Earliest sampled minute close','USD',n?f.candle(n-1,4):undefined],
    ['old_time','Earliest candle start','Unix seconds',n?f.candle(n-1,0):undefined],
    ['new_close','Latest sampled minute close','USD',n?f.candle(0,4):undefined],
    ['new_time','Latest candle start','Unix seconds',n?f.candle(0,0):undefined],
    ['day_change','Token daily price change','%',fact(e,'onchain','/data/attributes/h24_price_change_percentage/'+a.mint) ??
      (a.side==='base'?f.pool('price_change_percentage/h24'):undefined)],
    ['reserve','Observed pool reserve','USD',f.liquidity],
    ['holders','Holder count','',f.info('holders/count')],
    ['concentration','Top ten holder share','%',f.info('holders/distribution_percentage/top_10')],
    ['holder_time','Holder data as of','UTC',f.info('holders/last_updated')],
    ['mint_authority','Mint authority active','',f.info('mint_authority')],
    ['freeze_authority','Freeze authority active','',f.info('freeze_authority')],
    ['honeypot','Honeypot flag','',f.info('is_honeypot')],
    ['category','Peer category','',peers.category,peers.links],
    ['peer','Category peer','',peers.name,peers.links],
    ['peer_price','Peer market price','USD',peers.price,peers.links]
  ];
  const refs=[], claims=defs.map(([key,label,unit,field,links=[]])=>{
    if (field) refs.push(field.cite,...links);
    return {key,label,unit:field?unit:'',value:field?.value ?? null,citation_id:field?.cite.citation_id ?? null,
      related_ids:field?links.map(c=>c.citation_id):[]};
  });
  return {claims,source_index:indexCitations(refs)};
}
export function memoLine(c) {
  if (c.value===null) return c.label+' — unavailable in this evidence set.';
  const show=String(c.value).replace(/[\r\n]/g,' ');
  return c.label+' — ['+show+']('+c.citation_id+')'+(c.unit?' '+c.unit:'')+'.';
}
export function memoCoverage(claims) {
  const known=c=>c.value!==null && !/^(unknown|unavailable|n\/a|unconfirmed|undetermined)$/i.test(c.value.trim());
  return claims.every(known)?'complete':claims.some(known)?'partial':'unavailable';
}
export function acquisitionReceipts(ctx){
  return [...ctx.evidence.records].filter(([,r])=>r.kind==='acquisition-error').map(([key,r])=>({
    reason:r.body.reason,evidence:ctx.evidence.cite(key),observation:r.raw
  }));
}
export function makeMemo(ctx,subject) {
  const a=resolveAsset(ctx.assets,subject), {claims,source_index}=memoEvidence(ctx,a.mint);
  return {format:'quoteguard.memo.v1',subject:a.mint,context_id:ctx.id,mode:ctx.mode,claims,
    coverage:memoCoverage(claims),acquisition_errors:acquisitionReceipts(ctx),brief:renderBrief(claims),text:claims.map(memoLine).join('\n'),source_index,...liveBodies(ctx,source_index),attribution};
}

export function screenPolicy(args={}) {
  const floor=args.minLiquidityUsd??'10000', limit=args.limit??10;
  if (typeof floor!=='string'|| !/^[1-9]\d{0,15}$/.test(floor) || !Number.isInteger(limit) || limit<1 || limit>20) throw Error('Invalid pool screen policy');
  return {minLiquidityUsd:floor,limit};
}

export function screen(ctx,args={}) {
  const {minLiquidityUsd:floor,limit}=screenPolicy(args);
  const e=ctx.evidence, rows=e.read('newPools','/data'), refs=[];
  if (!Array.isArray(rows)) return {mode:ctx.mode,status:'UNAVAILABLE',pools:[],source_index:indexCitations([...e.records].filter(([,r])=>r.kind==='acquisition-error').map(([k])=>e.cite(k))),attribution};
  const pools=rows.slice(0,limit).map((row,i)=>{
    const p='/data/'+i+'/attributes/', fields=['name','address','reserve_in_usd','pool_created_at','price_change_percentage/h24'];
    const citations=fields.map(k=>e.cite('newPools',p+k)).filter(Boolean);
    const a=row.attributes, mint=row.relationships.base_token.data.id.slice('solana_'.length);
    const auth=e.read('info:'+mint,'/data/attributes/address')===mint?fact(e,'info:'+mint,'/data/attributes/mint_authority'):undefined;
    if (auth) citations.push(auth.cite);
    const reasons=[];
    if (a.reserve_in_usd==null || cmp(a.reserve_in_usd,floor)<0) reasons.push('THIN_OR_UNKNOWN_RESERVE');
    if (auth?.value==='yes') reasons.push('ACTIVE_MINT_AUTHORITY');
    if (auth?.value!=='no' && auth?.value!=='yes') reasons.push('AUTHORITY_UNCONFIRMED');
    refs.push(...citations);
    return {pool:a.address,name:a.name,created_at:a.pool_created_at,reserve_usd:a.reserve_in_usd,daily_change_pct:a.price_change_percentage?.h24??null,
      status:reasons.includes('THIN_OR_UNKNOWN_RESERVE')||reasons.includes('ACTIVE_MINT_AUTHORITY')?'EXCLUDE':'RESEARCH',reasons,evidence_ids:citations.map(c=>c.citation_id)};
  });
  const source_index=indexCitations(refs);
  return {mode:ctx.mode,status:'OK',min_liquidity_usd:floor,pools,source_index,...liveBodies(ctx,source_index),attribution};
}
