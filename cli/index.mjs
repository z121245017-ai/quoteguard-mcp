#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {createService} from '../core/node-service.mjs';
import {tools} from '../core/tools.mjs';
import {scenario} from '../core/scenarios.mjs';
import {toCsv} from '../core/export.mjs';
const argv=process.argv.slice(2);
if(!argv.length || argv.includes('--help')) {
  console.log('QuoteGuard • read-only Solana evidence\n  quoteguard [--snapshot|--live] list\n  quoteguard [--snapshot|--live] call TOOL JSON_OR_@FILE [--csv]\n  quoteguard demo wide|tight|thin|stale|buffer [--csv]\n  quoteguard [--snapshot|--live] memo TOKEN [--csv]');
} else {
  try {
    const mode=argv.includes('--live')?'live':'snapshot';
    if(argv.includes('--live') && argv.includes('--snapshot')) throw Error('Choose a single data mode');
    const [cmd,name,input]=argv.filter(x=>!['--live','--snapshot','--csv'].includes(x));
    const {call,snapshot}=await createService(mode);
    let result;
    switch(cmd){
      case 'list':result=tools;break;
      case 'demo':
        if(mode!=='snapshot')throw Error('Demonstrations use the signed replay');
        result=await call('solana_guard_swap_quote',scenario(snapshot,name));break;
      case 'memo':result=await call('solana_token_dd_memo',{token:name});break;
      case 'call': {
        const json=input?.startsWith('@')?await readFile(input.slice(1),'utf8'):input;
        result=await call(name,JSON.parse(json||'{}'));break;
      }
      default:throw Error('Unknown command. Use --help.');
    }
    process.stdout.write(argv.includes('--csv')?toCsv(result):JSON.stringify(result,null,2)+'\n');
  } catch(e){console.error(e.message);process.exitCode=1}
}
