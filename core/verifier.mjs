import {memoEvidence,memoLine,memoCoverage,acquisitionReceipts} from './research.mjs';
import {renderBrief} from './brief.mjs';
import {digest,pointer,parseExact,attribution,liveBodies} from './evidence.mjs';

function stable(x) {
  if (Array.isArray(x)) return x.map(stable);
  if (x && typeof x==='object') return Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])]));
  return x;
}
function same(a,b) {return JSON.stringify(stable(a))===JSON.stringify(stable(b))}
export async function verifyMemo(ctx,memo) {
  const errors=[];
  if (!memo || memo.context_id!==ctx.id || memo.format!=='quoteguard.memo.v1' ||
      memo.mode!==ctx.mode || !ctx.assets.some(a=>a.mint===memo.subject)) return {valid:false,checked:0,errors:[{code:'UNTRUSTED_MEMO_CONTEXT'}]};
  const isObject=x=>x!==null && typeof x==='object' && !Array.isArray(x);
  if (!Array.isArray(memo.claims) || !memo.claims.every(isObject) || !isObject(memo.source_index) ||
      !Array.isArray(memo.acquisition_errors) || typeof memo.text!=='string' || typeof memo.brief!=='string')
    return {valid:false,checked:0,errors:[{code:'INVALID_MEMO_STRUCTURE'}]};
  const {claims,source_index}=memoEvidence(ctx,memo.subject);
  const lines=typeof memo.text==='string'?memo.text.split('\n'):[];
  const checkedRecords=new Map();
  for (const [i,required] of claims.entries()) {
    const actual=memo.claims?.[i], at={claim:required.key,line:i+1};
    if (!same(required,actual)) errors.push({...at,code:'CLAIM_MISMATCH',expected:required.value,actual:actual?.value??null});
    const expectedLine=memoLine(required);
    if (lines[i]!==expectedLine) {
      const display=lines[i]?.match(/ — \[([^\]]*)\]/)?.[1];
      errors.push({...at,code:'MEMO_TEXT_MISMATCH',expected:required.value,actual:display??lines[i]??null});
    }
    if (!required.citation_id) continue;
    for (const id of new Set([required.citation_id,...required.related_ids])) {
      const trusted=source_index[id], submitted=memo.source_index?.[id];
      if (!same(trusted,submitted)) {errors.push({...at,code:'CITATION_MISMATCH',citation_id:id});continue}
      let raw=checkedRecords.get(trusted.record_key);
      if (!raw) {
        const r=ctx.evidence.records.get(trusted.record_key);
        if (await digest(r.raw)!==trusted.response_sha256) {errors.push({...at,code:'RESPONSE_DIGEST_MISMATCH'});continue}
        raw=parseExact(r.raw); checkedRecords.set(trusted.record_key,raw);
      }
      const value=pointer(raw,trusted.raw_json_path);
      if (value===undefined || (id===required.citation_id && String(value)!==required.value))
        errors.push({...at,code:'RAW_VALUE_MISMATCH',citation_id:id});
    }
  }
  if (!claims.some(c=>c.value!==null)) errors.push({code:'NO_VERIFIABLE_CLAIMS'});
  if (lines.length!==claims.length || memo.claims?.length!==claims.length) errors.push({code:'UNBOUND_OR_MISSING_CONTENT',line:Math.min(lines.length,claims.length)+1});
  if (!same(Object.keys(source_index).sort(),Object.keys(memo.source_index || {}).sort())) errors.push({code:'UNBOUND_SOURCE_INDEX'});
  const expectedBrief=renderBrief(claims).split('\n'),submittedBrief=typeof memo.brief==='string'?memo.brief.split('\n'):[];
  for (let i=0;i<Math.max(expectedBrief.length,submittedBrief.length);i++) {
    if (expectedBrief[i]===submittedBrief[i]) continue;
    const expected=expectedBrief[i]??'', actual=submittedBrief[i]??'';
    let offset=0;
    while (offset<Math.min(expected.length,actual.length) && expected[offset]===actual[offset]) offset++;
    const spans=[...expected.matchAll(/\[([^\]]*)\]\((qg:[^)]*)\)/g)];
    const span=spans.find(m=>offset>=m.index && offset<m.index+m[0].length);
    const claim=span && claims.find(c=>c.citation_id===span[2]);
    errors.push({code:'BRIEF_MISMATCH',sentence:i+1,column:offset+1,...(claim?{claim:claim.key,citation_id:claim.citation_id}:{}),
      expected:expected.slice(Math.max(0,offset-8),offset+12),actual:actual.slice(Math.max(0,offset-8),offset+12)});
  }
  if(memo.coverage!==memoCoverage(claims) || !same(memo.acquisition_errors,acquisitionReceipts(ctx))) errors.push({code:'COVERAGE_MISMATCH'});
  const allowed=['format','subject','context_id','mode','claims','text','brief','coverage','acquisition_errors','source_index','attribution'];
  if(ctx.mode==='live'){
    allowed.push('raw_responses');
    if(!same(memo.raw_responses,liveBodies(ctx,source_index).raw_responses))errors.push({code:'UNTRUSTED_LIVE_BODIES'});
  }
  if (!same(Object.keys(memo).sort(),allowed.sort()) || !same(memo.attribution,attribution)) errors.push({code:'UNBOUND_METADATA'});
  return {valid:errors.length===0,checked:claims.filter(c=>c.value!==null).length,errors};
}
