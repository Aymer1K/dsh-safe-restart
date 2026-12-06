#!/usr/bin/env node
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { ProfileStore, bundlesOf, plugin } from '../lib/profile-store.mjs'
import { install, mode, quarantine, rescue, status } from '../lib/safe-boot.mjs'
import { desktopExe, detach, patch, swapWorker } from '../lib/shell-patcher.mjs'

const help = `dsh-safe-restart — DeepSeek Harness restart and recovery

Usage
  dsh-safe-restart status [--install=<dir>]
  dsh-safe-restart safe-mode on|off
  dsh-safe-restart quarantine list|disable <bundle>|restore <bundle>|restore-all
  dsh-safe-restart rescue
  dsh-safe-restart install-profile
  dsh-safe-restart patch status|dry-run|build|swap|detach|revert --install=<dir>
  dsh-safe-restart patch status|dry-run|build|swap|detach|revert --asar=<file>

Profile commands accept --profile=desktop|web (default desktop).
DSH_HOME selects the DSH data directory. Close DSH before offline profile edits
or manual archive swaps. Use patch detach for a supervised Windows swap.
Patch commands also accept DSH_INSTALL or the current Desktop installation directory.
`
function registration(store) {
  const local=fileURLToPath(new URL('../',import.meta.url))
  // Check every profile path through the store before creating a package junction.
  bundlesOf(store.readPair())
  const modules=path.join(store.dir,'node_modules'), target=path.join(modules,plugin)
  if(fs.lstatSync(modules,{throwIfNoEntry:false})?.isSymbolicLink()) throw Error('Linked node_modules directory refused')
  const old=fs.lstatSync(target,{throwIfNoEntry:false})
  if(old && fs.realpathSync(target)!==fs.realpathSync(local)) throw Error('Another copy is already installed in this profile')
  let created=false
  try {
    if(!old) {
      fs.mkdirSync(modules,{recursive:true})
      fs.symlinkSync(local,target,process.platform==='win32'?'junction':'dir')
      created=true
    }
    return install(store,path.resolve(local))
  } catch(e) { if(created) fs.unlinkSync(target);throw e }
}

async function main(args) {
  if(!args.length || args.includes('--help') || args.includes('-h')) {process.stdout.write(help);return}
  const options={}, words=[]
  for(const arg of args) {
    if(!arg.startsWith('--')) {words.push(arg);continue}
    const match=arg.match(/^--(profile|install|asar)=(.+)$/)
    if(!match || Object.hasOwn(options,match[1])) throw Error('Invalid option '+arg)
    options[match[1]]=match[2]
  }
  const [command,action,value,...extra]=words
  if(extra.length) throw Error('Too many arguments')
  if(command==='patch-worker') {
    if(!action || !value || path.resolve(value).toLowerCase()!==desktopExe({asar:action}).toLowerCase()) throw Error('Unexpected swap target')
    const stage=patch('dry-run',{asar:action})
    if(!stage.backup || !stage.staged || !stage.record) throw Error('No verified staged archive')
    await swapWorker(action,value)
    return
  }
  if(command==='patch') {
    if(value) throw Error('Unexpected patch argument')
    return action==='detach'?detach(options):patch(action,options)
  }
  const store=new ProfileStore(options)
  if(command==='status' && !action) return {...status(store),...(options.install || options.asar?{shell:patch('status',options)}:{})}
  if(command==='install-profile' && !action) return registration(store)
  if(command==='rescue' && !action) return rescue(store)
  if(command==='safe-mode' && ['on','off'].includes(action) && !value) {mode(store,action==='on');return status(store)}
  if(command==='quarantine') {
    if(action==='list' && !value) return status(store).quarantined
    if((action==='restore-all' && !value) || (['disable','restore'].includes(action) && value)) {quarantine(store,action,value);return status(store)}
  }
  throw Error('Invalid command. Run dsh-safe-restart --help.')
}
try {
  const result=await main(process.argv.slice(2))
  if(result!==undefined) console.log(JSON.stringify(result,null,2))
} catch(e) {console.error('dsh-safe-restart: '+e.message);process.exitCode=1}
