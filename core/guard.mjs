import {indexCitations,attribution,liveBodies} from './evidence.mjs';
import {atom,cmp,deviation,expectedOutput,rounded} from './math.mjs';
import {market,MINT} from './market.mjs';

export const defaults = Object.freeze({maxDeviationBps:150,minLiquidityUsd:'10000',maxAgeSeconds:300});
const quoteKeys = new Set(['inputMint','outputMint','inAmount','outAmount','expectedOutAmount','quotedAt','inputDecimals','outputDecimals','poolAddress']);
export function policyFor(overrides = {}) {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides) ||
    Object.keys(overrides).some(k => !Object.hasOwn(defaults,k))) throw Error('INVALID_POLICY');
  const p = {...defaults,...overrides};
  if (!Number.isSafeInteger(p.maxDeviationBps) || p.maxDeviationBps < 0 || p.maxDeviationBps > 10000 ||
    !Number.isSafeInteger(p.maxAgeSeconds) || p.maxAgeSeconds < 1 || p.maxAgeSeconds > 3600 ||
    typeof p.minLiquidityUsd !== 'string' || !/^[1-9]\d{0,15}$/.test(p.minLiquidityUsd)) throw Error('INVALID_POLICY');
  return p;
}
// Date.parse normalizes invalid calendar dates. Reject inputs that change on a UTC round trip.
export function utcMillis(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)) return NaN;
  const ms = Date.parse(value);
  const normalized = value.slice(0,19) + '.' + value.slice(19,-1).replace('.', '').padEnd(3,'0') + 'Z';
  return Number.isFinite(ms) && new Date(ms).toISOString() === normalized ? ms : NaN;
}
export function checkQuote(q) {
  if (!q || typeof q !== 'object' || Array.isArray(q) || Object.keys(q).some(k => !quoteKeys.has(k)) ||
    typeof q.inputMint !== 'string' || typeof q.outputMint !== 'string' || !MINT.test(q.inputMint) || !MINT.test(q.outputMint) || q.inputMint === q.outputMint ||
    (q.poolAddress !== undefined && (typeof q.poolAddress !== 'string' || !MINT.test(q.poolAddress)))) throw Error('INVALID_QUOTE');
  atom(q.inAmount); const minimum=atom(q.outAmount);
  if(q.expectedOutAmount!==undefined && atom(q.expectedOutAmount)<minimum) throw Error('INVALID_OUTPUT_FLOOR');
  if (!Number.isFinite(utcMillis(q.quotedAt))) throw Error('INVALID_QUOTE_TIME');
}
// A live execution quote requires a successful point lookup of the declared pool.
function routeObservations(ctx, e, q) {
  const directKey = 'route:' + q.poolAddress;
  const matches = row => row?.attributes?.address === q.poolAddress &&
    [q.inputMint,q.outputMint].every(m => ['base','quote'].some(side =>
      row.relationships?.[side + '_token']?.data?.id === 'solana_' + m));
  const samples = [];
  function add(key, root, row) {
    if (!matches(row)) return;
    const at = utcMillis(e.records.get(key).fetched_at_utc);
    if (!Number.isFinite(at)) throw Error('STALE_LIQUIDITY');
    samples.push({key,root,at,reserve:row.attributes.reserve_in_usd});
  }
  if (ctx.mode === 'live') {
    add(directKey,'/data',e.read(directKey,'/data'));
    if (!samples.length || samples[0].reserve == null) throw Error('UNVERIFIED_ROUTE_POOL');
  } else add('directPool','/data',e.read('directPool','/data'));
  for (const mint of [q.inputMint,q.outputMint]) {
    const key='pools:'+mint;
    for (const [i,row] of (e.read(key,'/data') || []).entries()) add(key,'/data/'+i,row);
  }
  if (!samples.length) throw Error('UNVERIFIED_ROUTE_POOL');
  const latest = Math.max(...samples.map(s => s.at));
  // Retain every tied observation. Also enforce the live direct endpoint itself.
  return samples.filter(s => s.at === latest || s.key === directKey);
}

