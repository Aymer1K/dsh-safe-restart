import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { EventEmitter,once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createHost } from '../lib/index.js'
import { beginBoot, status } from '../lib/safe-boot.mjs'
import { runHelper,until } from '../lib/relaunch.mjs'
import { fixture,a } from '../test-support/fixtures.mjs'

async function host(t,{mode='desktop',store=fixture(t,mode).store,send,helper=async()=>{throw Error('unexpected helper')},shutdown,connection,stabilizeMs}={}) {
  const runtime=Object.assign(new EventEmitter(),{env:{},argv:['node',mode==='web'?'web':'dsh-desktop-host'],send,pid:process.pid,connected:true})
  const service=createHost({get:()=>connection},{store,runtime,helper,shutdown,ackMs:30,stabilizeMs})
  const server=http.createServer(service.handler)
  server.listen(0,'127.0.0.1');await once(server,'listening')
  t.after(async()=>{service.dispose();server.closeAllConnections();await new Promise(r=>server.close(r))})
  const origin='http://127.0.0.1:'+server.address().port
  async function api(route,data,headers={}) {
    const requestHeaders=new Headers({origin,'content-type':'application/json'})
    if(data!==undefined)requestHeaders.set('x-dsh-safe-restart','1')
    for(const [name,value] of Object.entries(headers)){
      if(value===null)requestHeaders.delete(name)
      else requestHeaders.set(name,value)
    }
    const res=await fetch(origin+'/dsh-safe-restart/'+route,{method:data===undefined?'GET':'POST',
      headers:requestHeaders,body:JSON.stringify(data)})
    return {status:res.status,body:await res.json()}
  }
  return {store,runtime,api,origin,service}
}
test('Desktop proxy POST accepts absent Origin with CSRF marker and still enforces the connection fence',async t=>{
  const {api}=await host(t,{connection:{requestRejection:req=>req.headers.cookie==='fixture=desktop'?null:'missing cookie'}})
  const proxy={origin:null,cookie:'fixture=desktop'}
  assert.equal((await api('health',{},proxy)).status,200)
  for(const headers of [{'x-dsh-safe-restart':null},{'x-dsh-safe-restart':'0'},
    {origin:'https://foreign.invalid'},{origin:''},{'x-forwarded-proto':'https'},{cookie:null}]){
    assert.equal((await api('health',{}, {...proxy,...headers})).status,403,JSON.stringify(headers))
  }
  assert.equal((await api('health',{}, {cookie:'fixture=desktop','x-dsh-safe-restart':null})).status,403)
})
test('Desktop restart API and shell bridge restore pre-safe-mode manifest and Cordis bytes',async t=>{
  const {home,store,pkg,yaml,manifest}=fixture(t)
  const bridge=fileURLToPath(new URL('../lib/shell-bridge.mjs',import.meta.url))
  function send(msg,cb){
    this.emit('message',{type:'dsh-safe-restart:accepted',requestId:msg.requestId})
    execFileSync(process.execPath,[bridge,'restart',JSON.stringify({safeMode:msg.safeMode,restoreNormal:msg.restoreNormal})],{env:{...process.env,DSH_HOME:home}})
    cb()
    this.emit('message',{type:'dsh-safe-restart:ack',requestId:msg.requestId})
  }
  const first=await host(t,{store,send})
  assert.equal((await first.api('restart',{safeMode:true},{origin:null})).body.path,'ipc')
  assert.ok(status(store).safeMode)
  assert.ok(!status(store).bundles.includes(a))
  assert.notDeepEqual(fs.readFileSync(path.join(store.dir,'cordis.patch.yml')),yaml)
  const next=await host(t,{store,send})
  assert.equal((await next.api('restart',{restoreNormal:true},{origin:null})).body.path,'ipc')
  beginBoot(store)
  assert.equal(status(store).safeMode,false)
  assert.deepEqual(status(store).bundles,manifest.dsh.profile.bundles)
  assert.deepEqual(fs.readFileSync(path.join(store.dir,'package.json')),pkg)
  assert.deepEqual(fs.readFileSync(path.join(store.dir,'cordis.patch.yml')),yaml)
})
test('HTTP loopback, origin, fetch metadata and DSH connection fences',async t=>{
  const {api,service,origin}=await host(t,{connection:{requestRejection:req=>req.headers['x-reject']?'denied':null}})
  assert.equal((await api('state')).status,200)
  for(const headers of [{origin:'https://evil.invalid'},{'sec-fetch-site':'cross-site'},{'x-reject':'yes'},{host:'attacker.invalid'},{'x-forwarded-for':'10.0.0.1'}]){
    const result=await new Promise((resolve,reject)=>http.get(origin+'/dsh-safe-restart/state',{headers},res=>{
      res.resume();resolve(res.statusCode)
    }).on('error',reject))
    assert.equal(result,403,JSON.stringify(headers))
  }
  assert.equal((await api('health',{}, {origin:'null'})).status,403)
  assert.equal((await service.handler(new Request('http://127.0.0.1/dsh-safe-restart/state'),{remoteAddress:'10.3.2.1'})).status,403)
  assert.equal((await service.handler(new Request('http://127.0.0.1/dsh-safe-restart/state'))).status,403)
  assert.equal((await api('health',{}, {'content-type':'text/plain'})).status,400)
  assert.equal((await api('quarantine',{bundle:a,action:'restore-all'})).status,400)
  assert.equal((await api('restart',{safeMode:'true'})).status,400)
  assert.equal((await api('other')).status,404)
})
test('state, client heartbeat, quarantine, snapshot rollback and fatal monitor',async t=>{
  const {api,runtime}=await host(t)
  assert.equal((await api('state')).body.bootHealth,'pending')
  await api('health',{});assert.equal((await api('state')).body.bootHealth,'healthy')
  assert.ok((await api('quarantine',{bundle:a,action:'disable'})).body.ok)
  const s=(await api('state')).body
  assert.deepEqual(s.quarantined,[a])
  assert.ok((await api('snapshot/restore',{snapshotId:s.snapshots[0].id})).body.ok)
  assert.deepEqual((await api('state')).body.quarantined,[])
  runtime.emit('uncaughtExceptionMonitor',Error("Cannot find package '@demo/alpha'"))
  assert.equal((await api('state')).body.recentCrashes[0].bundle,a)
})
test('IPC ack uses native restart exactly once without spawning a helper or killing a process',async t=>{
  const sent=[]
  const {api}=await host(t,{send(msg,cb){sent.push(msg);cb();queueMicrotask(()=>this.emit('message',{type:'dsh-safe-restart:ack',requestId:msg.requestId}))}})
  assert.equal((await api('restart',{safeMode:true})).body.path,'ipc')
  assert.equal(sent.length,1);assert.equal(sent[0].type,'dsh-safe-restart:relaunch');assert.equal(sent[0].safeMode,true)
  assert.equal((await api('restart',{})).status,409)
})
test('accepted shell work suppresses timeout fallback while profile changes complete',async t=>{
  const {api}=await host(t,{send(msg){this.emit('message',{type:'dsh-safe-restart:accepted',requestId:msg.requestId});setTimeout(()=>this.emit('message',{type:'dsh-safe-restart:ack',requestId:msg.requestId}),70)}})
  assert.equal((await api('restart',{})).body.path,'ipc')
})
test('unpatched shell timeout falls back once and isolates profile before launch',async t=>{
  const plans=[]
  const {api}=await host(t,{send(){},helper:async plan=>plans.push(plan)})
  assert.equal((await api('restart',{safeMode:true})).body.path,'desktop-helper')
  assert.equal(plans.length,1);assert.ok((await api('state')).body.safeMode)
})
test('web restart drains host, captures port, stabilizes without heartbeat',async t=>{
  const plans=[];let drained=false
  const {api,origin}=await host(t,{mode:'web',helper:async p=>plans.push(p),shutdown:()=>{drained=true},stabilizeMs:5})
  await wait(20);assert.equal((await api('state')).body.bootHealth,'healthy')
  assert.equal((await api('restart',{})).body.path,'web-helper')
  assert.equal(plans[0].port,Number(new URL(origin).port));await wait(300);assert.ok(drained)
})
test('failed helper creation undoes isolation and leaves the current host usable',async t=>{
  const {api,store}=await host(t,{mode:'web',helper:async()=>{throw Error('spawn failed')}})
  const original=store.readPair()
  const r=await api('restart',{safeMode:true})
  assert.equal(r.status,400);assert.match(r.body.error,/spawn failed/)
  assert.deepEqual(store.readPair(),original)
  const s=(await api('state')).body
  assert.equal(s.safeMode,false);assert.equal(s.bootHealth,'pending')
})
test('an unpatched web host relaunches once if crash isolation changed its loaded profile',async t=>{
  const {store}=fixture(t,'web')
  beginBoot(store);beginBoot(store)
  const runtime=Object.assign(new EventEmitter(),{env:{},argv:['node','web']})
  const plans=[]
  const service=createHost({webServer:{server:{address:()=>({port:5151,address:'127.0.0.1'})}}},{
    store,runtime,helper:async p=>plans.push(p),shutdown:()=>{}
  })
  t.after(service.dispose)
  await new Promise(resolve=>setImmediate(resolve))
  assert.ok(status(store).safeMode);assert.equal(plans.length,1);assert.equal(plans[0].port,5151)
})
test('desktop helper closes, waits, sweeps, and launches with clean Electron environment',async t=>{
  const {store,home}=fixture(t),calls=[]
  await runHelper({profile:store.profile,home,hostPid:137,shellPid:4,identity:{},exe:'Desktop.exe',args:[],cwd:home},{
    env:{ELECTRON_RUN_AS_NODE:'1',DSH_SAFE_PATCHED:'1',KEEP:'yes'},alive:()=>{calls.push('wait');return false},
    close:async()=>calls.push('close'),sweep:()=>calls.push('sweep'),launch:(exe,args,opts)=>{calls.push('launch');assert.deepEqual(opts.env,{KEEP:'yes'})}
  })
  assert.deepEqual(calls,['close','wait','sweep','launch'])
})
test('real detached web relaunch preserves command, args and cwd after port release',async t=>{
  const {home}=fixture(t,'web'),file=path.join(home,'web.mjs'),out=path.join(home,'boot.json')
  fs.writeFileSync(file,"import fs from 'node:fs';fs.writeFileSync('boot.json',JSON.stringify([process.argv[2],process.cwd(),process.env.ELECTRON_RUN_AS_NODE,process.env.DSH_SAFE_BOOT_ID]))")
  const listener=http.createServer();listener.listen(0,'127.0.0.1');await once(listener,'listening')
  const port=listener.address().port
  setTimeout(()=>listener.close(),100)
  await runHelper({profile:'web',home,hostPid:1,port,address:'127.0.0.1',exe:process.execPath,args:[file,'argument with spaces'],cwd:home},{alive:()=>false,env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}})
  await until(()=>fs.existsSync(out),5000,'Fixture did not open')
  const [arg,cwd,electron,boot]=JSON.parse(fs.readFileSync(out))
  assert.equal(arg,'argument with spaces');assert.equal(cwd,home);assert.equal(electron,null);assert.ok(boot)
})
