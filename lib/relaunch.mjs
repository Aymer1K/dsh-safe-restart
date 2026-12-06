import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { ProfileStore } from './profile-store.mjs'
import { beginBoot } from './safe-boot.mjs'
import { closeDesktop, desktopProcess, sweepTray } from './windows.mjs'

export const cleanEnvironment = (source = process.env) => {
  const env = {...source}
  for (const key of Object.keys(env)) if (['ELECTRON_RUN_AS_NODE','DSH_SAFE_BOOT_ID','DSH_SAFE_PATCHED'].includes(key.toUpperCase())) delete env[key]
  return env
}
const alive = pid => { try { process.kill(pid,0); return true } catch(e) { return e.code!=='ESRCH' } }
export async function until(check, timeout, message) {
  const deadline = Date.now()+timeout
  do { if(await check()) return; await delay(150) } while(Date.now()<deadline)
  throw Error(message)
}
function portFree(port,host) {
  return new Promise(resolve=>{
    const server=net.createServer()
    server.once('error',()=>resolve(false))
    server.listen({port,host,exclusive:true},()=>server.close(()=>resolve(true)))
  })
}
export function spawnDetached(executable,args,options) {
  return new Promise((resolve,reject)=>{
    const child=spawn(executable,args,{...options,stdio:'ignore',detached:true,windowsHide:true})
    child.once('error',reject)
    child.once('spawn',()=>{child.unref(); resolve(child.pid)})
  })
}
export async function gracefulClose(pid, identity) {
  const gone=()=>{const p=desktopProcess(pid); return !p || p.birth!==identity.birth || p.exe.toLowerCase()!==identity.exe.toLowerCase()}
  if(await gone()) return
  closeDesktop(pid,identity)
  try { await until(gone,5000,'Close timeout') }
  catch { closeDesktop(pid,identity,true); await until(gone,10000,'Desktop did not exit') }
}
export async function runHelper(plan, io={}) {
  const store=new ProfileStore(plan)
  const launch=io.launch ?? spawnDetached, check=io.alive ?? alive
  const env=cleanEnvironment(io.env)
  if(plan.profile==='desktop') {
    await (io.close ?? gracefulClose)(plan.shellPid,plan.identity)
  }
  await until(()=>!check(plan.hostPid),30000,'Previous host is still alive')
  if(plan.profile==='web') {
    if(plan.port) await until(()=>(io.portFree ?? portFree)(plan.port,plan.address),30000,'Previous port is still occupied')
    env.DSH_SAFE_BOOT_ID=beginBoot(store)
  } else {
    try { (io.sweep ?? sweepTray)() } catch(e) {store.log('Tray refresh: '+e.message)}
  }
  store.log('Launching '+plan.profile)
  return launch(plan.exe,plan.args,{cwd:plan.cwd,env})
}
export async function startHelper({ store, runtime=process, port, address }) {
  const plan={profile:store.profile,home:store.home,hostPid:runtime.pid,port,address,
    exe:runtime.execPath,args:runtime.argv.slice(1),cwd:runtime.cwd()}
  if(store.profile==='desktop') {
    plan.shellPid=runtime.ppid
    plan.identity=desktopProcess(plan.shellPid)
    if(!plan.identity?.exe || !fs.existsSync(path.join(path.dirname(plan.identity.exe),'resources','app.asar'))) throw Error('Cannot identify the parent Desktop shell')
    plan.exe=plan.identity.exe
    plan.args=[]
  }
  return spawnDetached(runtime.execPath,[fileURLToPath(import.meta.url),Buffer.from(JSON.stringify(plan)).toString('base64')],{
    env:{...runtime.env,ELECTRON_RUN_AS_NODE:'1'},cwd:plan.cwd
  })
}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) {
  const plan=JSON.parse(Buffer.from(process.argv[2],'base64'))
  runHelper(plan).catch(e=>{new ProfileStore(plan).log('Relaunch failed: '+e.message);process.exitCode=1})
}
