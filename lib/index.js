import { isIP } from 'node:net'
import { randomUUID } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { ProfileStore } from './profile-store.mjs'
import { bootAttempt, healthy, prepareRestart, quarantine, recordFailure, restore, status } from './safe-boot.mjs'
import { startHelper } from './relaunch.mjs'

export const name = 'safe-restart'
export const inject = ['webServer']
const prefix='/dsh-safe-restart'
function loopback(host='') {
  host=host.toLowerCase().replace(/^\[|\]$/g,'').replace(/^::ffff:/,'')
  return host==='localhost' || host==='::1' || (isIP(host)===4 && host.startsWith('127.'))
}
function gate(req, peer) {
  let url
  try {
    const base='http://'+(req.headers.get('host') ?? new URL(req.url).host)
    url=new URL(req.url,base)
    if(url.host!==new URL(base).host || !['http:','https:'].includes(url.protocol) || !loopback(url.hostname)) return false
  } catch {return false}
  const origin=req.headers.get('origin')
  return (typeof peer==='string' && peer!=='localhost' && loopback(peer)) &&
    (origin===null || origin===url.origin) && !['cross-site','same-site'].includes(req.headers.get('sec-fetch-site')) &&
    !Array.from(req.headers.keys()).some(k=>k==='forwarded' || k.startsWith('x-forwarded-')) &&
    (req.method==='GET' || req.headers.get('x-dsh-safe-restart')==='1')
}
function ipc(runtime,flags,timeout) {
  if(typeof runtime.send!=='function' || runtime.connected===false) return Promise.resolve(false)
  const requestId=randomUUID()
  return new Promise((resolve,reject)=>{
    let accepted=false, timer
    const finish=(err,result)=>{
      clearTimeout(timer);runtime.off('message',reply);runtime.off('disconnect',disconnect)
      if(err) reject(err); else resolve(result)
    }
    const disconnect=()=>finish(accepted ? Error('Shell disconnected during restart') : null,false)
    function reply(msg) {
      if(!msg || (msg.requestId && msg.requestId!==requestId)) return
      if(msg.type==='dsh-safe-restart:accepted') {
        accepted=true;clearTimeout(timer)
        timer=setTimeout(()=>finish(Error('Shell accepted restart but did not finish preparing it')),18000)
      } else if(msg.type==='dsh-safe-restart:error') finish(Error(msg.error || 'Shell restart failed'))
      else if(msg.type==='dsh-safe-restart:ack') finish(null,true)
    }
    timer=setTimeout(()=>finish(null,false),timeout)
    runtime.on('message',reply);runtime.once('disconnect',disconnect)
    try {runtime.send({ type:'dsh-safe-restart:relaunch', requestId, expiresAt:Date.now()+timeout, ...flags },err=>{if(err) disconnect()})}
    catch {disconnect()}
  })
}
const response=(value,code=200)=>Response.json(value,{status:code,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})
async function readBody(req) {
  if(req.headers.get('content-type')?.split(';')[0].trim()!=='application/json') throw Error('Expected application/json')
  let size=0
  const chunks=[]
  if(req.body) for await(const chunk of req.body) {
    size+=chunk.length
    if(size>8192) throw Error('Request body too large')
    chunks.push(chunk)
  }
  const data=JSON.parse(Buffer.concat(chunks).toString() || '{}')
  if(!data || typeof data!=='object' || Array.isArray(data)) throw Error('Expected an object')
  return data
}
export function createHost(ctx, options={}) {
  const runtime=options.runtime ?? process
  const desktop=runtime.env.DSH_SAFE_PATCHED==='1' || (typeof runtime.send==='function' && !runtime.argv.slice(1).some(a=>a==='web'))
  const store=options.store ?? new ProfileStore({profile:desktop ? 'desktop':'web'})
  const {bootId,isolatedNow}=bootAttempt(store,runtime.env.DSH_SAFE_BOOT_ID)
  const timer=setTimeout(()=>{try {healthy(store,bootId)} catch(e){store.log(e.message)}},options.stabilizeMs ?? 15000)
  timer.unref?.()
  const fatal=err=>{try {recordFailure(store,bootId,err)} catch {}}
  runtime.on('uncaughtExceptionMonitor',fatal)
  let busy=false, shellPatchIpc=desktop && runtime.env.DSH_SAFE_PATCHED==='1'
  const helper=options.helper ?? startHelper
  const drain=options.shutdown ?? (async()=>{
    const deadline=setTimeout(()=>runtime.exit(0),3500)
    try { await ctx.root?.stop?.() } finally { clearTimeout(deadline);runtime.exit(0) }
  })
  const stopHost=()=>Promise.resolve().then(drain).catch(fatal)
  async function relaunch(data,port,address) {
    if(busy) return response({error:'Restart in progress'},409)
    busy=true
    try {
      if(store.profile==='desktop' && await ipc(runtime,data,options.ackMs ?? 850)) {
        shellPatchIpc=true
        return response({restarting:true,path:'ipc',bootId},202)
      }
      const undo=prepareRestart(store,data)
      if(store.profile==='desktop') runtime.once('disconnect',stopHost)
      try { await helper({store,runtime,port,address}) } catch(e) {
        runtime.off('disconnect',stopHost)
        undo()
        throw e
      }
      if(store.profile==='web') setTimeout(stopHost,250).unref?.()
      return response({restarting:true,path:store.profile+'-helper',bootId},202)
    } catch(e) {busy=false;throw e}
  }
  // A host without a preboot hook can already have resolved the old bundle graph.
  const guardRestart=isolatedNow ? setImmediate(()=>{
    const listen=ctx.webServer?.server?.address?.()
    relaunch({},listen?.port,listen?.address).catch(e=>store.log('Safe boot relaunch: '+e.message))
  }) : null
  async function handle(req,peer,original=req) {
    if(!gate(req,peer)) return response({error:'请求来源、回环连接或安全请求头校验失败'},403)
    const connection=ctx.get?.('connection')
    const rejection=await connection?.requestRejection?.(original)
    if(rejection) return rejection instanceof Response ? rejection : response({error:'Connection rejected'},403)
    const url=new URL(req.url), route=url.pathname
    if(route===prefix+'/state' && req.method==='GET') return response({...status(store),shellPatchIpc})
    if(!['health','restart','quarantine','snapshot/restore'].some(n=>route===prefix+'/'+n)) return response({error:'Unknown route'},404)
    if(req.method!=='POST') return response({error:'POST required'},405)
    try {
      const data=await readBody(req)
      if(route===prefix+'/health') {
        if(data.bootId && data.bootId!==bootId) return response({error:'Stale boot ID'},409)
        healthy(store,bootId)
      }
      else if(route===prefix+'/restart') {
        if(Object.keys(data).some(k=>!['safeMode','restoreNormal'].includes(k) || typeof data[k]!=='boolean') || (data.safeMode && data.restoreNormal)) throw Error('Invalid restart flags')
        return await relaunch(data,Number(url.port || (url.protocol==='https:'?443:80)),url.hostname.replace(/^\[|\]$/g,''))
      } else if(route===prefix+'/quarantine') {
        if(!['disable','restore'].includes(data.action)) throw Error('Invalid quarantine action')
        quarantine(store,data.action,data.bundle)
      } else restore(store,data.snapshotId)
      return response({ok:true})
    } catch(e) {return response({error:e.message},400)}
  }
  async function handler(raw,res) {
    try {
      if(raw instanceof Request) return await handle(raw,raw.socket?.remoteAddress ?? res?.remoteAddress ?? res?.socket?.remoteAddress)
      const protocol=raw.socket.encrypted ? 'https':'http'
      const req=new Request(new URL(raw.url,protocol+'://'+raw.headers.host),{
        method:raw.method,headers:raw.headers,...(!['GET','HEAD'].includes(raw.method)?{body:raw,duplex:'half'}:{})
      })
      const result=await handle(req,raw.socket.remoteAddress,raw)
      res.writeHead(result.status,Object.fromEntries(result.headers))
      res.end(Buffer.from(await result.arrayBuffer()))
    } catch {
      const result=response({error:'Invalid request or unavailable profile'},400)
      if(raw instanceof Request) return result
      res.writeHead(result.status);res.end(await result.text())
    }
  }
  return {handler,dispose(){clearTimeout(timer);clearImmediate(guardRestart);runtime.off('disconnect',stopHost);runtime.off('uncaughtExceptionMonitor',fatal)}}
}
export function apply(ctx) {
  const host=createHost(ctx)
  try {
    ctx.webServer.register({kind:'prefix',path:prefix,handler:host.handler})
    ctx.on?.('dispose',host.dispose)
  } catch(e) {host.dispose();throw e}
}
