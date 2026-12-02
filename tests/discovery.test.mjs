import {it,expect} from 'vitest';
import {liveProvider} from '../core/live.mjs';
import {makeMemo} from '../core/research.mjs';
import {verifyMemo} from '../core/verifier.mjs';
import {loadSnapshot} from '../core/snapshot-node.mjs';
import {SOL,USDC} from '../core/market.mjs';
it('discovers an exact new ticker, rejects collisions and unknown spellings',async()=>{
  const tokens=[SOL,USDC].map(address=>({id:'solana_'+address,type:'token',attributes:{address,symbol:'NEW'}}));
  for(const [included,want] of [[[tokens[0]],'ok'],[tokens,'Ambiguous'],[[],'No exact']]){
    const fn=async url=>url.includes('/search/pools')?Response.json({included}):new Response('{}',{status:429});
    const load=liveProvider([],{fetchImpl:fn,minIntervalMs:0});
    if(want==='ok'){const c=await load('memo',['NEW']);expect(c.assets[0].mint).toBe(SOL);const m=makeMemo(c,'NEW');expect(m.coverage).toBe('unavailable');expect((await verifyMemo(c,m)).valid).toBe(false)}
    else await expect(load('memo',['NEW'])).rejects.toThrow(want);
  }
});
it('checks archived live bodies and partial coverage independently of the caller',async()=>{
  const s=await loadSnapshot(),live={...s,mode:'live'},m=makeMemo(live,'BONK');
  expect(m.coverage).toBe('partial');expect(Object.keys(m.raw_responses).length).toBeGreaterThan(5);
  const k=Object.keys(m.raw_responses)[0];m.raw_responses[k]+=' ';
  expect((await verifyMemo(live,m)).errors).toContainEqual({code:'UNTRUSTED_LIVE_BODIES'});
  m.coverage='complete';expect((await verifyMemo(live,m)).errors).toContainEqual({code:'COVERAGE_MISMATCH'});
});
