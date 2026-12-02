import {openFreeze,attribution,pointer,digest,parseExact} from '../core/evidence.mjs';
import {snapshotPublicKey} from '../core/trust.mjs';
import {dispatcher,rpcResult} from '../core/tools.mjs';
import {market} from '../core/market.mjs';
import {scenario,scenarioList} from '../core/scenarios.mjs';
import {briefSections} from '../core/brief.mjs';
import {toCsv} from '../core/export.mjs';

const $=id=>document.getElementById(id);
function el(tag,cls,content){const n=document.createElement(tag);if(cls)n.className=cls;if(content!==undefined)n.textContent=content;return n}
function button(label,cls,action){const n=el('button',cls,label);n.type='button';n.addEventListener('click',()=>Promise.resolve(action()).catch(fail));return n}
function add(parent,...items){parent.append(...items);return parent}
function fail(e){$('error').hidden=false;$('error').textContent=e.message;console.error(e)}
const names={guard:'solana_guard_swap_quote',memo:'solana_token_dd_memo',verify:'solana_verify_memo_citations',pools:'solana_screen_new_pools',batch:'solana_compare_quotes_batch'};
const tabs={decision:'Decision',memo:'Diligence memo',trace:'MCP trace',pools:'New pools'};
const reasons={DEVIATION_EXCEEDED:'The quote exceeds the deviation limit.',WITHIN_POLICY:'The quote meets the price, liquidity and freshness checks.',LOW_LIQUIDITY:'The observed pool reserve falls below the floor.',STALE_PRICE:'The price observation has expired.',STALE_QUOTE:'The caller’s quote timestamp has expired.',LIMITED_LIQUIDITY_BUFFER:'The reserve passes the floor with a narrow buffer.'};
let ctx,call,active='wide',tab='decision',serial=0,latest,toolArgs,memo,verification,subject,screenResult,batch,revision=0;
const calls=[];
async function invoke(name,args){
  const id=++serial,request={jsonrpc:'2.0',id,method:'tools/call',params:{name,arguments:args}};
  const value=await call(name,args);
  calls.unshift({id,name,request,response:rpcResult(id,value)});
  if(calls.length>24)calls.pop();
  return value;
}
function openDialog(title){$('evidenceHeading').textContent=title;$('evidenceBody').replaceChildren();if(!$('evidenceDialog').open)$('evidenceDialog').showModal()}
function field(parent,label,value,cls='val'){add(parent,el('p','sourcekey',label),el('div',cls,String(value)))}
async function inspect(c,local={}) {
  if(!c)return;
  openDialog('Evidence inspector');
  const r=ctx.evidence.records.get(c.record_key);
  const raw=r?.raw??local[c.record_key];
  if(raw===undefined || await digest(raw)!==c.response_sha256)throw Error('Evidence digest mismatch');
  const rawValue=pointer(parseExact(raw),c.raw_json_path),body=$('evidenceBody');
  field(body,'Source type',c.source_kind);field(body,'Raw field value',typeof rawValue==='object'?JSON.stringify(rawValue):rawValue);
  add(body,el('p','sourcekey','Endpoint'));
  if(c.endpoint.startsWith('https://')){
    const link=el('a','',c.endpoint);link.href=c.endpoint;link.target='_blank';link.rel='noopener noreferrer';body.append(link);
  }else body.append(el('div','val',c.endpoint));
  field(body,'Fetched at · UTC',c.fetched_at_utc);field(body,'Raw JSON Pointer',c.raw_json_path || '(document root)');
  field(body,'Verified response SHA-256',c.response_sha256,'hash');
  const d=el('details');add(d,el('summary','', 'Show original response'),el('pre','terminal',raw));body.append(d);
}
function showCalculation(){
  openDialog('Deviation calculation');const body=$('evidenceBody'),d=latest.derivations[0];
  if(!d){body.append(el('p','note','The guard stopped before a cross-rate could be computed.'));return}
  field(body,'Formula',d.expression);field(body,'Exact basis-point fraction',d.exact.numerator+' / '+d.exact.denominator);
  for(const id of d.operands) {const c=latest.source_index[id];const row=el('p','note');row.append(button(c.record_key+' · '+c.raw_json_path,'factlink',()=>inspect(c,latest.local_evidence)));body.append(row)}
}
function downloads(value,base){
  const controls=el('div','controls');
  for(const fmt of ['json','csv']){
    controls.append(button('Export '+fmt.toUpperCase(),'btn',()=>{
      const blob=new Blob([fmt==='json'?JSON.stringify(value,null,2):toCsv(value)],{type:fmt==='json'?'application/json':'text/csv;charset=utf-8'});
      const url=URL.createObjectURL(blob),a=el('a');a.href=url;a.download='quoteguard-'+base+'.'+fmt;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }));
  }return controls;
}
function header(kicker,title,right){
  const h=el('div','panelhead'),d=el('div');add(d,el('p','kicker',kicker),el('h2','',title));h.append(d);if(right)h.append(right);return h;
}
function traceLine(name){const c=calls.find(v=>v.name===name);if(!c)return el('div');
  const b=el('div','tracepreview');add(b,el('b','', 'LOCAL MCP REPLAY'),el('code','','tools/call → '+c.name+' · request '+c.id));return b}
