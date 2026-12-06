import { randomUUID } from 'node:crypto'
import { bundlesOf, core, digest, parseManifest, plugin, project, trusted, validBundle, withManifest } from './profile-store.mjs'

function logical(store, tx) {
  if (!tx.state.baseline) return tx.pair
  if (tx.state.projected !== digest(tx.pair)) throw Error('Profile changed externally during isolation; snapshot rollback or manual merge required')
  return store.loadSnapshot(tx.state.baseline).pair
}
function switchState(store, tx, safeMode, quarantined, reason) {
  if (safeMode === tx.state.safeMode && JSON.stringify(quarantined) === JSON.stringify(tx.state.quarantined)) return
  const base = logical(store, tx)
  const projected = project(base,{safeMode,quarantined})
  const id = store.snapshot(tx, reason)
  Object.assign(tx.state, { safeMode, quarantined, baseline: safeMode || quarantined.length ? tx.state.baseline || id : null })
  tx.pair = projected
  tx.state.projected = digest(tx.pair)
}
export function mode(store, enabled) {
  store.run(tx => {
    switchState(store, tx, enabled, tx.state.quarantined, enabled ? 'safe-mode-on' : 'safe-mode-off')
    tx.state.safeModeRequested = enabled
    if (!enabled) tx.state.consecutiveFailures = 0
  })
}
export function quarantine(store, action, name) {
  store.run(tx => {
    if (!['disable','restore','restore-all'].includes(action)) throw Error('Unknown quarantine action')
    const list = tx.state.quarantined
    if (action !== 'restore-all' && (!validBundle(name) || trusted(name))) throw Error('Invalid or protected bundle')
    if (action === 'disable' && !bundlesOf(logical(store,tx)).includes(name)) throw Error('Unknown bundle')
    const next = action === 'disable' ? [...new Set([...list,name])] : action === 'restore' ? list.filter(n=>n!==name) : []
    switchState(store, tx, tx.state.safeMode, next, 'quarantine-' + action)
  })
}
export function restore(store, id) {
  store.run(tx => {
    const selected = id ?? tx.state.snapshots[0]?.id
    if (!tx.state.snapshots.some(s=>s.id===selected)) throw Error('Unknown snapshot')
    const saved = store.loadSnapshot(selected)
    store.snapshot(tx, 'before-rollback')
    tx.pair = saved.pair
    Object.assign(tx.state, saved.controls, { safeModeRequested: saved.controls.safeMode, projected: digest(tx.pair) })
  })
}
export function prepareRestart(store, flags = {}) {
  return store.run(tx => {
    const previous=structuredClone(tx.state), pair=tx.pair
    if (flags.safeMode && flags.restoreNormal) throw Error('Conflicting restart options')
    if (flags.restoreNormal) {
      switchState(store, tx, false, [], 'restore-normal')
      tx.state.consecutiveFailures = 0
    }
    if (flags.safeMode) switchState(store, tx, true, tx.state.quarantined, 'safe-mode-on')
    tx.state.safeModeRequested = tx.state.safeMode
    tx.state.bootHealth = 'restarting'
    const prepared=JSON.stringify(tx.state), projected=digest(tx.pair)
    return ()=>store.run(current=>{
      if (JSON.stringify(current.state)!==prepared || digest(current.pair)!==projected) throw Error('Restart failed; profile changed during preparation')
      const snapshots=current.state.snapshots
      Object.assign(current.state,previous,{snapshots,projected:digest(pair)})
      current.pair=pair
    })
  })
}
export function diagnosis(error, known = []) {
  const msg = String(error?.message ?? error).slice(0,4096)
  const category = /cannot find|module_not_found|package not found|missing package/i.test(msg) ? 'missing-package'
    : /locale|namespace/i.test(msg) && /duplicate|already|collision/i.test(msg) ? 'duplicate-locale'
    : /slot/i.test(msg) && /already|duplicate|collision|occupied/i.test(msg) ? 'slot-collision' : 'fatal'
  const bundle = known.filter(validBundle).sort((a,b)=>b.length-a.length).find(n=>msg.includes(n))
    ?? msg.match(/(?:package|module|bundle|plugin)\s+['"\x60]([@\w./~-]+)['"\x60]/i)?.[1]
  return { category, bundle: validBundle(bundle) ? bundle : null }
}
function failure(tx, error) {
  if (tx.state.bootHealth === 'failed') return
  let known = []
  try { known = bundlesOf(tx.pair) } catch {}
  tx.crashes.unshift({ at: new Date().toISOString(), ...diagnosis(error,known), bootId: tx.state.bootId })
  if (tx.state.bootHealth === 'pending') tx.state.consecutiveFailures++
  tx.state.bootHealth = 'failed'
}
export function recordFailure(store, bootId, error) {
  store.run(tx => { if (tx.state.bootId === bootId && tx.state.bootHealth !== 'restarting') failure(tx,error) })
}
export function bootAttempt(store, inherited) {
  return store.run(tx => {
    if (inherited && tx.state.bootId === inherited) return {bootId:inherited,isolatedNow:false}
    const alreadySafe=tx.state.safeMode
    if (tx.state.bootHealth === 'pending') failure(tx, 'Host exited before ready')
    if (tx.state.consecutiveFailures >= 2 || tx.state.safeModeRequested) switchState(store,tx,true,tx.state.quarantined,'safe-boot-guard')
    tx.state.safeModeRequested = false
    tx.state.bootId = randomUUID()
    tx.state.bootHealth = 'pending'
    return {bootId:tx.state.bootId,isolatedNow:!alreadySafe && tx.state.safeMode}
  })
}
export function beginBoot(store,inherited) {
  return bootAttempt(store,inherited).bootId
}
export function healthy(store, bootId) {
  store.run(tx => {
    if (tx.state.bootId === bootId && tx.state.bootHealth === 'pending') {
      tx.state.bootHealth = 'healthy'
      tx.state.consecutiveFailures = 0
    }
  })
}
export function status(store) {
  return store.run(({ state, pair, crashes }) => {
    let bundles = [], profileError = null
    try { bundles = bundlesOf(pair) } catch (e) { profileError = e.message }
    return { mode: store.profile, safeMode: state.safeMode, bootHealth: state.bootHealth, bootId: state.bootId ?? null,
      consecutiveFailures: state.consecutiveFailures, bundles, quarantined: state.quarantined,
      snapshots: state.snapshots, recentCrashes: crashes, profileError }
  })
}
export function rescue(store) {
  return store.run(tx => {
    let base = logical(store,tx), manifest, recoveredFrom = null
    try { manifest = parseManifest(base) } catch {
      for (const item of tx.state.snapshots) {
        const saved=store.loadSnapshot(item.id)
        try {
          const candidate=saved.controls.baseline ? store.loadSnapshot(saved.controls.baseline).pair : saved.pair
          manifest=parseManifest(candidate)
          base={...base,pkg:candidate.pkg}
          recoveredFrom=item.id
          break
        } catch {}
      }
      if (!recoveredFrom) throw Error('Package JSON is unreadable and no usable manifest snapshot exists')
    }
    if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw Error('Invalid package manifest; restore a snapshot')
    const original = manifest.dsh?.profile?.bundles
    const entries = Array.isArray(original) ? original : []
    const fixed = [...new Set([...core, ...entries.filter(validBundle), plugin])]
    const repaired = !!recoveredFrom || JSON.stringify(original) !== JSON.stringify(fixed)
    const logs=store.logTails()
    const findings=logs.flatMap(({source,lines})=>lines.map(line=>({...diagnosis(line,fixed),source})).filter(d=>d.category!=='fatal')).slice(-10)
    const suspects = [...new Set([...tx.crashes,...findings].map(c=>c.bundle).filter(Boolean))]
    const shouldIsolate = repaired || tx.state.consecutiveFailures >= 2 || tx.state.bootHealth === 'failed' || findings.some(d=>d.bundle && fixed.includes(d.bundle) && !trusted(d.bundle))
    if (repaired) {
      store.snapshot(tx,'before-rescue')
      if (!manifest.dsh || typeof manifest.dsh !== 'object' || Array.isArray(manifest.dsh)) manifest.dsh = {}
      if (!manifest.dsh.profile || typeof manifest.dsh.profile !== 'object' || Array.isArray(manifest.dsh.profile)) manifest.dsh.profile = {}
      manifest.dsh.profile.bundles = fixed
      const oldControls = { safeMode: tx.state.safeMode, quarantined: tx.state.quarantined }
      tx.pair = withManifest(base,manifest)
      Object.assign(tx.state,{ safeMode:false, quarantined:[], baseline:null })
      switchState(store,tx,oldControls.safeMode || shouldIsolate,oldControls.quarantined,'rescue-isolation')
    } else if (shouldIsolate) switchState(store,tx,true,tx.state.quarantined,'rescue-isolation')
    return { repaired, recoveredFrom, safeMode: tx.state.safeMode, suspects, logsInspected:logs.map(l=>l.source),
      findings, recentCrashes: tx.crashes.slice(0,5), bundles: bundlesOf(tx.pair) }
  })
}
export function install(store, localPath) {
  return store.run(tx => {
    if (tx.state.baseline) throw Error('Restore normal mode before registering a bundle')
    const manifest = parseManifest(tx.pair)
    const list = bundlesOf(tx.pair)
    const spec = 'file:' + localPath.replaceAll('\\','/')
    if (list.includes(plugin) && manifest.dependencies?.[plugin] === spec) return { installed: true, changed: false }
    store.snapshot(tx, 'before-install')
    if (!list.includes(plugin)) list.push(plugin)
    manifest.dsh.profile.bundles = list
    manifest.dependencies ??= {}
    manifest.dependencies[plugin] = spec
    tx.pair = withManifest(tx.pair,manifest)
    return { installed:true, changed:true }
  })
}
