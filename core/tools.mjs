import {checkQuote,guard,policyFor} from './guard.mjs';
import {makeMemo,screen,screenPolicy} from './research.mjs';
import {verifyMemo} from './verifier.mjs';
import {attribution} from './evidence.mjs';
const text={type:'string'}, integer={type:'integer'};
const obj=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false});
const quote=obj({inputMint:text,outputMint:text,inAmount:text,outAmount:text,expectedOutAmount:text,quotedAt:text,
  inputDecimals:integer,outputDecimals:integer,poolAddress:text},['inputMint','outputMint','inAmount','outAmount','quotedAt']);
const policy=obj({maxDeviationBps:{type:'integer',minimum:0,maximum:10000},minLiquidityUsd:text,maxAgeSeconds:{type:'integer',minimum:1,maximum:3600}});
const spec=(name,description,inputSchema)=>({name:'solana_'+name,description,inputSchema,
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:true}});
export const tools=[
  spec('guard_swap_quote','Check two Solana mints and integer base-unit amounts against reference prices, reserves and UTC freshness. Optional direct pool binds the quote to that pool.',obj({quote,policy},['quote'])),
  spec('token_dd_memo','Research a ticker or Solana mint. Each observed value has a semantic claim and an exact response pointer.',obj({token:text},['token'])),
  spec('verify_memo_citations','Verify a complete memo against the signed freeze or retained live evidence in this server session.',obj({memo:{type:'object'}},['memo'])),
  spec('screen_new_pools','Triage recent Solana pools by observed reserve. Unknown mint authority is flagged for research.',obj({minLiquidityUsd:text,limit:{type:'integer',minimum:1,maximum:20}})),
  spec('compare_quotes_batch','Evaluate up to sixteen quotes on one observation and clock. Supply a shared policy or one policy per quote.',obj({quotes:{type:'array',items:quote,minItems:1,maxItems:16},policy,policies:{type:'array',items:policy,minItems:1,maxItems:16}},['quotes']))
];
export function dispatcher({snapshot,loadLive}) {
  const contexts=new Map();
  const load=(kind,queries,options)=>loadLive?loadLive(kind,queries,options):snapshot;
  async function guardContext(quotes,policies) {
    const mints=new Set(),pools=new Set();
    for (const [i,q] of quotes.entries()) {
      try {checkQuote(q);policyFor(policies[i])} catch {continue}
      mints.add(q.inputMint);mints.add(q.outputMint);
      if (q.poolAddress) pools.add(q.poolAddress);
    }
    return load('guard',[...mints],{pools:[...pools]});
  }
  return async function call(name,args={}) {
    if(!tools.some(t=>t.name===name)) throw Error('Unknown tool');
    if (!args || typeof args!=='object' || Array.isArray(args)) throw Error('Expected tool arguments');
    const definition=tools.find(t=>t.name===name).inputSchema;
    if(Object.keys(args).some(k=>!Object.hasOwn(definition.properties,k))) throw Error('Unknown tool argument');
    switch(name){
      case 'solana_guard_swap_quote': {
        const ctx=await guardContext([args.quote],[args.policy]);
        return guard(ctx,args.quote,args.policy);
      }
      case 'solana_compare_quotes_batch': {
        if(!Array.isArray(args.quotes)||args.quotes.length<1||args.quotes.length>16) throw Error('Batch requires one to sixteen quotes');
        if (args.policies!==undefined && (args.policy!==undefined || !Array.isArray(args.policies) || args.policies.length!==args.quotes.length))
          throw Error('Provide one shared policy or one policy per quote');
        const policies=args.policies??args.quotes.map(()=>args.policy);
        const ctx=await guardContext(args.quotes,policies),time=ctx.now();
        return {mode:ctx.mode,as_of_utc:time,results:await Promise.all(args.quotes.map((q,i)=>guard({...ctx,now:()=>time},q,policies[i]))),attribution};
      }
      case 'solana_token_dd_memo': {
        const ctx=await load('memo',[args.token]);
        const memo=makeMemo(ctx,args.token);
        if(loadLive) {
          contexts.set(ctx.id,ctx);
          if(contexts.size>16) contexts.delete(contexts.keys().next().value);
        }
        return memo;
      }
      case 'solana_verify_memo_citations': {
        const ctx=loadLive?contexts.get(args.memo?.context_id):snapshot;
        return ctx?verifyMemo(ctx,args.memo):{valid:false,checked:0,errors:[{code:'LIVE_CONTEXT_NOT_RETAINED'}]};
      }
      case 'solana_screen_new_pools': {const options=screenPolicy(args);return screen(await load('screen',[],options),options)}
    }
  };
}
export function rpcResult(id,value) {
  return {jsonrpc:'2.0',id,result:{content:[{type:'text',text:JSON.stringify(value)}],structuredContent:value}};
}
