// Run once for a new release. The collector signing key is generated in memory and discarded.
import {generateKeyPairSync,sign,createHash} from 'node:crypto';
import {readFile,writeFile,access} from 'node:fs/promises';
const data=new URL('../data/',import.meta.url),sealFile=new URL('snapshot.seal.json',data);
const trustFile=new URL('../core/trust.mjs',import.meta.url);
for(const file of [sealFile,trustFile]) if(await access(file).then(()=>true,()=>false)) throw Error('A trust root already exists');
const raw=await readFile(new URL('coingecko_agent_snapshot_20261202.json',data));
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
const jwk=publicKey.export({format:'jwk'}), publicB64=Buffer.from(jwk.x,'base64url').toString('base64');
const seal={algorithm:'Ed25519',sha256:createHash('sha256').update(raw).digest('hex'),signature:sign(null,raw,privateKey).toString('base64')};
await writeFile(trustFile,"// Pinned collector verification key for the December release.\nexport const snapshotPublicKey = '"+publicB64+"';\n",{flag:'wx'});
await writeFile(sealFile,JSON.stringify(seal,null,2)+'\n',{flag:'wx'});
console.log(seal.sha256);
