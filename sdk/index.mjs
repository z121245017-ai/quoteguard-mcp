import {isDeepStrictEqual} from 'node:util';
import {Evidence} from '../core/evidence.mjs';
import {checkQuote,guard,policyFor,utcMillis} from '../core/guard.mjs';
import {atom} from '../core/math.mjs';

export class QuoteGuardStop extends Error {
  constructor(result,code='EXECUTION_NOT_ALLOWED') {
    const reasons=Array.isArray(result?.reasons)?result.reasons:[];
    super('QuoteGuard stopped this swap: '+[code,...reasons].join(', '));
    this.name='QuoteGuardStop';
    this.code=code;
    this.result=result;
  }
}

function stop(reason,result) {
  throw new QuoteGuardStop(result??{decision:'BLOCK',reasons:[reason]},reason);
}

// A custom transport is a trusted observation source. Rebuild its evidence and
// reprice the exact caller input so a stale or mismatched receipt cannot authorize it.
async function verifyReceipt(result,quote,policy) {
  const evidence=new Evidence(), records=new Map();
  for (const c of Object.values(result.source_index)) {
    if (!['market','acquisition-error'].includes(c.source_kind)) continue;
    if (!records.has(c.record_key)) records.set(c.record_key,c);
  }
  for (const [key,c] of records) {
    const origin=new URL(c.endpoint).origin;
    if (!['https://api.coingecko.com','https://api.geckoterminal.com'].includes(origin)) throw Error('UNTRUSTED_SOURCE');
    const raw=c.source_kind==='market'?result.raw_responses[key]:result.local_evidence[key];
    if (typeof raw!=='string') throw Error('MISSING_RAW_RESPONSE');
    await evidence.add(key,{endpoint:c.endpoint,fetched_at_utc:c.fetched_at_utc,raw,response_sha256:c.response_sha256},c.source_kind);
  }
  const replay=await guard({mode:'live',now:()=>result.as_of_utc,evidence,assets:result.reference_assets},quote,policy);
  for (const field of ['decision','reasons','valid_until_utc','exact','deviation_bps','derivations','source_index','local_evidence']) {
    if (!isDeepStrictEqual(result[field],replay[field])) throw Error('RECEIPT_MISMATCH');
  }
}

// Constructing the adapter performs no I/O. The host calls the gate at its signing boundary.
export function createQuoteGuardMiddleware(config={}) {
  const policy=policyFor(config.policy), mode=config.mode??'live', transport=config.callTool;
  let instance;
  async function evaluate(quote) {
    if (transport) return transport('solana_guard_swap_quote',{quote,policy:{...policy}});
    instance??=import('../core/node-service.mjs').then(m=>m.createService(mode));
    return (await instance).call('solana_guard_swap_quote',{quote,policy});
  }
  return {evaluate,async assertAllowed(quote) {
    checkQuote(quote);
    if (!quote.poolAddress) throw new TypeError('Execution requires an identified direct pool');
    const submitted=structuredClone(quote);
    // Keep one private copy even if a custom transport mutates its arguments.
    const result=await evaluate(structuredClone(submitted));
    if (mode!=='live' || result?.mode!=='live') stop('REPLAY_ONLY',result);
    if (result.decision!=='ALLOW') stop('EXECUTION_NOT_ALLOWED',result);
    try {await verifyReceipt(result,submitted,policy)} catch {stop('UNVERIFIED_RECEIPT',result)}
    const now=Date.now(), issued=utcMillis(result.as_of_utc), until=utcMillis(result.valid_until_utc);
    const quoted=utcMillis(submitted.quotedAt);
    if (![issued,until,quoted].every(Number.isFinite) || now<issued || now<quoted || now>until ||
        now-issued>policy.maxAgeSeconds*1000 || now-quoted>policy.maxAgeSeconds*1000) stop('EXPIRED_DECISION',result);
    if (!isDeepStrictEqual(quote,submitted)) stop('QUOTE_CHANGED',result);
    return result;
  }};
}

export function fromJupiterExactIn(q,receivedAt) {
  if (q?.swapMode!=='ExactIn' || !Array.isArray(q.routePlan) || q.routePlan.length!==1)
    throw Error('Execution requires a single Jupiter ExactIn hop');
  const hop=q.routePlan[0], info=hop?.swapInfo;
  if (!info?.ammKey || info.inputMint!==q.inputMint || info.outputMint!==q.outputMint ||
      info.inAmount!==q.inAmount || info.outAmount!==q.outAmount ||
      (hop.percent==null && hop.bps==null) || (hop.percent!=null && hop.percent!==100) ||
      (hop.bps!=null && hop.bps!==10000)) throw Error('Expected a fully allocated direct route matching both quote legs');
  const projection=atom(q.outAmount), advertised=atom(q.otherAmountThreshold);
  if (!Number.isSafeInteger(q.slippageBps) || q.slippageBps<0 || q.slippageBps>10000) throw Error('Invalid Jupiter slippage');
  const afterSlippage=projection*BigInt(10000-q.slippageBps);
  const floor=afterSlippage/10000n, ceil=(afterSlippage+9999n)/10000n;
  if (floor===0n || advertised<floor || advertised>ceil) throw Error('Jupiter threshold disagrees with slippage');
  const quote={inputMint:q.inputMint,outputMint:q.outputMint,inAmount:q.inAmount,outAmount:String(floor),
    expectedOutAmount:q.outAmount,quotedAt:receivedAt,poolAddress:info.ammKey};
  checkQuote(quote);
  return quote;
}
