import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import { replaceMain, sha256, unpack, verifyArchive } from './asar.mjs'
import { trayIcon } from './tray-icons.mjs'
import { desktopProcess, lookupExe, sweepTray, wmiLaunch } from './windows.mjs'
import { gracefulClose, spawnDetached, until, cleanEnvironment } from './relaunch.mjs'

export const marker='/* dsh-safe-restart-shell-patch:v2 */'
const oldMarker='/* dsh-safe-restart-shell-patch:v1 */'
const upgradeMessage='Close Desktop and run patch revert, patch build, then patch swap to upgrade v1'
const sourceDir=path.dirname(fileURLToPath(import.meta.url))
const bridgeFiles=['shell-bridge.mjs','profile-store.mjs','safe-boot.mjs']
function bridge() {
  const files=bridgeFiles.map(name=>[name,fs.readFileSync(path.join(sourceDir,name))])
  const folder='dsh-safe-restart-'+sha256(Buffer.concat(files.map(([,data])=>data))).slice(0,20)
  return {files,folder}
}
function one(source,pattern,edit,label) {
  const matches=[...source.matchAll(new RegExp(pattern.source,'g'))]
  if(matches.length!==1) throw Error('Expected exactly one '+label+' anchor, found '+matches.length)
  return source.replace(pattern,edit)
}
export function patchMain(source,folder,esm=false) {
  if(source.includes(oldMarker)) throw Error(upgradeMessage)
  if(source.includes(marker)) return source
  if(!/app\.relaunch\(\);\s*quitWithoutConfirmation\(\);/.test(source)) throw Error('Native relaunch anchor missing')
  if(!/tray\?\.dispose\(\)/.test(source) || !/tray\?\.destroy\(\)/.test(source)) throw Error('Native tray cleanup anchor missing')
  const prologue = marker+'\n'+(esm ? 'import { spawnSync as dshSafeSpawn } from "node:child_process";' : 'const { spawnSync: dshSafeSpawn } = require("node:child_process");')+`
let dshSafeNode, dshSafeEnv;
function dshSafeBridge(action, value = "", detail = "") {
  const r = dshSafeSpawn(dshSafeNode || process.execPath, [process.resourcesPath + "/`+folder+`/shell-bridge.mjs", action, value], {
    encoding: "utf8", timeout: 12000, windowsHide: true,
    env: { ...process.env, ...dshSafeEnv, ELECTRON_RUN_AS_NODE: "1", DSH_SAFE_ERROR: detail }
  });
  if (r.error || r.status !== 0) throw r.error || Error(r.stderr || "Safe boot bridge failed");
  return r.stdout.trim();
}
let dshSafeRestart, dshSafePending, dshSafeBusy = false;
function dshSafeRequest(flags, done) {
  if (!dshSafeRestart) {
    if (dshSafePending) done?.("Restart already pending");
    else dshSafePending = [flags, done];
    return;
  }
  dshSafeRestart(flags, done);
}
`
  // Insert at the class declaration so existing shebang/directive prologues stay intact.
  source=one(source,/var DesktopTray\s*=\s*class\s*\{/,m=>prologue+m,'DesktopTray')
  const menu=/tray\.setContextMenu\(\s*Menu\.buildFromTemplate\(\s*\[\s*\{\s*label:\s*messages\.openApplication,\s*click:\s*\(\)\s*=>\s*\{\s*this\.options\.open\(\);?\s*\}\s*,?\s*\},\s*\{\s*type:\s*["']separator["']\s*\},(?=\s*\{\s*label:\s*messages\.quitApplication)/
  const item=(kind,label,click)=>'{ label: '+JSON.stringify(label)+', icon: nativeImage.createFromDataURL('+JSON.stringify(trayIcon(kind))+'), click: '+click+' }'
  const normal=item('restart','重启 DeepSeek Harness','() => dshSafeRequest({})')
  const safe=item('safe','安全模式重启',`async () => {
    const answer = await dialog.showMessageBox({
      type: "warning", title: "以安全模式重启",
      message: "安全模式会临时停用全部第三方插件（会话、账号与模型配置不受影响）。之后可通过右键 ↻ 选择「退出安全模式并恢复重启」，或右下角托盘菜单，或命令 node bin/cli.mjs safe-mode off 恢复。",
      buttons: ["以安全模式重启", "取消"], defaultId: 1, cancelId: 1
    });
    if (answer.response === 0) dshSafeRequest({safeMode:true});
  }`)
  const restore=item('restore','退出安全模式并恢复重启','() => dshSafeRequest({restoreNormal:true})')
  source=one(source,menu,m=>m+'\n'+normal+',\n'+safe+',\n...(dshSafeBridge("state") === "true" ? ['+restore+'] : []),\n{ type: "separator" },','existing tray menu')
  source=one(source,/tray\s*=\s*new DesktopTray\(\{\s*iconPath:\s*trayIconPath,\s*locale:\s*currentDesktopLocale,\s*open:\s*\(\)\s*=>\s*\{\s*focusPrimaryWindow\(\);?\s*\},\s*quit:\s*\(\)\s*=>\s*\{\s*app\.quit\(\);?\s*\}\s*,?\s*\}\);?/,m=>`
dshSafeRestart = (flags, done) => {
  if (quitting || dshSafeBusy) { done?.("Desktop is quitting"); return; }
  dshSafeBusy = true;
  try { dshSafeBridge("restart", JSON.stringify(flags)); }
  catch (e) { dshSafeBusy = false; console.error(e); done?.(e.message); return; }
  const relaunch = () => { if (quitting) return; app.relaunch(); quitWithoutConfirmation(); };
  if (done) done(null, relaunch); else relaunch();
};
`+m+'\nif (dshSafePending) { const queued=dshSafePending; dshSafePending=null; dshSafeRequest(...queued); }','tray construction')
  const host=/const child\s*=\s*spawn\(this\.node,\s*\[[\s\S]{0,2048}?this\.runtimeDir[\s\S]{0,512}?this\.projectDir[\s\S]{0,1024}?\],\s*\{\s*cwd:\s*this\.projectDir,\s*env:\s*desktopNodeEnvironment\(this\.node,\s*void 0,\s*this\.environment\),\s*stdio:\s*\[\s*["']ignore["'],\s*["']pipe["'],\s*["']pipe["'],\s*["']ipc["']\s*\]/
  source=one(source,host,m=>'dshSafeNode = this.node;\ndshSafeEnv = desktopNodeEnvironment(this.node, void 0, this.environment);\nconst dshBootId = dshSafeBridge("boot");\n'+m.replace(/desktopNodeEnvironment\([^)]*\)/,'{ ...dshSafeEnv, DSH_SAFE_BOOT_ID: dshBootId, DSH_SAFE_PATCHED: "1" }'),'pre-host spawn')
  source=one(source,/child\.on\(["']message["'],\s*\(message\)\s*=>\s*\{(?=\s*if\s*\(\s*typeof message === ["']object["'] && message !== null && ["']type["'] in message && message\.type === ["']plugin-operation["'])/,m=>`
let dshFailureHint = "";
child.stderr?.on("data", data => {
  for (const line of String(data).split(/\\r?\\n/)) if (/cannot find|missing package|duplicate|slot collision|MODULE_NOT_FOUND/i.test(line)) dshFailureHint=line.slice(0,2048);
});
child.once("exit", (code, signal) => {
  if (code || signal) try { dshSafeBridge("failed", dshBootId, dshFailureHint); } catch (e) { console.error(e); }
});
`+m+`
  if (message?.type === "dsh-safe-restart:relaunch") {
    if (message.expiresAt && Date.now() >= message.expiresAt) return;
    const reply = (type, extra = {}, cb) => { if (child.connected) child.send({ type, requestId:message.requestId, ...extra }, cb); else cb?.(); };
    reply("dsh-safe-restart:accepted", {}, () => {});
    dshSafeRequest({safeMode:message.safeMode === true, restoreNormal:message.restoreNormal === true}, (error, relaunch) => {
      if (error) reply("dsh-safe-restart:error", {error}, () => {});
      else reply("dsh-safe-restart:ack", {}, relaunch);
    });
    return;
  }
`,'host IPC')
  return source
}
function atomicFile(file,data) {
  const tmp=file+'.'+randomUUID()+'.tmp'
  try {fs.writeFileSync(tmp,data,{flag:'wx'});fs.renameSync(tmp,file)}
  finally {fs.rmSync(tmp,{force:true})}
}
export function archivePath({asar,install}) {
  const dir=install || process.env.DSH_INSTALL
  const resources=dir ? path.join(dir,'resources') : process.resourcesPath || path.join(process.cwd(),'resources')
  return path.resolve(asar ?? path.join(resources,'app.asar'))
}
function compile(input,b) {
  const a=unpack(input), bytes=a.read('lib/main.js'), main=bytes.toString()
  const originalIntegrity=a.entries.get('lib/main.js').integrity
  if(originalIntegrity && (originalIntegrity.algorithm!=='SHA256' || originalIntegrity.hash!==sha256(bytes))) throw Error('Original main integrity mismatch')
  const pkg=a.entries.has('package.json') ? JSON.parse(a.read('package.json')) : {}
  if(pkg.name==='@deepseek-ai/dsh-desktop' && pkg.version!=='0.2.3-alpha.2') throw Error('Unsupported Desktop package version: '+pkg.version)
  let esm=/^\s*(?:import\s+(?:[\w*{]|["'])|export\s+(?:default|const|\{))/m.test(main)
  esm ||= pkg.type==='module'
  const expected=Buffer.from(patchMain(main,b.folder,esm))
  const output=replaceMain(input,expected)
  verifyArchive(input,output,expected)
  return {output,expected,version:pkg.version ?? null}
}
export function patch(action,options) {
  const file=archivePath(options), data=fs.readFileSync(file), b=bridge()
  const orig=file+'.orig', staged=file+'.dsh-safe-restart', meta=staged+'.json'
  const hash=sha256(data), main=unpack(data).read('lib/main.js')
  const outdated=main.includes(oldMarker), patched=outdated || main.includes(marker)
  const record=fs.existsSync(meta) ? JSON.parse(fs.readFileSync(meta)) : null
  const report={file,patched,outdated,sha256:hash,backup:fs.existsSync(orig),staged:fs.existsSync(staged),target:'DSH 44.11.5 / Desktop 0.2.3-alpha.2',record}
  if(action==='status') return report
  if(!['dry-run','build','swap','revert'].includes(action)) throw Error('Unknown patch operation')
  if(patched && (!record || hash!==record.patchedSha256)) throw Error('Patched archive hash is unrecognized')
  if(action==='revert') {
    if(!patched) return report
    const backup=fs.readFileSync(orig)
    if(sha256(backup)!==record.originalSha256) throw Error('Backup hash mismatch')
    atomicFile(file,backup)
    if(sha256(fs.readFileSync(file))!==record.originalSha256) throw Error('Revert verification failed')
    return {...report,patched:false,outdated:false,sha256:record.originalSha256}
  }
  if(outdated) throw Error(upgradeMessage)
  if(patched) return report
  const {output,expected,version}=compile(data,b)
  if(action==='dry-run') return {...report,verified:true,patchedSha256:sha256(output)}
  if(fs.existsSync(orig) && sha256(fs.readFileSync(orig))!==hash) throw Error('Backup belongs to another Desktop build')
  if(action==='build') {
    const side=path.join(path.dirname(file),b.folder)
    fs.mkdirSync(side,{recursive:true})
    for(const [name,bytes] of b.files) atomicFile(path.join(side,name),bytes)
    if(!fs.existsSync(orig)) fs.copyFileSync(file,orig,fs.constants.COPYFILE_EXCL)
    if(sha256(fs.readFileSync(orig))!==hash) throw Error('Backup verification failed')
    atomicFile(staged,output)
    verifyArchive(data,fs.readFileSync(staged),expected)
    const info={marker,target:report.target,archiveVersion:version,originalSha256:hash,patchedSha256:sha256(output),bridge:b.folder}
    atomicFile(meta,JSON.stringify(info,null,2)+'\n')
    return {...report,backup:true,staged:true,record:info}
  }
  if(record?.originalSha256!==hash || record.patchedSha256!==sha256(output) || sha256(fs.readFileSync(orig))!==hash) throw Error('Run patch build against this archive first')
  for(const [name,bytes] of b.files) if(!fs.readFileSync(path.join(path.dirname(file),b.folder,name)).equals(bytes)) throw Error('Sidecar hash mismatch')
  const ready=fs.readFileSync(staged)
  verifyArchive(data,ready,expected)
  if(sha256(ready)!==record.patchedSha256) throw Error('Staged archive hash mismatch')
  atomicFile(file,ready)
  try { verifyArchive(data,fs.readFileSync(file),expected) } catch(e) { atomicFile(file,data); throw e }
  return {...report,patched:true,sha256:record.patchedSha256}
}
export function desktopExe(options) {
  const dir=path.dirname(path.dirname(archivePath(options)))
  const candidates=fs.readdirSync(dir).filter(n=>/\.exe$/i.test(n) && !/uninstall|helper|crashpad|update|elevate/i.test(n))
  if(candidates.length!==1) throw Error('Cannot identify a unique Desktop executable')
  return path.join(dir,candidates[0])
}
export function detach(options) {
  if(process.platform!=='win32') throw Error('WMI detach requires Windows')
  const exe=desktopExe(options), asar=archivePath(options)
  patch('build',{asar})
  return {worker:wmiLaunch([process.execPath,path.join(sourceDir,'..','bin','cli.mjs'),'patch-worker',asar,exe]),log:asar+'.dsh-safe-restart.log'}
}
export async function swapWorker(asar,exe,io={}) {
  const list=io.list ?? lookupExe, inspect=io.inspect ?? desktopProcess
  const stop=io.close ?? gracefulClose, wait=io.wait ?? until
  const log=msg=>fs.appendFileSync(asar+'.dsh-safe-restart.log',new Date().toISOString()+' '+msg+'\n')
  const close=async()=>{
    const pids=list(exe)
    for(const pid of pids) {
      const identity=inspect(pid)
      if(identity?.exe.toLowerCase()===exe.toLowerCase() && identity.window) await stop(pid,identity)
    }
    // Tray-only instances can have no main window handle.
    for(const pid of list(exe)) {
      const identity=inspect(pid)
      if(identity?.exe.toLowerCase()===exe.toLowerCase()) await stop(pid,identity)
    }
    await wait(()=>list(exe).length===0,15000,'Desktop processes remain')
    if(pids.length) {
      try { (io.sweep ?? sweepTray)() } catch(e) {log('Tray refresh: '+e.message)}
    }
  }
  const launch=io.launch ?? (()=>spawnDetached(exe,[],{cwd:path.dirname(exe),env:cleanEnvironment()}))
  try {
    await close()
    patch('swap',{asar})
    try {
      await launch()
      await wait(()=>list(exe).some(pid=>inspect(pid)?.window),30000,'No Desktop window')
      log('Window verified')
    } catch(e) {
      // A failed startup may leave a windowless Electron process behind.
      for(const pid of list(exe)) {
        const identity=inspect(pid)
        if(identity?.exe.toLowerCase()===exe.toLowerCase()) await stop(pid,identity)
      }
      patch('revert',{asar})
      await launch()
      log('Rolled back: '+e.message)
    }
  } catch(e) { log('Failed: '+e.message); throw e }
}
