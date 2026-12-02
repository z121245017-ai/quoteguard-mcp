import {cmp} from './math.mjs';

// The brief contains prose and typed references. A number can only enter the brief
// by referring to a claim resolved from the evidence schema.
export function briefSections(claims){
  const by=new Map(claims.map(c=>[c.key,c]));
  const has=k=>by.get(k)?.value!=null, ref=key=>({key});
  const sections=[];
  if(has('old_close')&&has('new_close')){
    const order=cmp(by.get('new_close').value,by.get('old_close').value);
    if(has('old_time')&&has('new_time')&&by.get('old_time').value===by.get('new_time').value)
      sections.push(['The available minute candle closed at ',ref('new_close'),' USD.']);
    else sections.push(['The sampled minute closes ',order>0?'rose from ':order<0?'fell from ':'were unchanged from ',ref('old_close'),' to ',ref('new_close'),' USD.']);
  }else sections.push(['Minute price history is unavailable in this evidence set.']);
  const risk=has('reserve')?['The observed pool held ',ref('reserve'),' USD. ']:['Pool reserve is unavailable. '];
  risk.push(...(has('concentration')?['The top ten holders accounted for ',ref('concentration'),'%.']:['Holder concentration is unavailable.']));
  sections.push(risk);
  const flags=[];
  if(has('mint_authority'))flags.push('Mint authority active: ',ref('mint_authority'),'. ');
  if(has('freeze_authority'))flags.push('Freeze authority active: ',ref('freeze_authority'),'. ');
  if(has('peer')&&has('category')&&has('peer_price'))flags.push('A peer in ',ref('category'),' is ',ref('peer'),' at ',ref('peer_price'),' USD.');
  else flags.push('A priced same-category peer is unavailable.');
  sections.push(flags);return sections;
}
export function renderBrief(claims){
  const by=new Map(claims.map(c=>[c.key,c]));
  return briefSections(claims).map(parts=>parts.map(part=>{
    if(typeof part==='string')return part;
    const c=by.get(part.key);return '['+c.value+']('+c.citation_id+')';
  }).join('')).join('\n');
}
