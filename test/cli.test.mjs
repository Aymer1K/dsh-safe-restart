import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {fixture,archive,a} from '../test-support/fixtures.mjs'

const cli=fileURLToPath(new URL('../bin/cli.mjs',import.meta.url))
function run(home,...args){
  const r=spawnSync(process.execPath,[cli,...args],{encoding:'utf8',env:{...process.env,DSH_HOME:home}})
  assert.equal(r.status,0,r.stderr)
  return JSON.parse(r.stdout)
}
test('CLI profile lifecycle, rescue and local registration work offline',t=>{
  const {home,store}=fixture(t,'web'),profile='--profile=web'
  assert.equal(run(home,'status',profile).mode,'web')
  assert.equal(run(home,'safe-mode','on',profile).safeMode,true)
  assert.equal(run(home,'safe-mode','off',profile).safeMode,false)
  run(home,'quarantine','disable',a,profile)
  assert.deepEqual(run(home,'quarantine','list',profile),[a])
  run(home,'quarantine','restore',a,profile);run(home,'quarantine','restore-all',profile)
  const pkgFile=path.join(store.dir,'package.json'),beforeInstall=JSON.parse(fs.readFileSync(pkgFile,'utf8').replace(/^\uFEFF/,''))
  beforeInstall.dsh.profile.bundles=beforeInstall.dsh.profile.bundles.filter(n=>n!=='dsh-safe-restart')
  fs.writeFileSync(pkgFile,JSON.stringify(beforeInstall,null,2)+'\n')
  assert.equal(run(home,'install-profile',profile).installed,true)
  assert.ok(run(home,'status',profile).bundles.includes('dsh-safe-restart'))
  const link=path.join(store.dir,'node_modules','dsh-safe-restart','lib','index.js')
  assert.ok(fs.existsSync(link))
  assert.equal(run(home,'install-profile',profile).changed,false)
  const file=path.join(store.dir,'package.json'),manifest=JSON.parse(fs.readFileSync(file))
  manifest.dsh.profile.bundles='broken';fs.writeFileSync(file,JSON.stringify(manifest))
  assert.ok(run(home,'rescue',profile).safeMode)
})
test('CLI dry-run/build/status/swap/revert and help',t=>{
  const {home}=fixture(t),{asar,raw}=archive(home),opt='--asar='+asar
  assert.ok(run(home,'patch','dry-run',opt).verified)
  run(home,'patch','build',opt)
  assert.ok(run(home,'patch','status',opt).backup)
  run(home,'patch','swap',opt)
  assert.ok(run(home,'status',opt).shell.patched)
  run(home,'patch','revert',opt);assert.deepEqual(fs.readFileSync(asar),raw)
  assert.match(spawnSync(process.execPath,[cli,'--help'],{encoding:'utf8'}).stdout,/Usage/)
  assert.notEqual(spawnSync(process.execPath,[cli,'rescue','--profile=..'],{env:{...process.env,DSH_HOME:home}}).status,0)
})
