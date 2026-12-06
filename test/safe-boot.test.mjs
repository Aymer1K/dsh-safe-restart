import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { fixture,a,b } from '../test-support/fixtures.mjs'
import { beginBoot,healthy,mode,quarantine,restore,status,diagnosis,recordFailure,rescue,prepareRestart } from '../lib/safe-boot.mjs'
import { decode,core,plugin,ProfileStore } from '../lib/profile-store.mjs'

test('safe mode restores exact BOM, CRLF, comments and untouched credential/session/model bytes',t=>{
  const {store,pkg,yaml}=fixture(t)
  const protectedFiles=['.credentials.yaml','sessions/saved','models/model','unrelated']
  for(const name of protectedFiles){
    const file=path.join(store.home,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,Buffer.from([248,0,127,2]))
  }
  mode(store,true)
  assert.deepEqual(status(store).bundles,[...core,plugin])
  assert.doesNotMatch(decode(store.readPair().patch),/beta-addon|@demo/)
  mode(store,false)
  assert.deepEqual(Buffer.from(store.readPair().pkg,'base64'),pkg)
  assert.deepEqual(Buffer.from(store.readPair().patch,'base64'),yaml)
  for(const name of protectedFiles)assert.deepEqual(fs.readFileSync(path.join(store.home,name)),Buffer.from([248,0,127,2]))
})
test('layered quarantine, safe mode, individual restore and exact rollback',t=>{
  const {store}=fixture(t), original=store.readPair()
  quarantine(store,'disable',a); const first=status(store).snapshots[0]
  assert.ok(!status(store).bundles.includes(a));assert.match(decode(store.readPair().patch),/beta-addon/)
  quarantine(store,'disable',b);mode(store,true)
  quarantine(store,'restore',a);mode(store,false)
  assert.ok(status(store).bundles.includes(a));assert.ok(!status(store).bundles.includes(b))
  assert.match(decode(store.readPair().patch),/# literal\r\n          - name: beta-addon/)
  quarantine(store,'restore-all');assert.deepEqual(store.readPair(),original)
  restore(store,first.id);assert.deepEqual(store.readPair(),original)
  assert.throws(()=>quarantine(store,'disable',plugin),/protected/)
  assert.throws(()=>restore(store,'../oops'),/Unknown/)
})
test('two unfinished boots enter safe mode before third start, inherited attempt counted once',t=>{
  const {store}=fixture(t)
  const one=beginBoot(store);assert.equal(beginBoot(store,one),one)
  const two=beginBoot(store);assert.equal(status(store).consecutiveFailures,1)
  const three=beginBoot(store);assert.equal(status(store).consecutiveFailures,2);assert.ok(status(store).safeMode)
  healthy(store,two);assert.equal(status(store).bootHealth,'pending')
  healthy(store,three);assert.equal(status(store).bootHealth,'healthy');assert.equal(status(store).consecutiveFailures,0)
  prepareRestart(store,{restoreNormal:true});beginBoot(store)
  assert.equal(status(store).safeMode,false)
})
test('failure diagnoses retain category and offending package without raw error contents',t=>{
  const {store}=fixture(t),id=beginBoot(store)
  recordFailure(store,id,"Cannot find package '@demo/alpha' secret-value")
  recordFailure(store,id,'duplicate')
  assert.deepEqual(status(store).recentCrashes.map(c=>[c.category,c.bundle]),[['missing-package',a]])
  assert.equal(diagnosis('duplicate locale namespace from beta-addon',[b]).bundle,b)
  assert.equal(diagnosis('duplicate locale namespace').category,'duplicate-locale')
  assert.equal(diagnosis("slot collision in plugin 'bad-slot'").category,'slot-collision')
  assert.equal(status(store).consecutiveFailures,1)
})
test('rescue repairs broken bundle lists, saves original and respects profile isolation',t=>{
  const {store,manifest,home}=fixture(t,'web')
  manifest.dsh.profile.bundles=[a,a,null,'','../invalid']
  fs.writeFileSync(path.join(store.dir,'package.json'),JSON.stringify(manifest))
  const original=store.readPair()
  assert.ok(rescue(store).repaired);assert.ok(status(store).safeMode)
  mode(store,false);assert.deepEqual(status(store).bundles,[...core,a,plugin])
  restore(store,status(store).snapshots.at(-1).id);assert.deepEqual(store.readPair(),original)
  assert.equal(status(new ProfileStore({home,profile:'desktop'})).safeMode,false)
})
test('external edits are protected, missing patch remains absent and unsupported YAML is recoverable',t=>{
  const {store}=fixture(t)
  fs.unlinkSync(path.join(store.dir,'cordis.patch.yml'))
  const original=store.readPair()
  mode(store,true);mode(store,false);assert.deepEqual(store.readPair(),original)
  fs.writeFileSync(path.join(store.dir,'cordis.patch.yml'),'[{name: beta-addon}]')
  assert.throws(()=>quarantine(store,'disable',b),/Unsupported/)
  mode(store,true);assert.equal(decode(store.readPair().patch),'[]\n')
  fs.appendFileSync(path.join(store.dir,'package.json'),'\n')
  assert.throws(()=>mode(store,false),/changed externally/)
})

test('explicit normal restart escapes the guard even before the recovery boot is healthy',t=>{
  const {store}=fixture(t)
  beginBoot(store);beginBoot(store);beginBoot(store)
  assert.ok(status(store).safeMode)
  prepareRestart(store,{restoreNormal:true});beginBoot(store)
  assert.equal(status(store).safeMode,false)
  assert.equal(status(store).consecutiveFailures,0)
})
test('concurrent offline writers preserve both quarantines and both snapshots',async t=>{
  const {store,home}=fixture(t)
  const cli=fileURLToPath(new URL('../bin/cli.mjs',import.meta.url))
  await Promise.all([a,b].map(n=>promisify(execFile)(process.execPath,[cli,'quarantine','disable',n],{env:{...process.env,DSH_HOME:home}})))
  const state=status(store)
  assert.deepEqual(state.quarantined.sort(),[a,b].sort());assert.equal(state.snapshots.length,2)
  assert.deepEqual(state.bundles,[...core,plugin])
})
test('interrupted two-file transaction is replayed before the next operation',t=>{
  const {store}=fixture(t),original=store.readPair()
  const replay=store.replay.bind(store)
  store.replay=j=>{
    fs.writeFileSync(path.join(store.dir,'package.json'),Buffer.from(j.changed.pkg,'base64'))
    throw Error('simulated interruption')
  }
  assert.throws(()=>mode(store,true),/interruption/)
  store.replay=replay
  assert.ok(status(store).safeMode);assert.doesNotMatch(decode(store.readPair().patch),/beta-addon/)
  mode(store,false);assert.deepEqual(store.readPair(),original)
})
test('offline rescue reads bounded host logs and recovers unreadable JSON from a snapshot',t=>{
  const {store}=fixture(t)
  fs.mkdirSync(path.join(store.dir,'logs'))
  fs.writeFileSync(path.join(store.dir,'logs','host.log'),"Cannot find package '@demo/alpha'\n")
  const recovery=rescue(store)
  assert.deepEqual(recovery.suspects,[a]);assert.ok(recovery.safeMode)
  mode(store,false)
  fs.writeFileSync(path.join(store.dir,'package.json'),'{truncated')
  const repaired=rescue(store)
  assert.ok(repaired.recoveredFrom);assert.ok(repaired.safeMode)
})
test('Cordis alias overrides preceding a named insert are removed and restored together',t=>{
  const {store}=fixture(t)
  const patch=path.join(store.dir,'cordis.patch.yml')
  const yaml="- id: alpha-id\n  disabled: false\n- insert:\n    - id: alpha-id\n      name: '@demo/alpha'\n    - id: keep\n      name: '@deepseek-ai/dsh-base'\n      disabled: true\n"
  fs.writeFileSync(patch,yaml)
  quarantine(store,'disable',a);assert.doesNotMatch(fs.readFileSync(patch,'utf8'),/alpha-id/)
  mode(store,true);assert.match(fs.readFileSync(patch,'utf8'),/disabled: false/)
  prepareRestart(store,{restoreNormal:true});assert.equal(fs.readFileSync(patch,'utf8'),yaml)
})
