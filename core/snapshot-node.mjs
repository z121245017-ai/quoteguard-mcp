import {readFile} from 'node:fs/promises';
import {openFreeze} from './evidence.mjs';
import {snapshotPublicKey} from './trust.mjs';
const data=new URL('../data/',import.meta.url);
export async function loadSnapshot(){
  const [raw,seal]=await Promise.all([readFile(new URL('coingecko_agent_snapshot_20261202.json',data),'utf8'),
    readFile(new URL('snapshot.seal.json',data),'utf8')]);
  return openFreeze(raw,JSON.parse(seal),snapshotPublicKey);
}