function controls(){
  $('scenarios').replaceChildren(...scenarioList.map(s=>{
    const b=button('','scenario',()=>choose(s.id));b.dataset.scenario=s.id;b.setAttribute('aria-pressed',String(s.id===active));
    const icon=el('span','sg',s.symbol);icon.setAttribute('aria-hidden','true');
    add(b,icon,add(el('span'),el('b','',s.title),el('small','',s.detail)));return b;
  }));
  $('tabs').replaceChildren(...Object.entries(tabs).map(([key,label])=>{const b=button(label,'',()=>select(key));
    b.dataset.tab=key;b.setAttribute('aria-pressed',String(tab===key));return b;}));
}
function metric(label,value,unit,action){
  const m=el('div','metric');const n=action?button(value,'plainlink amount',action):el('span','amount',value);
  return add(m,el('p','metrichead',label),n,el('span','unit',unit));
}
function decisionView(p){
  const a=ctx.assets.find(s=>s.mint===toolArgs.quote.inputMint), f=market(ctx.evidence,a);
  p.append(header('Guard result',scenarioList.find(s=>s.id===active).title,el('span','pair',a.symbol+' → USDC')));
  const r=el('div','result');r.dataset.state=latest.decision;
  add(r,add(el('div','statusline'),el('strong','verdict',latest.decision),el('p','reason',latest.reasons.map(v=>reasons[v]||v).join(' '))));
  const policy=JSON.parse(latest.local_evidence.policy), gap=Number(latest.deviation_bps||0),end=Math.max(600,Math.ceil(gap/100)*100);
  const trackbox=el('div','trackbox'), track=el('div','track');track.dataset.state=latest.decision;
  const fill=el('div','fill');fill.style.width=Math.min(100,gap/end*100)+'%';const tick=el('div','tick');tick.style.left=(policy.maxDeviationBps/end*100)+'%';
  add(track,fill,tick);add(trackbox,track,add(el('div','legend'),el('span','','0 bps'),el('span','','Policy marker · '+policy.maxDeviationBps+' bps'),el('span','',end+' bps')));r.append(trackbox);p.append(r);
  const policyC=Object.values(latest.source_index).find(c=>c.record_key==='policy'&&c.raw_json_path==='/maxDeviationBps');
  const metrics=el('div','metrics');add(metrics,metric('Absolute deviation',latest.deviation_bps??'—','bps',showCalculation),
    metric('Policy ceiling',String(policy.maxDeviationBps),'bps',()=>inspect(policyC,latest.local_evidence)),
    metric('Input decimals',f.decimals.value,'places',()=>inspect(f.decimals.cite)));p.append(metrics);
  p.append(el('p','note','Quote amounts are generated test inputs. Market prices and pool reserves come from the signed capture.'));
  const row=el('div','actionbar');add(row,button('Inspect pool reserve','btn primary',()=>inspect(f.liquidity.cite)),downloads(latest,'decision'));p.append(row,traceLine(names.guard));
}
async function loadMemo(query){
  const id=++revision;const result=await invoke(names.memo,{token:query});
  const check=await invoke(names.verify,{memo:result});
  if(id!==revision)return;memo=result;verification=check;subject=result.subject;render();
}
async function tamper(){
  const altered=structuredClone(memo), row=altered.claims.find(c=>c.key==='reserve');
  const changed=row.value.replace(/\d(?=[^\d]*$)/,s=>String((Number(s)+1)%10));
  altered.text=altered.text.split('\n').map(line=>line.startsWith(row.label+' — ')?line.replace('['+row.value+']','['+changed+']'):line).join('\n');
  altered.brief=altered.brief.replace('['+row.value+']','['+changed+']');
  verification=await invoke(names.verify,{memo:altered});memo=altered;render();
}
function memoView(p){
  const selectBox=el('select');selectBox.id='asset';selectBox.setAttribute('aria-label','Memo token');
  for(const a of ctx.assets){const o=el('option','',a.symbol);o.value=a.mint;o.selected=a.mint===subject;selectBox.append(o)}
  selectBox.onchange=()=>loadMemo(selectBox.value).catch(fail);
  p.append(header('Citation-backed research','Token diligence',selectBox));
  const v=el('div','verifybar'+(verification.valid?'':' bad'));v.id='verifyStatus';
  const outcome=verification.errors[0];
  add(v,el('b','',verification.valid?'Verified · '+verification.checked+' cited fields · '+memo.coverage+' coverage':'Verification failed · '+outcome.code),
    el('p','note',verification.valid?'Select any observed value to inspect its original response.':outcome.claim+' · expected '+outcome.expected+' · found '+outcome.actual));
  v.append(button(verification.valid?'Tamper with one digit':'Restore verified memo','btn',verification.valid?tamper:()=>loadMemo(subject)));p.append(v);
  const prose=el('div','brief');
  for(const parts of briefSections(memo.claims)){
    const line=el('p');
    for(const part of parts){
      if(typeof part==='string'){line.append(document.createTextNode(part));continue}
      const c=memo.claims.find(x=>x.key===part.key);
      const shown=memo.brief.match(new RegExp('\\[([^\\]]*)\\]\\('+c.citation_id.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\)'))?.[1]??c.value;
      line.append(button(shown,'factlink',()=>inspect(memo.source_index[c.citation_id])));
    }prose.append(line);
  }p.append(prose);
  const grid=el('div','claims');
  for(const [i,c] of memo.claims.entries()){
    const row=el('div','claim');row.dataset.claim=c.key;row.append(el('span','',c.label));
    if(c.value===null)row.append(el('span','unavailable','Unavailable in this capture'));
    else {
      const shown=memo.text.split('\n')[i].match(/ — \[([^\]]*)\]/)?.[1]??c.value;
      row.append(button(shown+(c.unit?' '+c.unit:''),'factlink',()=>inspect(memo.source_index[c.citation_id])));
    }
    grid.append(row);
  }
  p.append(grid,add(el('div','actionbar'),downloads(memo,'memo')),traceLine(names.verify));
}
function traceView(p){
  const selector=el('select');selector.setAttribute('aria-label','Recorded MCP call');
  for(const c of calls){const o=el('option','','#'+c.id+' '+c.name.replace('solana_',''));o.value=String(c.id);selector.append(o)}
  p.append(header('JSON-RPC · in-process replay','Tool messages',selector));
  const req=el('pre','terminal'),res=el('pre','terminal'),summary=el('p','note'),action=el('div','actionbar');
  function show(){const c=calls.find(v=>String(v.id)===selector.value);req.textContent=JSON.stringify(c.request,null,2);res.textContent=JSON.stringify(c.response,null,2);
    summary.textContent='Request and response from the shared tool dispatcher. The CLI integration suite exercises the stdio transport.';
    action.replaceChildren(downloads({request:c.request,response:c.response},'rpc'))}
  selector.onchange=show;show();
  p.append(summary,el('p','mini','Request'),req,el('p','mini','Response'),res,action);
}
function poolsView(p){
  p.append(header('Solana discovery','New pool screen',el('span','pair','Frozen feed')));
  p.append(el('p','note','Thin reserves are excluded. Unconfirmed authority stays visible for follow-up.'));
  for(const row of screenResult.pools){
    const c=screenResult.source_index[row.evidence_ids.find(id=>id.endsWith('/reserve_in_usd'))];
    const div=el('div','poolrow');add(div,el('strong','',row.name),el('span','tag',row.status),button(row.reserve_usd+' USD','factlink',()=>inspect(c)));p.append(div);
    if(row.reasons.length)p.append(el('p','note poolreasons',row.reasons.map(r=>r.toLowerCase().replaceAll('_',' ')).join(' · ')));
  }
  p.append(add(el('div','actionbar'),button('Compare all quote scenarios','btn primary',compare),downloads(screenResult,'pools')));
  if(batch) p.append(el('pre','terminal',batch.results.map((r,i)=>scenarioList[i].title+'  '+r.decision+'  '+r.reasons.join(', ')).join('\n')));
  p.append(traceLine(batch?names.batch:names.pools));
}
async function compare(){
  const presets=scenarioList.map(s=>scenario(ctx,s.id));
  batch=await invoke(names.batch,{quotes:presets.map(s=>s.quote),policies:presets.map(s=>s.policy)});render();
}
function render(){controls();const panel=$('panel');panel.replaceChildren();
  if(tab==='decision')decisionView(panel);else if(tab==='memo'&&memo)memoView(panel);else if(tab==='trace')traceView(panel);else if(tab==='pools'&&screenResult)poolsView(panel);
  document.body.dataset.ready='true';
}
async function choose(id){
  const ticket=++revision,args=scenario(ctx,id), result=await invoke(names.guard,args);
  if(ticket!==revision)return;active=id;tab='decision';toolArgs=args;latest=result;render();
}
async function select(key){
  tab=key;
  if(key==='memo'&&!memo)return loadMemo(subject??ctx.assets.find(a=>a.symbol==='BONK').mint);
  if(key==='pools'&&!screenResult)screenResult=await invoke(names.pools,{limit:6,minLiquidityUsd:'10000'});
  render();
}
async function start(){
  ctx=await openFreeze(__CAPTURE__,__SEAL__,snapshotPublicKey);call=dispatcher({snapshot:ctx});
  $('capture').textContent=ctx.captured_at_utc.replace('T',' ').slice(0,19);
  $('fingerprint').textContent='Ed25519 · '+ctx.id.slice(0,16);
  $('closeDialog').onclick=()=>$('evidenceDialog').close();
  await choose('wide');
}
start().catch(fail);
