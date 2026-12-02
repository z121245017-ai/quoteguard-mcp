import {describe,it,expect,vi} from 'vitest';
import {guard} from '../core/guard.mjs';
import {decimal,rounded,expectedOutput,atom} from '../core/math.mjs';
import {parseExact} from '../core/evidence.mjs';
import {fixture,quote,at,testPool,marketFetch} from './fixtures.mjs';
import {dispatcher} from '../core/tools.mjs';
import {liveProvider} from '../core/live.mjs';
import {createQuoteGuardMiddleware,fromJupiterExactIn} from '../sdk/index.mjs';

describe('exact pre-swap arithmetic',()=>{
  it.each([['1000000','ALLOW','0'],['985000','ALLOW','150'],['984900','BLOCK','151'],['984999','BLOCK','150.01'],['1015000','ALLOW','150'],['1015001','BLOCK','150.01']])('checks %s atomic units without rounding the threshold',async(outAmount,want,bps)=>{
    const r=await guard(await fixture(),{...quote,outAmount});expect(r.decision).toBe(want);expect(r.deviation_bps).toBe(bps);
    for(const id of r.evidence_ids)expect(r.source_index[id]).toHaveProperty('raw_json_path');
    expect(r.derivations[0].operands).toHaveLength(6);
  });
  it.each(['0','-1','NaN','Infinity','0.5','1e8','18446744073709551616',null,0,1])('rejects invalid base units %j on either leg',async(value)=>{
    const ctx=await fixture();
    for(const field of ['inAmount','outAmount'])expect((await guard(ctx,{...quote,[field]:value})).reasons).toContain('INVALID_AMOUNT');
  });
  it('preserves a single atom above the JS safe-integer range',async()=>{
    const ctx=await fixture({inputDecimals:9,outputDecimals:9});
    const r=await guard(ctx,{...quote,inAmount:'18446744073709551615',outAmount:'18446744073709551614'},{maxDeviationBps:0});
    expect(r.decision).toBe('BLOCK');expect(r.deviation_bps).toBe('0');expect(BigInt(r.exact.numerator)).toBeGreaterThan(0n);
  });
  it('keeps raw JSON decimal lexemes and handles tiny prices and 6/9 reversals',async()=>{
    expect(parseExact('{"v":0.0000000000000000001234500}').v).toBe('0.0000000000000000001234500');
    expect(expectedOutput('1000000','1e-27','1e-30',6,9)[0]/expectedOutput('1000000','1e-27','1e-30',6,9)[1]).toBe(1000000000000n);
    const r=await guard(await fixture(),{...quote,inputDecimals:6});expect(r.reasons).toContain('DECIMALS_MISMATCH');
    expect(()=>decimal('1e-999')).toThrow();expect(()=>atom('0001')).toThrow();expect(rounded([1n,3n])).toBe('0.3333');
  });
  it.each([{missing:true},{price:'NaN'},{price:'0'},{price:'-0.1'},{outputPrice:'0'},{seconds:301},{seconds:-1},{poolAge:301}])('fails closed on unusable evidence %j',async opt=>{
    const r=await guard(await fixture(opt),quote);expect(r.decision).toBe('BLOCK');expect(r.evidence_ids.length).toBeGreaterThan(2);
  });
  it('checks both the router projection and the supplied minimum output',async()=>{
    const ctx=await fixture();
    const good=await guard(ctx,{...quote,outAmount:'985000',expectedOutAmount:'1015000'});
    expect(good.decision).toBe('ALLOW');expect(good.derivations[1].displayed_bps).toBe('150');
    const rich=await guard(ctx,{...quote,expectedOutAmount:'1050000'});
    expect(rich.reasons).toContain('ROUTER_QUOTE_DEVIATION_EXCEEDED');expect(rich.derivations[1].operands[1]).toMatch(/#\/expectedOutAmount$/);
    expect((await guard(ctx,{...quote,expectedOutAmount:'999999'})).reasons).toContain('INVALID_OUTPUT_FLOOR');
  });
  it('enforces independent clocks, direct route binding and reserve buffers',async()=>{
    const ctx=await fixture(), old={...quote,quotedAt:'2026-12-01T23:54:59Z'};
    expect((await guard(ctx,old)).reasons).toContain('STALE_QUOTE');
    expect((await guard(ctx,{...quote,quotedAt:'not a time'})).reasons).toContain('INVALID_QUOTE_TIME');
    expect((await guard(ctx,{...quote,poolAddress:quote.outputMint})).reasons).toContain('UNVERIFIED_ROUTE_POOL');
    expect((await guard(ctx,{...quote,poolAddress:quote.inputMint})).decision).toBe('ALLOW');
    expect((await guard(await fixture({reserve:'9999'}),quote)).reasons).toContain('LOW_LIQUIDITY');
    expect((await guard(await fixture({reserve:'11000'}),quote)).decision).toBe('WARN');
    expect((await guard(ctx,quote,{maxAgeSeconds:-1})).reasons).toContain('INVALID_POLICY');
  });
});
describe('execution middleware',()=>{
  const route={...quote,poolAddress:testPool};
  const service=async(options={})=>{
    const {assets}=await fixture();
    return dispatcher({loadLive:liveProvider(assets,{fetchImpl:marketFetch(options),now:()=>at,minIntervalMs:0})});
  };
  it('has no eager reads and rejects snapshot, warning, block and an unauthenticated bare ALLOW',async()=>{
    let hits=0, mode='snapshot',decision='ALLOW';
    const g=createQuoteGuardMiddleware({callTool:async()=>{hits++;return {mode,decision,as_of_utc:new Date().toISOString(),reasons:[]}}});
    expect(hits).toBe(0);await expect(g.assertAllowed(route)).rejects.toThrow('REPLAY_ONLY');mode='live';
    for(const d of ['WARN','BLOCK']){
      decision=d;await expect(g.assertAllowed(route)).rejects.toMatchObject({code:'EXECUTION_NOT_ALLOWED',result:{decision:d}});
    }
    decision='ALLOW';await expect(g.assertAllowed(route)).rejects.toThrow('UNVERIFIED_RECEIPT');
    await expect(g.assertAllowed(quote)).rejects.toThrow('direct pool');
  });
  it('recalculates the raw receipt and rechecks the earliest expiry after the transport returns',async()=>{
    const callTool=await service({lag:299}),g=createQuoteGuardMiddleware({callTool});
    const clock=vi.spyOn(Date,'now');
    try {
      clock.mockReturnValue(Date.parse(at)+1000);
      const r=await g.assertAllowed(route);
      expect(r.valid_until_utc).toBe('2026-12-02T00:00:01.000Z');
      const expiry=JSON.parse(r.local_evidence.validity);
      expect(expiry.clocks.every(c=>r.source_index[c.citation_id])).toBe(true);
      clock.mockReturnValue(Date.parse(at)+1001);
      await expect(g.assertAllowed(route)).rejects.toThrow('EXPIRED_DECISION');
      clock.mockReturnValue(Date.parse(at));
      const wrong=createQuoteGuardMiddleware({callTool:async()=>r});
      for(const q of [{...route,outAmount:'999999'},{...route,quotedAt:'2026-12-01T23:53:00Z'},{...route,poolAddress:route.outputMint}])
        await expect(wrong.assertAllowed(q)).rejects.toThrow('UNVERIFIED_RECEIPT');
      await expect(createQuoteGuardMiddleware({policy:{maxDeviationBps:1},callTool:async()=>r}).assertAllowed(route)).rejects.toThrow('UNVERIFIED_RECEIPT');
      const changed=structuredClone(route);
      await expect(createQuoteGuardMiddleware({callTool:async()=>{changed.inAmount='10';return r}}).assertAllowed(changed)).rejects.toThrow('QUOTE_CHANGED');
      const damaged=structuredClone(r);damaged.raw_responses.simple+=' ';
      await expect(createQuoteGuardMiddleware({callTool:async()=>damaged}).assertAllowed(route)).rejects.toThrow('UNVERIFIED_RECEIPT');
    } finally {clock.mockRestore()}
  });
  const hop={ammKey:testPool,inputMint:quote.inputMint,outputMint:quote.outputMint,inAmount:quote.inAmount,outAmount:quote.outAmount};
  const j={...quote,swapMode:'ExactIn',slippageBps:151,otherAmountThreshold:'984900',routePlan:[{percent:100,swapInfo:hop}]};
  it('binds a full single Jupiter V1 hop, including amounts, mints, allocation and slippage',()=>{
    for(const share of [{percent:100},{bps:10000},{percent:100,bps:10000}])
      expect(fromJupiterExactIn({...j,routePlan:[{...share,swapInfo:hop}]},at)).toMatchObject({outAmount:'984900',expectedOutAmount:'1000000',poolAddress:testPool});
    const changes=[{swapMode:'ExactOut'},{routePlan:[]},{routePlan:[...j.routePlan,...j.routePlan]},{otherAmountThreshold:'999999'},
      {slippageBps:-1},{slippageBps:2.5},{inAmount:'0'},{routePlan:[{percent:50,swapInfo:hop}]},{routePlan:[{percent:100,bps:5010,swapInfo:hop}]},
      ...[{inputMint:quote.outputMint},{outputMint:quote.inputMint},{inAmount:'2'},{outAmount:'2'},{ammKey:'!'}].map(p=>({routePlan:[{bps:10000,swapInfo:{...hop,...p}}]}))];
    for(const changed of changes)expect(()=>fromJupiterExactIn({...j,...changed},at)).toThrow();
    expect(()=>fromJupiterExactIn(j,'2026-02-30T00:00:00Z')).toThrow('INVALID_QUOTE_TIME');
  });
  it('guards the conservative atomic floor when Jupiter rounded its threshold up one atom',()=>{
    const q={...j,outAmount:'1000001',otherAmountThreshold:'999901',slippageBps:1,
      routePlan:[{percent:100,swapInfo:{...hop,outAmount:'1000001'}}]};
    expect(fromJupiterExactIn(q,at).outAmount).toBe('999900');
  });
});

it('uses the most recent bound reserve on replay and rejects contradictory ties',async()=>{
  const ctx=await fixture(),route={...quote,poolAddress:quote.inputMint};
  const key='pools:'+quote.outputMint,rec=ctx.evidence.records.get(key);
  const raw=JSON.parse(rec.raw);raw.data[0].attributes.reserve_in_usd='4';
  const alter=time=>ctx.evidence.add(key,{endpoint:rec.endpoint,raw:JSON.stringify(raw),fetched_at_utc:time},rec.kind);
  await alter(at);
  const tied=await guard(ctx,route);expect(tied.reasons).toContain('CONFLICTING_ROUTE_RESERVES');
  expect(tied.reasons).toContain('LOW_ROUTE_LIQUIDITY');
  // Take one former token-list observation out of the reference leg while retaining the route sample.
  ctx.assets[1].pool=quote.outputMint;
  const second=structuredClone(raw.data[0]);second.attributes.address=quote.outputMint;second.attributes.reserve_in_usd='100000';raw.data.push(second);
  await alter('2026-12-01T23:59:59Z');
  expect((await guard(ctx,route)).decision).toBe('ALLOW');
  const first=ctx.evidence.records.get('pools:'+quote.inputMint);
  await ctx.evidence.add('pools:'+quote.inputMint,{endpoint:first.endpoint,raw:first.raw,fetched_at_utc:'2026-12-01T23:59:58Z'},first.kind);
  expect((await guard(ctx,route)).reasons).toContain('LOW_ROUTE_LIQUIDITY');
});
