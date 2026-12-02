#!/usr/bin/env node
import {Server} from '@modelcontextprotocol/sdk/server/index.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {CallToolRequestSchema,ListToolsRequestSchema} from '@modelcontextprotocol/sdk/types.js';
import {createService} from '../core/node-service.mjs';
import {tools} from '../core/tools.mjs';
const flags=process.argv.slice(2);
if(flags.length>1 || flags.some(f=>!['--live','--snapshot'].includes(f))) throw Error('Usage: quoteguard-mcp [--snapshot | --live]');
const {call}=await createService(flags.includes('--live')?'live':'snapshot');
const server=new Server({name:'quoteguard-mcp',version:'1.0.0'},{capabilities:{tools:{}}});
server.setRequestHandler(ListToolsRequestSchema,async()=>({tools}));
server.setRequestHandler(CallToolRequestSchema,async req=>{
  try {
    const result=await call(req.params.name,req.params.arguments || {});
    return {content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result};
  } catch(e) {return {isError:true,content:[{type:'text',text:e.message}]}}
});
await server.connect(new StdioServerTransport());
