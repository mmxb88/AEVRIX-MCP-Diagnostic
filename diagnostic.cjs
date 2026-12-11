#!/usr/bin/env node
'use strict';
const LIMITS = Object.freeze({frameBytes:16384,streamBytes:1048576,frames:256,invalid:16,outputBytes:262144});
const modern='2026-07-28', legacy=['2025-11-25','2025-06-18'];
const prefix='io.modelcontextprotocol/';
const identity=Object.freeze({name:'aeverix-mcp-diagnostic',version:'0.0.1-r144.2'});
const instruction='Fictional data only. Never reads a project or loads a native engine.';
const fixture=Object.freeze({synthetic:true,mode:'offline-diagnostic',engineLoaded:false,sample:'fictional-r144',executionAllowed:false});
const isObj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const str=x=>typeof x==='string'&&x.trim().length>0;
const implementation=x=>isObj(x)&&str(x.name)&&str(x.version);
const tool={
  name:'diagnostic_sample',
  description:'Returns a fixed fictional sample and reports that engine execution is not available.',
  inputSchema:{type:'object',properties:{},additionalProperties:false},
  outputSchema:{type:'object',required:Object.keys(fixture),properties:Object.fromEntries(Object.entries(fixture).map(([k,v])=>[k,{const:v}])),additionalProperties:false},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}
};
const cache={cacheScope:'private',ttlMs:0};
let phase='new', incoming=0, frames=0, invalid=0, outgoing=0;
const finish=(result,era)=>era?{...result,resultType:'complete',_meta:{[prefix+'serverInfo']:identity}}:result;
const success=(id,result,era=false)=>({jsonrpc:'2.0',id,result:finish(result,era)});
const failure=(id,code,message,era=false,supported=false)=>{
 const data={...(supported?{supported:[modern,...legacy]}:{}),...(era?{_meta:{[prefix+'serverInfo']:identity}}:{})};
 return {jsonrpc:'2.0',id,error:{code,message,...(Object.keys(data).length?{data}:{})}};
};
const decoder=new TextDecoder('utf-8',{fatal:true});
function handle(line) {
 let r;
 try { r=JSON.parse(decoder.decode(line)); } catch { return failure(null,-32700,'Malformed input'); }
 if(!isObj(r)||r.jsonrpc!=='2.0'||!str(r.method)) return failure(null,-32600,'Invalid request');
 const has=Object.hasOwn(r,'id'),id=r.id;
 if(has&&!(Number.isSafeInteger(id)||(typeof id==='string'&&Buffer.byteLength(id)<=128))) return failure(null,-32600,'Invalid request ID');
 const p=r.params===undefined?{}:r.params;
 if(!has) {
  if(phase==='negotiated'&&r.method==='notifications/initialized'&&isObj(p)) phase='legacy-ready';
  return null;
 }
 if(!isObj(p)) return failure(id,-32602,'Invalid parameters');
 const m=p._meta===undefined?{}:p._meta;
 if(!isObj(m)) return failure(id,-32602,'Invalid metadata');
 const v=m[prefix+'protocolVersion'];
 const contemporary=r.method==='server/discover'||v!==undefined||phase==='modern-ready';
 if(contemporary) {
  if((phase!=='new'&&phase!=='modern-ready')||v!==modern) return failure(id,-32022,'Unsupported protocol version',true,true);
  const i=m[prefix+'clientInfo'], c=m[prefix+'clientCapabilities'];
  if((i!==undefined&&!implementation(i))||(c!==undefined&&!isObj(c))) return failure(id,-32602,'Invalid metadata',true);
  if(r.method==='server/discover') {
   if(Object.keys(p).some(k=>k!=='_meta')) return failure(id,-32602,'Invalid discovery parameters',true);
   return success(id,{supportedVersions:[modern],capabilities:{tools:{}},instructions:instruction,...cache},true);
  }
  phase='modern-ready';
 } else if(r.method==='initialize') {
  if(phase!=='new'||!str(p.protocolVersion)||!implementation(p.clientInfo)||!isObj(p.capabilities)) return failure(id,-32602,'Invalid initialization');
  phase='negotiated';
  return success(id,{protocolVersion:legacy.includes(p.protocolVersion)?p.protocolVersion:legacy[0],serverInfo:identity,capabilities:{tools:{}},instructions:instruction});
 }
 if(r.method==='ping') return success(id,{},contemporary);
 if(phase!=='legacy-ready'&&phase!=='modern-ready') return failure(id,-32002,'Not initialized');
 if(r.method==='tools/list') return success(id,{tools:[tool],...(contemporary?cache:{})},contemporary);
 if(r.method==='tools/call') {
  if(p.name!==tool.name) return failure(id,-32602,'Unknown tool',contemporary);
  if(p.arguments!==undefined&&(!isObj(p.arguments)||Object.keys(p.arguments).length!==0)) return failure(id,-32602,'This tool accepts no input',contemporary);
  return success(id,{content:[{type:'text',text:JSON.stringify(fixture)}],structuredContent:fixture,isError:false},contemporary);
 }
 return failure(id,-32601,'Method not found',contemporary);
}
async function emit(reply) {
 if(!reply) return true;
 const line=JSON.stringify(reply)+String.fromCharCode(10);
 outgoing+=Buffer.byteLength(line);
 if(outgoing>LIMITS.outputBytes) return false;
 await new Promise((resolve,reject)=>process.stdout.write(line,e=>e?reject(e):resolve()));
 return true;
}
async function stop(reason) {
 await emit(failure(null,-32000,reason,phase==='modern-ready'));
 process.exitCode=3;
}
async function run() {
 if(process.argv.length!==2) { process.exitCode=2; return; }
 const line=Buffer.alloc(LIMITS.frameBytes);
 let used=0;
 for await(const chunk of process.stdin) {
  incoming+=chunk.length;
  if(incoming>LIMITS.streamBytes) { await stop('Input stream limit'); return; }
  let cursor=0;
  while(cursor<chunk.length) {
   const nl=chunk.indexOf(10,cursor);
   const end=nl<0?chunk.length:nl;
   const length=end-cursor;
   if(used+length>LIMITS.frameBytes) { await stop('Request size limit'); return; }
   chunk.copy(line,used,cursor,end);
   used+=length;
   if(nl<0) break;
   if(++frames>LIMITS.frames) { await stop('Request count limit'); return; }
   const reply=handle(line.subarray(0,used));
   used=0;
   cursor=nl+1;
   if(reply?.error&&++invalid>LIMITS.invalid) { await stop('Invalid request limit'); return; }
   if(!await emit(reply)) { process.exitCode=3; return; }
  }
 }
 if(used!==0) await emit(failure(null,-32600,'Unterminated request'));
}
run().catch(()=>{process.exitCode=4;process.stdin.destroy();});
