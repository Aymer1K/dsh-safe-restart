window.__ModuleLoader__.load({
  id: 'dsh-safe-restart',
  factory: () => {
    const module = { exports: {} }, exports = module.exports
    function apply(ctx) {
      ctx.effect(() => {
        let zh=true
        try { zh=window.localStorage.getItem('dsh-safe-restart:lang')!=='en' } catch { /* Storage can be unavailable on a custom origin. */ }
        const t = (cn,en) => zh ? cn : en
        const normal=t('重启 DeepSeek Harness','Restart DeepSeek Harness')
        const safe=t('以安全模式重启','Restart in Safe Mode')
        const recover=t('退出安全模式并恢复重启','Restore Normal Mode & Restart')
        const settings=t('插件安全与崩溃恢复','Plugin Safety & Crash Recovery')
        const root=document.createElement('div')
        root.id='dsh-safe-restart-ui'
        document.body.append(root)
        const shadow=root.attachShadow({mode:'open'})
        const el=(tag,label,parent=shadow)=>{
          const node=document.createElement(tag)
          if(label!==null) node.textContent=label
          parent.append(node)
          return node
        }
        el('style',`
:host{all:initial;color-scheme:light dark;font:13px/1.45 system-ui,sans-serif;color:CanvasText;--line:color-mix(in srgb,CanvasText 13%,transparent);--muted:color-mix(in srgb,CanvasText 67%,Canvas);--hover:color-mix(in srgb,currentColor 10%,transparent)}
*{box-sizing:border-box}button{font:inherit;color:inherit;cursor:pointer}button:focus-visible{outline:2px solid color-mix(in srgb,currentColor 52%,transparent);outline-offset:-2px}
.caption,.menu,.toast,.veil,.banner{position:fixed;z-index:2147483646;-webkit-app-region:no-drag;app-region:no-drag}
.caption{top:6px;right:12px;width:34px;height:34px;border:0;border-radius:8px;background:transparent;color:inherit;display:grid;place-items:center}
.caption:hover{background:rgba(127,127,127,.18)}.caption svg{width:15px;height:15px}
.caption[data-isolated=true]::after{content:'';position:absolute;width:6px;height:6px;top:18%;right:20%;border-radius:50%;background:#e1a72c}
.caption:disabled svg{animation:turn 1s linear infinite}@keyframes turn{to{transform:rotate(360deg)}}
.menu,.toast,.panel,.waiting-card{border:1px solid var(--line);background:Canvas;color:CanvasText;border-radius:10px;box-shadow:0 2px 5px #0001,0 10px 28px rgba(0,0,0,.24)}
.menu{padding:4px;min-width:184px;border-radius:9px;background:color-mix(in srgb,Canvas 92%,CanvasText 4%);backdrop-filter:blur(16px) saturate(140%);transform-origin:top right;animation:menu-in 110ms cubic-bezier(.2,0,0,1);outline:0}
@keyframes menu-in{from{opacity:0;transform:translateY(-2px) scale(.97)}to{opacity:1;transform:none}}
.menu button{display:flex;align-items:center;gap:8px;width:100%;text-align:start;background:transparent;border:0;padding:6px 9px;font-size:12.5px;border-radius:6px;outline:0}
.menu button:hover,.menu button:focus-visible,.panel button:hover,.banner button:hover{background:var(--hover)}
.menu button:focus-visible{box-shadow:inset 0 0 0 1px var(--line)}
.menu svg{flex:none}.menu .shield{color:color-mix(in srgb,#bc812e 78%,CanvasText)}.menu .undo{color:color-mix(in srgb,#3d918c 78%,CanvasText)}
.sep{height:1px;background:var(--line);margin:3px 6px}
.toast{right:8px;padding:8px 12px;max-width:min(calc(100vw - 16px),440px);max-height:calc(100vh - 12px);overflow:auto;overflow-wrap:anywhere;z-index:2147483647}
.toast[role=alert]{border-inline-start:4px solid #c46c28;font-weight:600}
.veil{inset:0;background:rgba(0,0,0,.28);backdrop-filter:blur(4px);display:grid;place-items:center}
.banner,.badge,.count{display:inline-flex;align-items:center;gap:5px;border:1px solid var(--line);border-radius:999px}
.banner{right:8px;z-index:2147483645;max-width:calc(100vw - 16px);padding:3px 4px 3px 9px;font-size:12px;color:CanvasText;background:color-mix(in srgb,Canvas 89%,#e1a72c)}
.banner::before,.dot::before{content:'';width:6px;height:6px;border-radius:50%;background:var(--dot,#d69835);flex:none}
.banner button,.panel button{border:1px solid var(--line);background:transparent;border-radius:7px;padding:4px 9px}
.banner button,.row button{border-radius:999px;font-size:12px;white-space:nowrap}.banner button{padding:2px 8px}
.panel{width:min(440px,92vw);max-height:84vh;overflow:auto;padding:16px 18px;border-radius:12px}
.panel header,.section-title,.row,.actions,.badges{display:flex;align-items:center;gap:8px}
.panel header,.row{justify-content:space-between}.panel header{margin-bottom:12px}.panel h2,.waiting-card h2{margin:0;font-size:16px;line-height:1.35}.panel h3{margin:0;font-size:12.5px}
.panel .close{font-size:18px;line-height:1;width:26px;height:26px;padding:0;color:var(--muted);border:0}.panel p{margin:4px 0}
.actions{justify-content:flex-end;margin-top:16px}.panel .danger{color:white;background:#963e20}.panel .danger:hover{background:#793016}
.badges{flex-wrap:wrap;gap:5px}.badge,.count{background:color-mix(in srgb,CanvasText 5%,Canvas);font-size:11.5px;padding:2px 7px}
.badge.amber{background:color-mix(in srgb,#e1a72c 15%,Canvas)}.healthy{--dot:#409c76}.failed{--dot:#c45441}.unknown{--dot:var(--muted)}
.section-title{gap:5px;margin:14px 0 5px}.count{padding:0 5px;font-size:10.5px;color:var(--muted)}
.entries{border:1px solid var(--line);border-radius:8px;overflow:hidden}.row{padding:6px 8px;overflow-wrap:anywhere}.row+.row{border-top:1px solid var(--line)}
.row .primary{background:color-mix(in srgb,#498bb2 13%,Canvas)}.panel .empty,.timestamp{color:var(--muted);font-size:12px}.panel .empty{margin:0;padding:7px 8px}.timestamp{display:block;font-size:11px}
.error{border-inline-start:3px solid #cb6d31;padding-inline-start:6px}
.waiting-card{position:relative;overflow:hidden;width:min(348px,90vw);border-radius:14px;padding:24px 18px 16px;text-align:center;outline:0;animation:menu-in 140ms ease-out}
.spinner{display:block;margin:0 auto 12px;width:38px;height:38px;color:color-mix(in srgb,#5299a7 70%,CanvasText)}
.spinner path{transform-origin:center;animation:turn 1.4s linear infinite}.spinner path+path{opacity:.55;animation:turn 1s linear reverse infinite}
.waiting-card p{margin:6px 0 0;color:var(--muted);font-size:12px}.waiting-card .hint{min-height:1.45em;margin-top:10px;transition:opacity 150ms}.hint:empty{opacity:0}
.progress{position:absolute;bottom:0;left:0;right:0;height:3px;background:var(--line);overflow:hidden}
.progress::after{content:'';display:block;width:42%;height:100%;background:linear-gradient(90deg,transparent,#629ca7,transparent);animation:shimmer 1.7s ease-in-out infinite}
@keyframes shimmer{from{transform:translateX(-100%)}to{transform:translateX(240%)}}
@media(prefers-reduced-motion:reduce){*,*::after{animation:none!important;transition:none!important}}
`)
        const button=el('button',null)
        button.className='caption'
        button.type='button'
        button.setAttribute('aria-haspopup','menu')
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
        svg.setAttribute('viewBox','0 0 16 16')
        svg.setAttribute('aria-hidden','true')
        const path=document.createElementNS(svg.namespaceURI,'path')
        for(const [k,v] of Object.entries({d:'M13.4 8a5.4 5.4 0 1 1-1.58-3.83 M13.4 2.5v3.1h-3.1',fill:'none',stroke:'currentColor','stroke-width':'1.5','stroke-linecap':'round','stroke-linejoin':'round'})) path.setAttribute(k,v)
        svg.append(path); button.append(svg)
        function icon(paths,size=14,viewBox='0 0 16 16'){
          const ns='http://www.w3.org/2000/svg'
          const image=document.createElementNS(ns,'svg')
          for(const [key,value] of Object.entries({viewBox,width:size,height:size,fill:'none',stroke:'currentColor','stroke-width':1.5,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))image.setAttribute(key,String(value))
          for(const d of paths){const arc=document.createElementNS(ns,'path');arc.setAttribute('d',d);image.append(arc)}
          return image
        }
        let state={}, busy=false, disposed=false, menu, veil, toast, banner, timer, panelError
        const overlay=navigator.windowControlsOverlay
        const controller=new AbortController()
        const bounds=()=>button.getBoundingClientRect()
        const positionNotice=(node,top)=>{
          if(node)node.style.top=Math.max(4,Math.min(top,window.innerHeight-node.offsetHeight-6))+'px'
        }
        const positionNotices=()=>{
          const top=bounds().bottom+5
          positionNotice(banner,top)
          positionNotice(toast,banner ? banner.getBoundingClientRect().bottom+4 : top)
        }
        const position=()=>{
          const r=overlay?.getTitlebarAreaRect?.()
          const desktop=overlay?.visible!==false && r?.width>0 && r?.height>0
          Object.assign(button.style,desktop ? {right:Math.max(0,window.innerWidth-(r.x+r.width))+'px',top:r.y+'px',width:'46px',height:'var(--dsh-windows-titlebar-height, 40px)',borderRadius:'0'} : {right:'12px',top:'6px',width:'34px',height:'34px',borderRadius:'8px'})
          if(menu){menu.style.right=button.style.right;menu.style.top=(bounds().bottom+3)+'px'}
          positionNotices()
        }
        const net=async(route,body)=>{
          const req=body===undefined ? {} : {method:'POST',headers:{'content-type':'application/json','x-dsh-safe-restart':'1'},body:JSON.stringify(body)}
          const request=new AbortController(),cancel=()=>request.abort()
          if(controller.signal.aborted)cancel()
          controller.signal.addEventListener('abort',cancel,{once:true})
          const deadline=setTimeout(cancel,route==='restart'?22000:5000)
          try {
            const res=await fetch('/dsh-safe-restart/'+route,{...req,signal:request.signal,cache:'no-store',credentials:'same-origin'})
            if(!res.ok){const error=Error((await res.json().catch(()=>({}))).error || 'HTTP '+res.status);error.http=res.status;throw error}
            return await res.json()
          } finally {clearTimeout(deadline);controller.signal.removeEventListener('abort',cancel)}
        }
        const isolated=()=>state.safeMode || state.quarantined?.length>0
        const refresh=async()=>{
          state=await net('state')
          button.dataset.isolated=String(!!isolated())
          button.title=normal+' · '+t('右键打开恢复菜单','Right-click for recovery')+
            (isolated()?' · '+(state.safeMode?t('安全模式','Safe Mode')+' · ':'')+t('已隔离 ','Quarantined ')+state.quarantined.length:'')
          button.setAttribute('aria-label',button.title)
          if(state.safeMode && !banner){
            banner=el('div',null);banner.className='banner'
            el('span',t('安全模式运行中','Safe Mode active'),banner)
            action(banner,t('恢复并重启','Restore & restart'),()=>restart({restoreNormal:true}))
          } else if(!state.safeMode && banner){banner.remove();banner=null}
          positionNotices()
        }
        const say=(text,persistent=false,role='status')=>{
          toast?.remove();clearTimeout(timer)
          if(disposed)return
          toast=el('div',text);toast.className='toast';toast.setAttribute('role',role)
          positionNotices()
          if(!persistent)timer=setTimeout(()=>{toast?.remove();toast=null},role==='alert'?9000:5000)
        }
        const report=(label,error,persistent=false)=>{
          if(disposed)return
          const message=label+'：'+(error?.message || String(error))
          console.warn('[dsh-safe-restart]',message)
          say(message,persistent,'alert')
        }
        const closeMenu=()=>{menu?.remove();menu=null;button.setAttribute('aria-expanded','false')}
        const closePanel=()=>{veil?.remove();veil=null;button.focus()}
        let waiting, hint, hintTimer, pollTimer, restartRun=0
        function showWaiting(flags){
          const [title,subtitle]=flags.safeMode
            ? [t('正在以安全模式重启','Restarting in Safe Mode'),t('正在临时停用第三方插件并重新启动，请稍候','Temporarily disabling third-party plugins and restarting. Please wait.')]
            : flags.restoreNormal
              ? [t('正在恢复正常模式并重启','Restoring Normal Mode'),t('正在还原全部插件配置并重新启动，请稍候','Restoring your plugin configuration and restarting. Please wait.')]
              : [t('正在重启 DeepSeek Harness','Restarting DeepSeek Harness'),t('正在安全保存状态并重新启动应用，请稍候','Saving the current state and restarting the app. Please wait.')]
          busy=true;button.disabled=true;closeMenu()
          clearTimeout(timer);toast?.remove();toast=null
          waiting=el('div',null);waiting.className='veil'
          const card=el('section',null,waiting);card.className='waiting-card';card.tabIndex=-1
          card.setAttribute('role','status');card.setAttribute('aria-labelledby','dsh-restart-title')
          const rings=icon(['M16 3a13 13 0 1 1-12.1 17.8','M16 8a8 8 0 1 0 7.3 11.2'],38,'0 0 32 32')
          rings.setAttribute('class','spinner');card.append(rings)
          el('h2',title,card).id='dsh-restart-title'
          el('p',subtitle,card)
          hint=el('p','',card);hint.className='hint'
          el('div',null,card).className='progress'
          card.focus()
          hintTimer=setTimeout(()=>{hint.textContent=t('正在等待新实例就绪','Waiting for the new instance')},2000)
        }
        function paintPause(ms=650){
          if(!window.requestAnimationFrame || document.visibilityState==='hidden')return
          return new Promise(resolve=>{
            // A hidden/minimized window may stop delivering animation frames.
            let settle
            const fallback=setTimeout(finish,ms+150)
            const frame=window.requestAnimationFrame(()=>{settle=setTimeout(finish,ms)})
            function finish(){window.cancelAnimationFrame(frame);clearTimeout(fallback);clearTimeout(settle);resolve()}
          })
        }
        async function failRestart(reason){
          clearTimeout(hintTimer)
          if(waiting && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
            const fade=waiting.animate?.([{opacity:1},{opacity:0}],{duration:100,fill:'forwards'})
            await fade?.finished.catch(()=>{})
          }
          waiting?.remove();waiting=null;hint=null
          busy=false;button.disabled=false
          if(!disposed){button.focus();report('重启失败',reason)}
        }
        function poll(id,run){
          const deadline=Date.now()+90000
          const current=()=>!disposed && run===restartRun
          let lastFailure
          async function check(){
            if(!current())return
            try{
              const next=await net('state')
              if(!current())return
              if(next.bootId && next.bootId!==id){
                clearTimeout(hintTimer)
                if(hint){
                  hint.textContent=t('服务已就绪，正在刷新界面','Service ready. Refreshing the page.')
                  await paintPause(120)
                }
                if(current())window.location.reload()
                return
              }
              lastFailure=null
            }catch(e){
              if(!current())return
              if(waiting && e.message!==lastFailure)report('等待重启时连接失败',e)
              lastFailure=e.message
            }
            if(Date.now()<deadline)pollTimer=setTimeout(check,450)
            else if(waiting)await failRestart('未检测到新进程，请查看 relaunch.log')
          }
          pollTimer=setTimeout(check,450)
        }
        const restart=async(flags)=>{
          if(busy)return
          const run=++restartRun
          clearTimeout(pollTimer)
          showWaiting(flags)
          let sent=false
          try {
            await paintPause()
            if(disposed)return
            if(!state.bootId)await refresh()
            if(disposed)return
            sent=true
            await net('restart',flags)
          } catch(e) {
            if(disposed)return
            await failRestart(e)
            // The old host can close the connection before delivering its reply.
            if(!sent || e.http)return
          }
          if(!disposed && run===restartRun)poll(state.bootId,run)
        }
        const action=(parent,label,fn)=>{
          const b=el('button',label,parent);b.type='button';b.onclick=fn;return b
        }
        function panelShell(role,title){
          const panel=el('section',null,veil);panel.className='panel'
          panel.setAttribute('role',role);panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label',title)
          const header=el('header',null,panel)
          el('h2',title,header)
          const close=action(header,'×',closePanel)
          close.className='close';close.setAttribute('aria-label',t('关闭','Close'))
          return {panel,close}
        }
        function confirmSafeMode() {
          closeMenu()
          if(veil || busy)return
          veil=el('div',null);veil.className='veil'
          const {panel}=panelShell('alertdialog',safe)
          const explanation=el('p',t('安全模式会临时停用全部第三方插件（会话、账号与模型配置不受影响）。之后可通过右键 ↻ 选择「退出安全模式并恢复重启」，或右下角托盘菜单，或命令 node bin/cli.mjs safe-mode off 恢复。','Safe Mode temporarily disables all third-party plugins. Sessions, accounts and model settings are preserved. To restore them, right-click ↻ and choose Restore Normal Mode & Restart, use the system tray menu, or run node bin/cli.mjs safe-mode off.'),panel)
          explanation.id='dsh-safe-mode-explanation';panel.setAttribute('aria-describedby',explanation.id)
          const actions=el('div',null,panel);actions.className='actions'
          action(actions,safe,()=>{closePanel();return restart({safeMode:true})}).className='danger'
          action(actions,t('取消','Cancel'),closePanel).focus()
        }
        async function openPanel() {
          closeMenu()
          if(!veil){veil=el('div',null);veil.className='veil';veil.onclick=e=>{if(e.target===veil)closePanel()}}
          const opened=veil
          try {await refresh()} catch(e){panelError=e.message;report('读取恢复状态失败',e)}
          if(veil!==opened || disposed)return
          veil.replaceChildren()
          const {panel,close}=panelShell('dialog',settings);close.focus()
          const badges=el('div',null,panel);badges.className='badges'
          const badge=(label,style='')=>{el('span',label,badges).className=('badge '+style).trim()}
          badge(state.mode==='desktop'?t('桌面端','Desktop'):t('网页端','Web'))
          badge(state.safeMode?t('安全模式','Safe Mode'):t('普通模式','Normal Mode'),state.safeMode?'amber':'')
          const health={healthy:t('运行健康','Healthy'),pending:t('启动中','Starting'),failed:t('启动失败','Failed'),restarting:t('重启中','Restarting')}
          badge(health[state.bootHealth] ?? t('状态未知','Health unknown'),'dot '+(state.bootHealth || 'unknown'))
          badge(state.shellPatchIpc?t('托盘补丁已连接','Tray patch connected'):t('托盘补丁未连接','Tray patch disconnected'))
          badge(zh?'连续失败 '+(state.consecutiveFailures ?? '—')+' 次':'Consecutive failures '+(state.consecutiveFailures ?? '—'))
          if(panelError || state.profileError)el('p',panelError || state.profileError,panel).className='error'
          const section=(label,items,render,empty=t('暂无','None'))=>{
            const title=el('div',null,panel);title.className='section-title'
            el('h3',label,title);el('span',String(items?.length ?? 0),title).className='count'
            const entries=el('div',null,panel);entries.className='entries'
            if(!items?.length){el('p',empty,entries).className='empty';return}
            for(const item of items){const row=el('div',null,entries);row.className='row';render(row,item)}
          }
          const change=(row,label,route,body)=>action(row,label,async e=>{
            e.currentTarget.disabled=true;panelError=null
            try {await net(route,body)} catch(err){panelError=err.message;report('恢复操作失败',err)}
            if(veil===opened)await openPanel()
          })
          section(t('已启用的第三方插件','Active third-party bundles'),state.bundles?.filter(n=>!n.startsWith('@deepseek-ai/') && n!=='dsh-safe-restart'),(row,bundle)=>{
            el('span',bundle,row);change(row,t('禁用','Disable'),'quarantine',{bundle,action:'disable'})
          })
          section(t('已隔离插件','Quarantined bundles'),state.quarantined,(row,bundle)=>{
            el('span',bundle,row);change(row,t('恢复','Restore'),'quarantine',{bundle,action:'restore'}).className='primary'
          })
          const reasons={
            'before-install':t('安装前备份','Before installation'),'safe-mode-on':t('开启安全模式前','Before entering Safe Mode'),
            'safe-mode-off':t('退出安全模式前','Before leaving Safe Mode'),'restore-normal':t('恢复正常模式前','Before restoring Normal Mode'),
            'quarantine-disable':t('隔离插件前','Before quarantine'),'quarantine-restore':t('恢复插件前','Before restoring a plugin'),
            'quarantine-restore-all':t('恢复全部插件前','Before restoring all plugins'),'before-rollback':t('回滚配置前','Before rollback'),
            'safe-boot-guard':t('自动安全启动前','Before automatic Safe Mode'),'before-rescue':t('修复配置前','Before profile repair'),
            'rescue-isolation':t('救援隔离前','Before rescue isolation')
          }
          const timestamp=at=>new Date(at).toLocaleString(zh?'zh-CN':'en',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'})
          section(t('配置快照','Configuration snapshots'),state.snapshots,(row,s)=>{
            const detail=el('div',null,row)
            el('span',reasons[s.reason] ?? s.reason,detail)
            el('time',timestamp(s.at),detail).className='timestamp'
            change(row,t('回滚','Roll back'),'snapshot/restore',{snapshotId:s.id})
          })
          section(t('最近崩溃诊断','Recent crash diagnoses'),state.recentCrashes,(row,c)=>el('span',[timestamp(c.at),c.category,c.bundle].filter(Boolean).join(' · '),row),t('暂无崩溃记录','No recent crashes'))
        }
        const showMenu=e=>{
          e.preventDefault()
          if(busy || veil)return
          if(menu){closeMenu();return}
          menu=el('div',null);menu.className='menu';menu.setAttribute('role','menu');menu.tabIndex=-1
          const item=(label,d,fn,tint='')=>{
            const b=action(menu,label,fn);b.setAttribute('role','menuitem')
            const glyph=icon([d]);glyph.setAttribute('class',tint);b.prepend(glyph)
          }
          item(normal,path.getAttribute('d'),()=>restart({}))
          item(safe,'M8 1.5 13 3.6v3.7c0 3.2-2.1 5.3-5 7.1-2.9-1.8-5-3.9-5-7.1V3.6Z',confirmSafeMode,'shield')
          if(isolated())item(recover,'M6 3 2.5 6.5 6 10 M3 6.5h6a4 4 0 0 1 0 8',()=>restart({restoreNormal:true}),'undo')
          const separator=el('div',null,menu);separator.className='sep';separator.setAttribute('role','separator')
          item(settings,'M2 4.5h6m3 0h3M2 11.5h2m3 0h7 M8 2.5v4m-3 3v4',()=>{panelError=null;openPanel()})
          button.setAttribute('aria-expanded','true');position();menu.focus()
        }
        button.title=normal;button.onclick=()=>restart({});button.oncontextmenu=showMenu
        const outside=e=>{if(menu && !e.composedPath().includes(menu) && !e.composedPath().includes(button))closeMenu()}
        const keys=e=>{
          if(waiting && e.key==='Tab'){e.preventDefault();return}
          if(e.key==='Escape' && (veil || menu)){e.preventDefault();e.stopPropagation();if(veil)closePanel();else {closeMenu();button.focus()}}
          if(menu && ['ArrowDown','ArrowUp'].includes(e.key)){
            e.preventDefault();e.stopPropagation()
            const items=Array.from(menu.querySelectorAll('button:not(:disabled)'))
            const index=items.indexOf(shadow.activeElement),step=e.key==='ArrowDown'?1:-1
            const next=index<0 ? (step===1?0:items.length-1) : (index+step+items.length)%items.length
            items[next].focus()
          }
          if(veil && e.key==='Tab'){
            const items=Array.from(veil.querySelectorAll('button:not(:disabled)')),first=items[0],last=items.at(-1)
            if(!items.includes(shadow.activeElement) || (e.shiftKey && shadow.activeElement===first) || (!e.shiftKey && shadow.activeElement===last)){e.preventDefault();(e.shiftKey?last:first)?.focus()}
          }
        }
        position()
        overlay?.addEventListener('geometrychange',position);window.addEventListener('resize',position)
        document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',keys,true)
        refresh().then(()=>{
          if(disposed || busy)return
          if(state.bootHealth==='restarting'){
            showWaiting({});poll(state.bootId,++restartRun)
          } else return net('health',{bootId:state.bootId})
        }).catch(e=>report('连接插件失败',e))
        return ()=>{
          disposed=true;controller.abort();clearTimeout(timer);clearTimeout(hintTimer);clearTimeout(pollTimer);root.remove()
          overlay?.removeEventListener('geometrychange',position);window.removeEventListener('resize',position)
          document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',keys,true)
        }
      })
    }
    exports.apply=apply
    exports.inject=[]
    return module.exports
  }
})
