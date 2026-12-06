import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import {setTimeout as delay} from 'node:timers/promises'
import {until} from '../lib/relaunch.mjs'

class Element extends EventTarget {
  constructor(tag){super();this.tag=tag;this.style={};this.dataset={};this.attributes={};this.children=[];this.textContent=''}
  append(node){node.parent=this;this.children.push(node)}
  prepend(node){node.parent=this;this.children.unshift(node)}
  attachShadow(){this.shadowRoot=new Element('shadow');return this.shadowRoot}
  setAttribute(k,v){this.attributes[k]=v}
  getAttribute(k){return this.attributes[k] ?? null}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this)}
  replaceChildren(){this.children=[]}
  focus(){let p=this.parent;while(p?.parent)p=p.parent;if(p)p.activeElement=this}
  get firstElementChild(){return this.children[0]}
  get offsetHeight(){return 34}
  querySelectorAll(selector){
    assert.equal(selector,'button:not(:disabled)')
    return find(this,n=>n.tag==='button' && !n.disabled)
  }
  getBoundingClientRect(){return {bottom:Number.parseInt(this.style.top)+34}}
}
function find(node,test){return [node,...node.children.flatMap(child=>find(child,()=>true))].filter(test)}
async function mount(t,{desktop=false,zh=false,lang=null,isolated=false,intercept}={}){
  const document=new EventTarget(),window=new EventTarget()
  document.body=new Element('body');document.documentElement={lang:zh?'zh-CN':'en-US'}
  document.createElement=tag=>new Element(tag)
  document.createElementNS=(ns,tag)=>Object.assign(new Element(tag),{namespaceURI:ns})
  let loader,cleanup,reloads=0,rect={x:0,y:0,width:862,height:40}
  window.innerWidth=1000;window.innerHeight=700;window.location={reload:()=>{reloads++}}
  window.localStorage={getItem:key=>key==='dsh-safe-restart:lang'?lang:null}
  window.__ModuleLoader__={load:mod=>{loader=mod}}
  const overlay=Object.assign(new EventTarget(),{visible:true,getTitlebarAreaRect:()=>rect})
  const state={mode:desktop?'desktop':'web',bootId:'one',bootHealth:'healthy',consecutiveFailures:0,shellPatchIpc:desktop,
    safeMode:isolated,quarantined:isolated?['demo-b']:[],bundles:['@deepseek-ai/dsh-base','dsh-safe-restart','demo-a'],
    snapshots:[{id:'id',at:'2026-12-04',reason:'before-install'}],recentCrashes:[]}
  const calls=[],warnings=[],postHeaders=[]
  let resumed=false
  const fetch=async(url,opts)=>{
    const route=url.replace('/dsh-safe-restart/',''),body=opts.body&&JSON.parse(opts.body)
    calls.push({route,body})
    if(opts.method==='POST')postHeaders.push(opts.headers)
    const override=intercept?.(route)
    if(override)return override
    if(route==='restart')resumed=true
    if(route==='quarantine'){
      if(body.action==='disable'){state.quarantined.push(body.bundle);state.bundles=state.bundles.filter(n=>n!==body.bundle)}
      else{state.quarantined=state.quarantined.filter(n=>n!==body.bundle);state.bundles.push(body.bundle)}
    }
    return {ok:true,json:async()=>route==='state'?{...state,bootId:resumed?'two':'one'}:{ok:true}}
  }
  const context={window,document,console:{warn:(...args)=>warnings.push(args)},navigator:{language:'en-US',windowControlsOverlay:desktop?overlay:undefined},AbortController,fetch,setTimeout,clearTimeout}
  vm.runInNewContext(fs.readFileSync(new URL('../client.js',import.meta.url),'utf8'),context)
  assert.equal(loader.id,'dsh-safe-restart')
  const mod=loader.factory();assert.equal(mod.inject.length,0)
  mod.apply({effect:fn=>{cleanup=fn()}})
  t.after(cleanup);await delay(0)
  t.after(()=>{for(const headers of postHeaders){assert.equal(headers['x-dsh-safe-restart'],'1');assert.equal(headers['content-type'],'application/json')}})
  const shadow=document.body.firstElementChild.shadowRoot,caption=shadow.children.find(n=>n.className==='caption')
  const select=label=>find(shadow,n=>n.textContent===label)[0]
  const menu=()=>{let prevented=false;caption.oncontextmenu({preventDefault:()=>{prevented=true}});assert.ok(prevented)}
  const key=(key,shiftKey=false)=>document.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}),{key,shiftKey}))
  return {caption,shadow,menu,select,calls,state,key,warnings,window,reloads:()=>reloads,geometry:r=>{rect=r;overlay.dispatchEvent(new Event('geometrychange'))}}
}
test('desktop overlay geometry follows caption controls, left click restarts directly and reloads new boot',async t=>{
  const {caption,calls,reloads,geometry}=await mount(t,{desktop:true})
  assert.equal(caption.style.right,'138px');assert.equal(caption.style.width,'46px')
  assert.match(caption.style.height,/--dsh-windows-titlebar-height/)
  assert.equal(caption.firstElementChild.tag,'svg')
  assert.equal(caption.firstElementChild.getAttribute('viewBox'),'0 0 16 16')
  const glyph=caption.firstElementChild.firstElementChild
  assert.equal(glyph.getAttribute('d'),'M13.4 8a5.4 5.4 0 1 1-1.58-3.83 M13.4 2.5v3.1h-3.1')
  assert.equal(glyph.getAttribute('stroke-width'),'1.5')
  geometry({x:10,y:3,width:890,height:40});assert.equal(caption.style.right,'100px');assert.equal(caption.style.top,'3px')
  assert.deepEqual(calls.map(c=>c.route),['state','health'])
  await Promise.all([caption.onclick(),caption.onclick()])
  assert.ok(caption.disabled)
  assert.deepEqual(calls.filter(c=>c.route==='restart'),[{route:'restart',body:{}}])
  await until(()=>reloads()===1,2500,'Page did not reload')
})
test('browser menu, Chinese localization and recovery operations',async t=>{
  const {caption,shadow,menu,select,calls}=await mount(t,{zh:true})
  assert.equal(caption.style.right,'12px');assert.equal(caption.style.top,'6px')
  assert.equal(caption.style.width,'34px');assert.equal(caption.style.borderRadius,'8px')
  assert.equal(caption.dataset.isolated,'false');menu()
  assert.deepEqual(find(shadow,n=>n.attributes.role==='menuitem').map(n=>n.textContent),['重启 DeepSeek Harness','以安全模式重启','插件安全与崩溃恢复'])
  select('插件安全与崩溃恢复').onclick();await delay(0)
  assert.ok(find(shadow,n=>n.attributes.role==='dialog').length)
  assert.ok(select('连续失败 0 次'));assert.ok(select('已启用的第三方插件'))
  assert.equal(select('网页端').className,'badge');assert.equal(select('运行健康').className,'badge dot healthy')
  assert.equal(select('已启用的第三方插件').parent.children[1].textContent,'1')
  assert.ok(select('安装前备份'));assert.ok(select('配置快照'));assert.ok(select('暂无崩溃记录'))
  let change=select('禁用');await change.onclick({currentTarget:change})
  assert.equal(caption.dataset.isolated,'true');assert.match(caption.title,/已隔离 1/)
  change=select('恢复');await change.onclick({currentTarget:change})
  assert.equal(change.className,'primary')
  assert.equal(caption.dataset.isolated,'false')
  change=select('回滚');await change.onclick({currentTarget:change})
  assert.deepEqual(calls.filter(c=>['quarantine','snapshot/restore'].includes(c.route)).map(c=>c.body),[
    {action:'disable',bundle:'demo-a'},{action:'restore',bundle:'demo-a'},{snapshotId:'id'}
  ])
  select('×').onclick();assert.equal(find(shadow,n=>n.attributes.role==='dialog').length,0)
})
for(const [label,flags] of [['Restart in Safe Mode',{safeMode:true}],['Restore Normal Mode & Restart',{restoreNormal:true}]]){
  test('isolated English menu submits '+label,async t=>{
    const {caption,menu,shadow,calls}=await mount(t,{isolated:true,lang:'en'})
    assert.match(caption.title,/Safe Mode/);assert.equal(caption.dataset.isolated,'true')
    menu();await find(shadow,n=>n.attributes.role==='menuitem' && n.textContent===label)[0].onclick()
    if(flags.safeMode){
      assert.equal(calls.filter(c=>c.route==='restart').length,0)
      await find(shadow,n=>n.tag==='button' && n.textContent===label)[0].onclick()
    }
    assert.deepEqual(calls.find(c=>c.route==='restart').body,flags)
  })
}
test('English system locale defaults to Chinese; safe-mode confirmation traps focus and cancellation sends nothing',async t=>{
  const {shadow,menu,select,key,calls,caption}=await mount(t)
  function open(){
    menu();select('以安全模式重启').onclick()
    const dialog=find(shadow,n=>n.attributes.role==='alertdialog')[0]
    assert.ok(dialog)
    assert.match(find(dialog,n=>n.tag==='p')[0].textContent,/右键 ↻.*托盘菜单.*node bin\/cli\.mjs safe-mode off/)
    assert.equal(shadow.activeElement,select('取消'))
    return find(dialog,n=>n.className==='danger')[0]
  }
  open()
  assert.equal(key('Tab'),false);assert.equal(shadow.activeElement,select('×'))
  assert.equal(key('Tab',true),false);assert.equal(shadow.activeElement,select('取消'))
  key('Escape');assert.equal(shadow.activeElement,caption)
  open();select('取消').onclick()
  assert.ok(!calls.some(c=>c.route==='restart'))
  await open().onclick()
  assert.deepEqual(calls.filter(c=>c.route==='restart'),[{route:'restart',body:{safeMode:true}}])
})
test('safe-mode banner restores immediately without opening a dialog',async t=>{
  const {select,calls,shadow,menu}=await mount(t,{isolated:true})
  assert.ok(select('安全模式运行中'))
  menu();assert.ok(select('退出安全模式并恢复重启'));menu()
  await select('恢复并重启').onclick()
  assert.ok(!find(shadow,n=>n.attributes.role==='alertdialog').length)
  assert.deepEqual(calls.filter(c=>c.route==='restart'),[{route:'restart',body:{restoreNormal:true}}])
})
for(const failure of ['HTTP','network'])test(failure+' restart failure warns and displays the reason below the caption',async t=>{
  const reason=failure==='HTTP'?'拒绝访问':'连接中断'
  const {caption,shadow,warnings,window}=await mount(t,{intercept:route=>{
    if(route!=='restart')return
    if(failure==='network')throw Error(reason)
    return {ok:false,status:403,json:async()=>({error:reason})}
  }})
  const pending=caption.onclick()
  assert.ok(find(shadow,n=>n.className==='waiting-card').length)
  await pending
  assert.equal(find(shadow,n=>n.className==='waiting-card').length,0)
  assert.equal(caption.disabled,false)
  const toast=find(shadow,n=>n.attributes.role==='alert')[0]
  assert.equal(toast.textContent,'重启失败：'+reason)
  assert.deepEqual(warnings,[['[dsh-safe-restart]',toast.textContent]])
  assert.ok(parseInt(toast.style.top)>caption.getBoundingClientRect().bottom)
  assert.ok(parseInt(toast.style.top)+toast.offsetHeight<window.innerHeight)
})
test('failed mount heartbeat surfaces a Chinese warning toast',async t=>{
  const {shadow,warnings}=await mount(t,{intercept:route=>{if(route==='health')throw Error('心跳失败')}})
  assert.match(find(shadow,n=>n.attributes.role==='alert')[0].textContent,/连接插件失败：心跳失败/)
  assert.equal(warnings[0][0],'[dsh-safe-restart]')
})
for(const isolated of [false,true])test('pointer menu focuses its container; arrows skip separator and wrap, isolated='+isolated,async t=>{
  const {caption,shadow,menu,key}=await mount(t,{isolated,lang:isolated?'en':null})
  menu()
  const popup=shadow.activeElement
  assert.equal(popup.getAttribute('role'),'menu');assert.equal(popup.tabIndex,-1)
  const items=popup.querySelectorAll('button:not(:disabled)')
  const last=items.at(-1)
  assert.equal(last.textContent,isolated?'Plugin Safety & Crash Recovery':'插件安全与崩溃恢复')
  assert.equal(popup.children.at(-2).getAttribute('role'),'separator')
  assert.equal(items.length,isolated?4:3)
  for(const item of items){
    const icon=item.firstElementChild
    assert.equal(icon.tag,'svg');assert.equal(icon.getAttribute('width'),'14')
    assert.equal(icon.getAttribute('height'),'14');assert.equal(icon.firstElementChild.tag,'path')
  }
  key('ArrowDown');assert.equal(shadow.activeElement,items[0])
  key('ArrowUp');assert.equal(shadow.activeElement,last)
  key('ArrowUp');assert.equal(shadow.activeElement,items.at(-2))
  key('Escape');assert.equal(shadow.activeElement,caption)
  menu();key('ArrowUp');assert.equal(shadow.activeElement.textContent,last.textContent)
  key('Escape');assert.equal(caption.getAttribute('aria-expanded'),'false')
})
for(const [label,title,subtitle,flags] of [
  ['重启 DeepSeek Harness','正在重启 DeepSeek Harness','正在安全保存状态并重新启动应用，请稍候',{}],
  ['以安全模式重启','正在以安全模式重启','正在临时停用第三方插件并重新启动，请稍候',{safeMode:true}],
  ['退出安全模式并恢复重启','正在恢复正常模式并重启','正在还原全部插件配置并重新启动，请稍候',{restoreNormal:true}]
])test('restart card appears before POST: '+label,async t=>{
  const {shadow,menu,select,calls}=await mount(t,{isolated:true})
  menu()
  let pending=select(label).onclick()
  if(flags.safeMode){
    assert.equal(find(shadow,n=>n.className==='waiting-card').length,0)
    pending=find(shadow,n=>n.className==='danger')[0].onclick()
  }
  const card=find(shadow,n=>n.className==='waiting-card')[0]
  assert.equal(card.getAttribute('role'),'status')
  assert.ok(find(card,n=>n.textContent===title).length)
  assert.ok(find(card,n=>n.textContent===subtitle).length)
  assert.equal(find(card,n=>n.tag==='path').length,2)
  assert.ok(find(card,n=>n.className==='progress').length)
  assert.ok(!calls.some(c=>c.route==='restart'))
  await pending
  assert.deepEqual(calls.find(c=>c.route==='restart').body,flags)
})
test('delayed handoff shows a waiting hint, then paints the ready hint before reload',async t=>{
  let ready=false
  const {caption,select,reloads,window}=await mount(t,{intercept:route=>{
    if(route==='state')return {ok:true,json:async()=>({bootId:ready?'new':'old'})}
  }})
  let frames=0
  window.requestAnimationFrame=fn=>setTimeout(()=>{frames++;fn()},0)
  window.cancelAnimationFrame=clearTimeout
  const pending=caption.onclick()
  assert.ok(select('正在重启 DeepSeek Harness'))
  await pending
  assert.equal(frames,1)
  await until(()=>select('正在等待新实例就绪'),3500,'Missing slow-handoff hint')
  ready=true
  await until(()=>reloads()===1,2000,'Missing page reload')
  assert.ok(select('服务已就绪，正在刷新界面'))
  assert.equal(frames,2)
})
