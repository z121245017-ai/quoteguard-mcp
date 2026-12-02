// Active only in the clean-room replay. Local IPC paths remain available to test workers.
import net from 'node:net';
import {syncBuiltinESMExports} from 'node:module';
const connect=net.Socket.prototype.connect;
net.Socket.prototype.connect=function(...args){
  const first=Array.isArray(args[0])?args[0][0]:args[0];
  if(typeof first==='number'||typeof first==='string' && /^\d+$/.test(first)||first && typeof first==='object' && first.port!==undefined)
    throw Error('Network disabled during archive replay');
  return connect.apply(this,args);
};
globalThis.fetch=async()=>{throw Error('Network disabled during archive replay')};
syncBuiltinESMExports();
