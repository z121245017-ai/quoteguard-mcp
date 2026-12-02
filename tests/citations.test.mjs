import {beforeAll,it,expect} from 'vitest';
import {readFile} from 'node:fs/promises';
import {loadSnapshot} from '../core/snapshot-node.mjs';
import {openFreeze,pointer,parseExact,digest} from '../core/evidence.mjs';
import {snapshotPublicKey} from '../core/trust.mjs';
import {makeMemo,screen} from '../core/research.mjs';
import {verifyMemo} from '../core/verifier.mjs';
let ctx,memo;
beforeAll(async()=>{ctx=await loadSnapshot();memo=makeMemo(ctx,'BONK')});
it('authenticates every original HTTP body, collection time and signed catalog',async()=>{
  const raw=await readFile(new URL('../data/coingecko_agent_snapshot_20261202.json',import.meta.url),'utf8');
  const seal=JSON.parse(await readFile(new URL('../data/snapshot.seal.json',import.meta.url),'utf8'));
  expect(ctx.assets).toHaveLength(7);expect(ctx.evidence.records.size).toBe(37);
  for(const r of ctx.evidence.records.values()){expect(await digest(r.raw)).toBe(r.response_sha256);expect(r.endpoint).toMatch(/^https:\/\/api\.(coingecko|geckoterminal)\.com\//)}
  await expect(openFreeze(raw+' ',{...seal,sha256:await digest(raw+' ')},snapshotPublicKey)).rejects.toThrow(/signature/);
});
it('verifies every available figure for every covered mint including unknowns',async()=>{
  for(const a of ctx.assets){
    const m=makeMemo(ctx,a.mint),verified=await verifyMemo(ctx,m);
    expect(verified.valid).toBe(true);expect(verified.checked).toBeGreaterThan(8);
    for(const c of m.claims.filter(c=>c.value!==null)){
      const ref=m.source_index[c.citation_id],r=ctx.evidence.records.get(ref.record_key);
      expect(String(pointer(parseExact(r.raw),ref.raw_json_path))).toBe(c.value);expect(r.fetched_at_utc).toBe(ref.fetched_at_utc);
    }
    expect(m.claims.find(c=>c.key==='peer_price').value).not.toBeNull();
  }
});
it('pins each digit in each numeric BONK memo line to its field',async()=>{
  for(const [i,c] of memo.claims.entries()){
    if(c.value===null||!/^[-+]?\d/.test(c.value))continue;
    for(let j=0;j<c.value.length;j++){
      if(!/\d/.test(c.value[j]))continue;
      const lines=memo.text.split('\n'),altered=c.value.slice(0,j)+((Number(c.value[j])+1)%10)+c.value.slice(j+1);
      lines[i]=lines[i].replace('['+c.value+']','['+altered+']');
      const r=await verifyMemo(ctx,{...memo,text:lines.join('\n')});
      expect(r.valid).toBe(false);expect(r.errors).toContainEqual({code:'MEMO_TEXT_MISMATCH',claim:c.key,line:i+1,expected:c.value,actual:altered});
    }
  }
},30000);
it('rejects forged footnotes, semantic swaps, extra prose, dropped or reordered claims and changed units',async()=>{
  const id=memo.claims[1].citation_id;
  const attacks=[m=>m.text+='\nInvented upside 44%',m=>m.claims.pop(),m=>m.claims.reverse(),m=>m.claims[1].unit='BTC',
    m=>m.claims[1].citation_id=m.claims[2].citation_id,m=>m.source_index[id].response_sha256='0'.repeat(64),
    m=>m.source_index[id].raw_json_path='/data',m=>m.source_index[id].endpoint='urn:forged',m=>m.source_index[id].fetched_at_utc='tomorrow',
    m=>m.context_id='detached',m=>m.extra='90%',m=>m.brief+=' Invented 90%.',m=>m.brief=m.brief.replace(/\d/,n=>String((Number(n)+1)%10))];
  for(const fn of attacks){const altered=structuredClone(memo);fn(altered);expect((await verifyMemo(ctx,altered)).valid).toBe(false)}
});
it('excludes unsafe pools, retains raw pointers and reports unavailable data explicitly',()=>{
  const x=screen(ctx,{minLiquidityUsd:'10000',limit:8});expect(x.pools).toHaveLength(8);
  for(const row of x.pools){if(Number(row.reserve_usd)<10000)expect(row.status).toBe('EXCLUDE');expect(row.evidence_ids.every(id=>x.source_index[id])).toBe(true)}
  const thin=makeMemo(ctx,ctx.assets.find(a=>a.discovery_pool).mint);expect(thin.claims.find(v=>v.key==='concentration').value).toBeNull();
});

it('keeps provider unknowns visible and binds a quote-side daily percentage to the subject mint',async()=>{
  expect(memo.claims.find(c=>c.key==='honeypot').value).toBe('unknown');
  expect(memo.coverage).toBe('partial');expect((await verifyMemo(ctx,memo)).valid).toBe(true);
  const usdc=makeMemo(ctx,'USDC'),c=usdc.claims.find(c=>c.key==='day_change');
  expect(c.value).toBe('-0.13869886893989805');
  expect(usdc.source_index[c.citation_id].raw_json_path).toBe('/data/attributes/h24_price_change_percentage/'+usdc.subject);
  const malformed={...memo,claims:{...memo.claims,length:memo.claims.length}};
  expect((await verifyMemo(ctx,malformed)).errors).toEqual([{code:'INVALID_MEMO_STRUCTURE'}]);
  const v=memo.claims.find(c=>c.key==='concentration');
  const brief=memo.brief.replace('['+v.value+']','['+v.value+'1]');
  const issue=(await verifyMemo(ctx,{...memo,brief})).errors.find(e=>e.code==='BRIEF_MISMATCH');
  expect(issue).toMatchObject({claim:'concentration',citation_id:v.citation_id,sentence:2});expect(issue.column).toBeGreaterThan(0);
});
