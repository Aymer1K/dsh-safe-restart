import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ProfileStore, core, plugin } from '../lib/profile-store.mjs'
import { integrity, pack } from '../lib/asar.mjs'
export const a='@demo/alpha', b='beta-addon'
export function fixture(t,profile='desktop') {
  const home=fs.mkdtempSync(path.join(os.tmpdir(),'dsh-safe-restart-test-'))
  t.after(()=>fs.rmSync(home,{recursive:true,force:true,maxRetries:4,retryDelay:75}))
  const store=new ProfileStore({home,profile})
  fs.mkdirSync(store.dir,{recursive:true})
  const manifest={name:'fixture',dependencies:{[a]:'1.0.0'},dsh:{profile:{bundles:[...core,a,b,plugin]}}}
  const pkg=Buffer.from('\ufeff'+JSON.stringify(manifest,null,4)+'\r\n')
  const yaml=Buffer.from(['# custom overrides','- insert:',"    - id: alpha","      name: '@demo/alpha'",'      config:','        example: |-','          # literal','          - name: beta-addon','    - id: beta-addon','      name: beta-addon','    - id: keep',"      name: '@deepseek-ai/dsh-base'",'- id: beta-addon','  disabled: false',''].join('\r\n'))
  fs.writeFileSync(path.join(store.dir,'package.json'),pkg)
  fs.writeFileSync(path.join(store.dir,'cordis.patch.yml'),yaml)
  return {home,store,pkg,yaml,manifest}
}
export const main = `"use strict";
class DesktopBackend {
 start(entry) {
  const child = spawn(this.node, [ ...entry, this.runtimeDir, this.projectDir ], {
    cwd: this.projectDir,
    env: desktopNodeEnvironment(this.node, void 0, this.environment),
    stdio: ["ignore", "pipe", "pipe", "ipc"]
  });
  this.child = child;
  child.on("message", (message) => {
    if (typeof message === "object" && message !== null && "type" in message && message.type === "plugin-operation") {
      this.operation=message;
    }
  });
 }
}
var DesktopTray = class {
 options;
 tray;
 constructor(options) {
  this.options = options;
  const tray = new Tray(nativeImage.createFromPath(options.iconPath));
  this.tray = tray;
  tray.on("click", () => { options.open(); });
  this.relabel();
 }
 relabel() {
  const tray = this.tray;
  if (tray === void 0) return;
  const { messages } = this.options.locale();
  tray.setToolTip(messages.aboutProduct);
  tray.setContextMenu(Menu.buildFromTemplate([
   { label: messages.openApplication, click: () => { this.options.open(); } },
   { type: "separator" },
   { label: messages.quitApplication, click: () => { this.options.quit(); } }
  ]));
 }
 dispose() {
  const tray = this.tray;
  this.tray = void 0;
  tray?.destroy();
 }
};
let tray, quitting=false, skipQuitConfirmation=false;
function quitWithoutConfirmation() { skipQuitConfirmation=true; app.quit(); }
function finishQuit() { quitting=true; tray?.dispose(); backend.close(); app.quit(); }
function nativeRelaunch() { if (quitting) return; app.relaunch(); quitWithoutConfirmation(); }
function startTray() {
 tray = new DesktopTray({
  iconPath: trayIconPath,
  locale: currentDesktopLocale,
  open: () => { focusPrimaryWindow(); },
  quit: () => { app.quit(); }
 });
}
`
export function archive(home,source=main) {
  const resources=path.join(home,'install','resources')
  fs.mkdirSync(resources,{recursive:true})
  const payloads=[],files={}
  let offset=0
  function file(dir,key,data) {
    const buf=Buffer.from(data)
    dir[key]={size:buf.length,offset:String(offset),integrity:integrity(buf,256)}
    payloads.push(buf);offset+=buf.length
  }
  file(files,'package.json','{"name":"dsh-desktop","version":"0.2.3-alpha.2"}')
  files.lib={files:{}}
  file(files.lib.files,'main.js',source)
  file(files.lib.files,'other.js','const binary = "🐋";')
  file(files,'image.dat',Buffer.from([0,255,0,128,1]))
  files.alias={link:'lib/other.js'}
  files.native={size:12,unpacked:true}
  const raw=pack({files},Buffer.concat(payloads))
  const asar=path.join(resources,'app.asar')
  fs.writeFileSync(asar,raw)
  return {asar,raw}
}