export async function guard(ctx, quote, overrides) {
  const when = ctx.now(), nowMs = Date.parse(when), e = ctx.evidence.fork();
  const refs = [], reasons = [], derivations = [], clocks = [];
  let validUntil = null;
  const keep = f => {if(f?.cite) refs.push(f.cite); return f?.value};
  await e.local('request',quote ?? null,when,'caller-input');
  await e.local('policy',overrides && typeof overrides === 'object' ? {...defaults,...overrides} : (overrides ?? defaults),when,'local-policy');
  await e.local('clock',{as_of:when,mode:ctx.mode},when,'evaluation-clock');
  for (const k of ['request','policy','clock']) refs.push(e.cite(k));
  for (const [key,r] of e.records) if (r.kind === 'acquisition-error') refs.push(e.cite(key));
  let gap = null, exact = null, warning = false;
  const block = code => {if(!reasons.includes(code)) reasons.push(code)};
  const checkTime = (ms, citation, basis, maxAge, failure) => {
    if (!Number.isSafeInteger(ms) || ms > nowMs || nowMs-ms > maxAge*1000 || !citation) {block(failure);return}
    refs.push(citation);
    clocks.push({citation_id:citation.citation_id,basis,observed_at_utc:new Date(ms).toISOString()});
    validUntil=Math.min(validUntil??Infinity,ms+maxAge*1000);
  };
  try {
    const p = policyFor(overrides);
    checkQuote(quote);
    for (const k of Object.keys(quote)) refs.push(e.cite('request','/'+k));
    for (const k of Object.keys(p)) refs.push(e.cite('policy','/'+k));
    checkTime(utcMillis(quote.quotedAt),e.cite('request','/quotedAt'),'utc_field',p.maxAgeSeconds,'STALE_QUOTE');
    const legs = [quote.inputMint,quote.outputMint].map(m => {
      const a = ctx.assets.find(item => item.mint === m);
      if (!a) throw Error('MISSING_ASSET');
      const f = market(e,a);
      const price = keep(f.price), time = keep(f.time), spot = keep(f.spot);
      const dec = keep(f.decimals), liq = keep(f.liquidity);
      keep(f.mint); keep(f.poolAddress); refs.push(...f.poolBindings);
      for (const [key,path] of [['info:'+m,'/data'],['pools:'+m,'/data'],['onchain','/data'],[a.coin_id?'simple':'ohlcv:'+m,'']]) {
        if (e.records.has(key)) refs.push(e.cite(key,path));
      }
      if (!price || cmp(price,'0') <= 0 || !spot || cmp(spot,'0') <= 0) throw Error('MISSING_PRICE');
      checkTime(Number(time)*1000,f.time?.cite,'unix_seconds_field',p.maxAgeSeconds,'STALE_PRICE');
      for (const observation of [f.price,f.spot])
        checkTime(utcMillis(observation.cite.fetched_at_utc),observation.cite,'fetched_at_utc',p.maxAgeSeconds,'STALE_PRICE');
      if (dec === undefined) throw Error('MISSING_DECIMALS');
      if (liq === undefined || cmp(liq,p.minLiquidityUsd)<0) block('LOW_LIQUIDITY');
      else if (cmp(liq,(2n*BigInt(p.minLiquidityUsd)).toString()) < 0) warning = true;
      if (f.liquidity) checkTime(utcMillis(f.liquidity.cite.fetched_at_utc),f.liquidity.cite,'fetched_at_utc',p.maxAgeSeconds,'STALE_LIQUIDITY');
      const oracle = deviation(expectedOutput('1',price,spot,0,0),'1');
      if (oracle[0] > BigInt(p.maxDeviationBps)*oracle[1]) block('REFERENCE_DISAGREEMENT');
      const declared = m === quote.inputMint ? quote.inputDecimals : quote.outputDecimals;
      if (declared !== undefined && (!Number.isInteger(declared) || String(declared)!==dec)) block('DECIMALS_MISMATCH');
      return {price,dec,a};
    });
    if (quote.poolAddress) {
      if (ctx.mode==='live') refs.push(e.cite('route:'+quote.poolAddress));
      const byTime=new Map();
      for (const {key,root,at,reserve} of routeObservations(ctx,e,quote)) {
        const citation=e.cite(key,root+'/attributes/reserve_in_usd');
        refs.push(citation,e.cite(key,root+'/attributes/address'),...['base','quote'].map(s=>e.cite(key,root+'/relationships/'+s+'_token/data/id')));
        if (reserve==null || cmp(reserve,p.minLiquidityUsd)<0) block('LOW_ROUTE_LIQUIDITY');
        else if (cmp(reserve,(2n*BigInt(p.minLiquidityUsd)).toString())<0) warning=true;
        if (reserve!=null && byTime.has(at) && cmp(reserve,byTime.get(at))!==0) block('CONFLICTING_ROUTE_RESERVES');
        if (reserve!=null) byTime.set(at,reserve);
        checkTime(at,citation,'fetched_at_utc',p.maxAgeSeconds,'STALE_LIQUIDITY');
      }
    }
    const reference=expectedOutput(quote.inAmount,legs[0].price,legs[1].price,legs[0].dec,legs[1].dec);
    const pair = deviation(reference,quote.outAmount);
    gap=rounded(pair); exact={numerator:String(pair[0]),denominator:String(pair[1])};
    derivations.push({metric:'absolute_deviation_bps',expression:'10000 * abs(output_usd - input_usd) / input_usd',exact,
      operands:[e.cite('request','/inAmount'),e.cite('request','/outAmount'),...legs.flatMap(l=>{
        const f=market(e,l.a);return [f.price.cite,f.decimals.cite];
      })].map(c=>c.citation_id)});
    if (pair[0] > BigInt(p.maxDeviationBps)*pair[1]) block('DEVIATION_EXCEEDED');
    if(quote.expectedOutAmount!==undefined) {
      const quoted=deviation(reference,quote.expectedOutAmount);
      const operands=[...derivations[0].operands];
      operands[1]=e.cite('request','/expectedOutAmount').citation_id;
      derivations.push({metric:'router_expected_deviation_bps',expression:derivations[0].expression,
        displayed_bps:rounded(quoted),exact:{numerator:String(quoted[0]),denominator:String(quoted[1])},operands});
      if(quoted[0]>BigInt(p.maxDeviationBps)*quoted[1]) block('ROUTER_QUOTE_DEVIATION_EXCEEDED');
    }
  } catch (err) {
    block(/^[A-Z_]+$/.test(err.message)?err.message:'INVALID_MARKET_EVIDENCE');
  }
  const decision=reasons.length?'BLOCK':warning?'WARN':'ALLOW';
  if (!reasons.length) reasons.push(warning?'LIMITED_LIQUIDITY_BUFFER':'WITHIN_POLICY');
  const until = decision==='BLOCK' || validUntil===null ? null : new Date(validUntil).toISOString();
  const validity={valid_until_utc:until,clocks,policy_citation:e.cite('policy','/maxAgeSeconds')?.citation_id??null};
  await e.local('validity',validity,when,'guard-validity'); refs.push(e.cite('validity','/valid_until_utc'));
  const assets = ctx.assets.filter(a=>a.mint===quote?.inputMint || a.mint===quote?.outputMint)
    .map(a=>({mint:a.mint,coin_id:a.coin_id??null,pool:a.pool??null}));
  return {decision,reasons,mode:ctx.mode,as_of_utc:when,valid_until_utc:until,deviation_bps:gap,exact,derivations,
    ...(ctx.mode==='live'?{reference_assets:assets}:{}),
    evidence_ids:refs.filter(Boolean).map(c=>c.citation_id).filter((v,i,a)=>a.indexOf(v)===i),
    source_index:indexCitations(refs),...liveBodies(ctx,indexCitations(refs)),local_evidence:Object.fromEntries([...e.records].filter(([,r])=>r.kind!=='market').map(([k,r])=>[k,r.raw])),
    attribution};
}
