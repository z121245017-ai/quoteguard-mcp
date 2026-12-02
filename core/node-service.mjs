import {loadSnapshot} from './snapshot-node.mjs';
import {liveProvider} from './live.mjs';
import {dispatcher} from './tools.mjs';
export async function createService(mode='snapshot', options={}) {
  if(!['snapshot','live'].includes(mode)) throw Error('Select snapshot or live');
  const snapshot=await loadSnapshot();
  const loadLive=mode==='live'?liveProvider(snapshot.assets,{apiKey:process.env.COINGECKO_API_KEY,...options}):undefined;
  return {call:dispatcher({snapshot,loadLive}),snapshot};
}
