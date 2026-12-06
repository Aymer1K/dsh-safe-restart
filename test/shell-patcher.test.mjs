import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { EventEmitter } from 'node:events'
import { inflateSync } from 'node:zlib'
import { spawnSync } from 'node:child_process'
import { fixture,archive,main } from '../test-support/fixtures.mjs'
import { patch,patchMain,marker,swapWorker } from '../lib/shell-patcher.mjs'
import { sha256,unpack,integrity,replaceMain } from '../lib/asar.mjs'
import { trayIcon } from '../lib/tray-icons.mjs'

test('build, verify every sibling, swap twice and revert to identical original archive',t=>{
  const {home}=fixture(t),{asar,raw}=archive(home),opts={asar}
  const dry=patch('dry-run',opts);assert.ok(dry.verified)
  assert.deepEqual(fs.readdirSync(path.dirname(asar)),['app.asar'])
  const built=patch('build',opts);assert.equal(built.record.patchedSha256,dry.patchedSha256)
  assert.deepEqual(fs.readFileSync(asar),raw)
  patch('swap',opts)
  const actual=fs.readFileSync(asar),after=unpack(actual),before=unpack(raw)
  for(const key of ['package.json','lib/other.js','image.dat'])assert.deepEqual(after.read(key),before.read(key))
  for(const key of ['alias','native'])assert.deepEqual(after.entries.get(key),before.entries.get(key))
  const js=after.read('lib/main.js')
  assert.deepEqual(after.entries.get('lib/main.js').integrity,integrity(js,256))
  assert.equal(sha256(actual),dry.patchedSha256)
  assert.ok(patch('status',opts).patched)
  assert.equal(patchMain(js.toString(),built.record.bridge),js.toString())
  patch('swap',opts);assert.deepEqual(fs.readFileSync(asar),actual)
  patch('revert',opts);assert.deepEqual(fs.readFileSync(asar),raw)
  const bridge=path.join(path.dirname(asar),built.record.bridge,'shell-bridge.mjs')
  const run=spawnSync(process.execPath,[bridge,'boot'],{env:{...process.env,DSH_HOME:home},encoding:'utf8'})
  assert.equal(run.status,0,run.stderr);assert.match(run.stdout,/^[a-f\d-]{36}$/)
})
test('unknown anchors, ambiguous class and corrupted staged archive fail closed',t=>{
  const {home}=fixture(t)
  for(const src of [main.replace('focusPrimaryWindow();','newAPI();'),main+main,main.replace('tray?.dispose();','')])assert.throws(()=>patchMain(src,'fixture'),/anchor/)
  const {asar,raw}=archive(home);patch('build',{asar})
  const staged=asar+'.dsh-safe-restart'
  const invalid=fs.readFileSync(staged);invalid[invalid.length-1]^=1;fs.writeFileSync(staged,invalid)
  assert.throws(()=>patch('swap',{asar}),/changed|mismatch/)
  assert.deepEqual(fs.readFileSync(asar),raw)
})
test('v1 status and hash-checked revert allow a clean v2 build and swap',t=>{
  const {home}=fixture(t),{asar,raw}=archive(home)
  const v1='/* dsh-safe-restart-shell-patch:v1 */'
  const old=replaceMain(raw,Buffer.from(v1+'\n'+main))
  const record={marker:v1,originalSha256:sha256(raw),patchedSha256:sha256(old)}
  fs.writeFileSync(asar,old)
  fs.writeFileSync(asar+'.dsh-safe-restart.json',JSON.stringify(record))
  fs.writeFileSync(asar+'.orig',old)
  assert.equal(patch('status',{asar}).patched,true)
  assert.equal(patch('status',{asar}).outdated,true)
  assert.throws(()=>patch('build',{asar}),/patch revert/)
  assert.throws(()=>patch('revert',{asar}),/Backup hash mismatch/)
  fs.writeFileSync(asar+'.orig',raw)
  assert.equal(patch('revert',{asar}).outdated,false)
  assert.deepEqual(fs.readFileSync(asar),raw)
  assert.equal(patch('build',{asar}).record.marker,'/* dsh-safe-restart-shell-patch:v2 */')
  patch('swap',{asar})
  const latest=patch('status',{asar})
  assert.equal(latest.patched,true);assert.equal(latest.outdated,false)
  const js=unpack(fs.readFileSync(asar)).read('lib/main.js')
  assert.ok(js.includes(marker));assert.ok(!js.includes(v1))
})
test('supervised swap rolls back the archive and relaunches after a windowless startup',async t=>{
  const {home}=fixture(t),{asar,raw}=archive(home)
  patch('build',{asar})
  const exe=path.join(home,'fixture.exe'),launches=[]
  let running=false
  await swapWorker(asar,exe,{
    list:()=>running?[123]:[],inspect:()=>({exe,window:false}),close:async()=>{running=false},
    wait:async(check,timeout,message)=>{if(!check()) throw Error(message)},
    launch:async()=>{launches.push(patch('status',{asar}).patched);running=true}
  })
  assert.deepEqual(launches,[true,false]);assert.deepEqual(fs.readFileSync(asar),raw)
  assert.match(fs.readFileSync(asar+'.dsh-safe-restart.log','utf8'),/Rolled back: No Desktop window/)
})
test('tray icon PNGs have valid IHDR, independent CRCs, RGBA scans and distinct images',()=>{
  const urls=['restart','safe','restore'].map(trayIcon)
  assert.equal(new Set(urls).size,3)
  for(const url of urls){
    const data=Buffer.from(url.split(',')[1],'base64')
    assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
    const types=[]
    for(let off=8;off<data.length;){
      const len=data.readUInt32BE(off),type=data.toString('ascii',off+4,off+8),body=data.subarray(off+8,off+8+len)
      types.push(type)
      let crc=-1
      for(const n of data.subarray(off+4,off+8+len)){crc^=n;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)*0xedb88320)}
      assert.equal(data.readUInt32BE(off+8+len),(~crc)>>>0)
      if(type==='IHDR'){assert.equal(body.readUInt32BE(),16);assert.equal(body.readUInt32BE(4),16)}
      if(type==='IDAT')assert.equal(inflateSync(body).length,16*65)
      off+=12+len
    }
    assert.deepEqual(types,['IHDR','IDAT','IEND'])
  }
})
for(const via of ['normal tray','safe tray','restore tray','host IPC'])test('patched shell executes '+via+' with one tray and native disposal',async()=>{
  const src=patchMain(main,'fixture-sidecar')
  assert.equal(src.split(marker).length,2);assert.equal(src.match(/new Tray\(/g).length,1)
  const calls=[],child=new EventEmitter();child.connected=true
  child.send=(msg,cb)=>{calls.push(msg.type);cb?.()}
  let entries,answer=1
  const env={require:()=>({spawnSync:(exe,args)=>{
    calls.push(args[1]+':'+(args[2]||''))
    return {status:0,stdout:args[1]==='state'?String(via==='restore tray'):args[1]==='boot'?'boot-id':''}
  }}),process:{env:{},resourcesPath:'res',execPath:'electron'},trayIconPath:'icon',console,
  desktopNodeEnvironment:()=>({}),spawn:(exe,args,opt)=>{assert.equal(opt.env.DSH_SAFE_BOOT_ID,'boot-id');calls.push('spawn');return child},
  currentDesktopLocale:()=>({messages:{openApplication:'Open',quitApplication:'Quit'}}),
  dialog:{async showMessageBox(options){
    assert.equal(via,'safe tray')
    assert.equal(options.type,'warning')
    assert.deepEqual(Array.from(options.buttons),['以安全模式重启','取消'])
    assert.equal(options.cancelId,1);assert.equal(options.defaultId,1)
    assert.match(options.message,/会话、账号与模型配置不受影响.*右键 ↻.*托盘菜单.*node bin\/cli\.mjs safe-mode off/)
    calls.push('confirmation')
    return {response:answer}
  }},
  Tray:class{constructor(){calls.push('tray')} on(){} setToolTip(){} setContextMenu(m){entries=m} destroy(){calls.push('destroy')}},
  nativeImage:{createFromPath:()=>1,createFromDataURL:s=>s},Menu:{buildFromTemplate:m=>m},backend:{close(){calls.push('close')}},
  app:{getLocale:()=>'en',relaunch(){calls.push('relaunch')},quit(){calls.push('quit');if(!calls.includes('destroy'))vm.runInContext('finishQuit()',context)}}}
  const context=vm.createContext(env)
  vm.runInContext(src+'\nstartTray(); new DesktopBackend().start([]);',context)
  assert.ok(calls.indexOf('boot:')<calls.indexOf('spawn'))
  const items=entries.filter(e=>e.icon)
  assert.deepEqual(Array.from(items,e=>e.label),['重启 DeepSeek Harness','安全模式重启',...(via==='restore tray'?['退出安全模式并恢复重启']:[])])
  if(via==='host IPC'){
    child.emit('message',{type:'dsh-safe-restart:relaunch',safeMode:true})
    assert.ok(calls.includes('dsh-safe-restart:ack'));assert.ok(calls.includes('restart:{"safeMode":true,"restoreNormal":false}'))
  } else {
    const item=items[['normal tray','safe tray','restore tray'].indexOf(via)]
    if(via==='safe tray'){
      await item.click()
      assert.equal(calls.at(-1),'confirmation')
      assert.ok(!calls.some(c=>c.startsWith('restart:') || c==='relaunch'))
      answer=0
    }
    await item.click()
  }
  assert.deepEqual(calls.slice(-5),['relaunch','quit','destroy','close','quit'])
  assert.equal(calls.filter(x=>x==='tray').length,1)
})
