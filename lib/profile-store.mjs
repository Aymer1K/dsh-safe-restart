import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID, createHash } from 'node:crypto'

export const plugin = 'dsh-safe-restart'
export const core = ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']
export const trusted = name => name === plugin || name.startsWith('@deepseek-ai/')
export const validBundle = name => typeof name === 'string' && /^(?:@[a-z0-9_~-][\w.~-]*\/)?[a-z0-9_~-][\w.~-]*$/i.test(name) && name.length <= 214
const filenames = ['package.json', 'cordis.patch.yml']
const encode = bytes => bytes.toString('base64')
export const decode = encoded => Buffer.from(encoded ?? '', 'base64').toString('utf8')
const json = data => Buffer.from(JSON.stringify(data, null, 2) + '\n')
const uid = () => randomUUID()
const idOK = id => typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id)

function checked(file, boundary=path.dirname(file)) {
  const parent = path.dirname(file)
  if (file!==boundary && parent!==file) checked(parent,boundary)
  if (fs.lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink()) throw Error('Linked path refused: ' + file)
  return file
}
function bytes(file) {
  try { return fs.readFileSync(checked(file)) } catch (e) { if (e.code !== 'ENOENT') throw e }
  return null
}
function atomic(file, data) {
  checked(file)
  if (data === null) { fs.rmSync(file, { force: true }); return }
  const tmp = file + '.' + uid() + '.tmp'
  fs.mkdirSync(path.dirname(file), { recursive: true })
  try {
    fs.writeFileSync(tmp, data, { flag: 'wx', mode: 0o600 })
    fs.renameSync(tmp, file)
  } finally { fs.rmSync(tmp, { force: true }) }
}
function readJSON(file, fallback) {
  const data = bytes(file)
  return data === null ? fallback : JSON.parse(data)
}

// Lamport tickets have unique paths. Reaping a dead writer cannot unlink a
// lock acquired by a replacement process between the liveness check and unlink.
function acquire(root) {
  const dir=checked(path.join(root,'writers'))
  fs.mkdirSync(dir,{recursive:true})
  const id=process.pid+'-'+uid(), file=path.join(dir,id)
  const release=()=>fs.rmSync(file,{force:true})
  atomic(file,Buffer.from('0'))
  function readTicket(name) {
    // A delete-pending file on NTFS can briefly report EPERM before ENOENT.
    const end=Date.now()+500
    for (;;) {
      try { return bytes(path.join(dir,name)) } catch(e) {
        if (!['EPERM','EBUSY','EACCES'].includes(e.code) || Date.now()>=end) throw e
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,5)
      }
    }
  }
  function peers() {
    const pending=[]
    for (const name of fs.readdirSync(dir)) {
      if (id===name || !/^\d+-[\da-f-]{36}$/.test(name)) continue
      const ticket=readTicket(name)
      if (ticket===null) continue
      try { process.kill(Number(name.split('-')[0]),0) } catch (e) {
        if (e.code==='ESRCH') {fs.rmSync(path.join(dir,name),{force:true});continue}
      }
      pending.push({name,order:Number(ticket)})
    }
    return pending
  }
  try {
    const order=1+Math.max(0,...peers().map(p=>p.order))
    atomic(file,Buffer.from(String(order)))
    const end=Date.now()+5000
    while (peers().some(p=>p.order<order || (p.order===order && p.name<id))) {
      if (Date.now()>=end) throw Error('Profile writer is busy')
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,20)
    }
    return release
  } catch(e) { release();throw e }
}

export function parseManifest(pair) {
  return JSON.parse(decode(pair.pkg).replace(/^\uFEFF/, ''))
}
export function bundlesOf(pair) {
  const list = parseManifest(pair)?.dsh?.profile?.bundles
  if (!Array.isArray(list) || !list.every(validBundle)) throw Error('Invalid dsh.profile.bundles; run rescue')
  return list
}
export function withManifest(pair, manifest) { return { ...pair, pkg: encode(json(manifest)) } }

// Read only Cordis identity fields in block sequences. Keep config bodies opaque.
function scalar(value) {
  const match = value.match(/^\s*(?:'([^']+)'|"([^"\\]+)"|([@\w./~-]+))\s*(?:#.*)?$/)
  if (!match) throw Error('Unsupported YAML identity')
  return match[1] ?? match[2] ?? match[3]
}
export function filterPatch(source, excluded, safe) {
  if (!source.trim() || /^\s*\[\]\s*$/.test(source)) return source
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? []
  const indent = line => line.match(/^ */)[0].length
  const content = line => line.trim() && !/^\s*(?:#|---\s*$|\.\.\.\s*$)/.test(line)
  const identities=new Set(excluded)
  function sequence(start, end, level) {
    let out = ''
    let i = start
    while (i < end) {
      if (!content(lines[i])) { out += lines[i++]; continue }
      if (indent(lines[i]) !== level || !/^\s*-\s+[\w-]+:/.test(lines[i])) throw Error('Unsupported Cordis YAML sequence')
      let j = i + 1
      while (j < end && (!content(lines[j]) || indent(lines[j]) > level)) j++
      let entry = '', drop = false, id, name, hasInsert = false
      const fieldLevel = lines[i].match(/^ *- +/)[0].length
      for (let k = i; k < j; k++) {
        const line = lines[k]
        const field = (k === i ? line.replace(/^ *- +/, '') : indent(line) === fieldLevel ? line.trimStart() : '').match(/^([\w-]+):\s*(.*)/)
        if (field && ['name', 'id'].includes(field[1])) {
          const value = scalar(field[2])
          if (identities.has(value)) drop = true
          if (field[1] === 'name') name=value
          else id=value
        }
        entry += safe && field?.[1]==='disabled' ? line.replace(/(disabled:\s*)true\b/,'$1false') : line
        if (field?.[1] === 'insert') {
          if (field[2].trim() && !field[2].trim().startsWith('#')) throw Error('Unsupported inline insert')
          let first = k + 1
          while (first < j && !content(lines[first])) first++
          if (first >= j || !/^\s*- /.test(lines[first])) throw Error('Invalid insert sequence')
          const childLevel = indent(lines[first])
          let stop = first + 1
          while (stop < j && (!content(lines[stop]) || indent(lines[stop]) > childLevel || (indent(lines[stop]) === childLevel && /^\s*- /.test(lines[stop])))) stop++
          const children = sequence(first, stop, childLevel)
          if (!children.trim() || !/^\s*-\s/m.test(children)) drop = true
          entry += lines.slice(k+1, first).join('') + children
          hasInsert = true
          k = stop - 1
        }
      }
      if (id && name && excluded.has(name)) identities.add(id)
      const identity=name ?? id
      if (safe && (identity ? !trusted(identity) : !hasInsert)) drop = true
      if (!drop) out += entry
      i = j
    }
    return out
  }
  try {
    const first = lines.find(content)
    if (!first) return source
    const result=sequence(0,lines.length,indent(first))
    // A separate id-only override may precede its named insert.
    return identities.size===excluded.size ? result : sequence(0,lines.length,indent(first))
  } catch (e) {
    // All user overrides can be isolated safely because the original bytes are saved.
    if (safe) return '[]\n'
    throw e
  }
}

export function project(pair, state) {
  if (!state.safeMode && !state.quarantined.length) return pair
  const manifest = parseManifest(pair)
  const list = bundlesOf(pair)
  const excluded = new Set(state.quarantined)
  const keep = n => !excluded.has(n) && (!state.safeMode || trusted(n))
  manifest.dsh.profile.bundles = list.filter(keep)
  if (state.safeMode && !manifest.dsh.profile.bundles.includes(plugin)) manifest.dsh.profile.bundles.push(plugin)
  const result = withManifest(pair, manifest)
  if (pair.patch !== null) {
    const filtered = filterPatch(decode(pair.patch), excluded, state.safeMode)
    result.patch = encode(Buffer.from(filtered.trim() ? filtered : '[]\n'))
  }
  return result
}
export const digest = pair => createHash('sha256').update(JSON.stringify([pair.pkg,pair.patch])).digest('hex')

export class ProfileStore {
  constructor({ home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), profile = 'desktop' } = {}) {
    if (!['desktop', 'web'].includes(profile)) throw Error('Unknown profile')
    this.home = path.resolve(home)
    this.profile = profile
    this.root = path.join(this.home, plugin)
    this.dir = path.join(this.home, 'profiles', profile)
  }
  readPair() {
    checked(this.dir,this.home)
    const [pkg, patch] = filenames.map(name => bytes(path.join(this.dir, name))?.toString('base64') ?? null)
    return { pkg, patch }
  }
  snapshot(tx, reason) {
    const id = uid()
    const record = { id, profile: this.profile, reason, at: new Date().toISOString(), pair: tx.pair,
      controls: { safeMode: tx.state.safeMode, quarantined: [...tx.state.quarantined], baseline: tx.state.baseline } }
    atomic(path.join(this.root, 'snapshots', id + '.json'), json(record))
    tx.state.snapshots.unshift({ id, reason, at: record.at })
    return id
  }
  loadSnapshot(id) {
    if (!idOK(id)) throw Error('Invalid snapshot ID')
    const record = readJSON(path.join(this.root, 'snapshots', id + '.json'), null)
    if (!record || record.profile !== this.profile) throw Error('Unknown snapshot')
    return record
  }
  logTails() {
    const tails = []
    for (const [source,file] of [
      ['relaunch.log',path.join(this.root,'relaunch.log')],
      ['profile host.log',path.join(this.dir,'logs','host.log')]
    ]) {
      const stat = fs.statSync(checked(file,this.home),{throwIfNoEntry:false})
      if (!stat?.isFile()) continue
      const fd=fs.openSync(file,'r')
      try {
        const size=Math.min(32768,stat.size), data=Buffer.alloc(size)
        const length=fs.readSync(fd,data,0,size,stat.size-size)
        tails.push({source,lines:data.toString('utf8',0,length).split(/\r?\n/).slice(-120)})
      } finally { fs.closeSync(fd) }
    }
    return tails
  }
  replay(j) {
    if (!['desktop','web'].includes(j.profile)) throw Error('Invalid transaction')
    checked(path.join(this.home,'profiles',j.profile),this.home)
    for (const [key, name] of [['pkg', filenames[0]], ['patch', filenames[1]]]) {
      if (Object.hasOwn(j.changed, key)) atomic(path.join(this.home,'profiles',j.profile,name), j.changed[key] === null ? null : Buffer.from(j.changed[key],'base64'))
    }
    atomic(path.join(this.root,'boot-state.json'), json(j.states))
    atomic(path.join(this.root,'crash-history.json'), json(j.history))
    fs.unlinkSync(path.join(this.root,'transaction.json'))
  }
  run(fn) {
    fs.mkdirSync(checked(this.root), { recursive: true })
    const release=acquire(this.root)
    try {
      const journal = path.join(this.root, 'transaction.json')
      const pending = readJSON(journal, null)
      if (pending) this.replay(pending)
      const states = readJSON(path.join(this.root,'boot-state.json'), {})
      const history = readJSON(path.join(this.root,'crash-history.json'), {})
      const before = JSON.stringify([states,history])
      const previous = this.readPair()
      const state = states[this.profile] ?? { safeMode: false, safeModeRequested: false, baseline: null, quarantined: [], snapshots: [], bootHealth: 'unknown', consecutiveFailures: 0 }
      const tx = { state, pair: previous, crashes: history[this.profile] ?? [] }
      const result = fn(tx)
      states[this.profile] = state
      history[this.profile] = tx.crashes.slice(0,40)
      const changed = Object.fromEntries(Object.entries(tx.pair).filter(([k,v]) => v !== previous[k]))
      if (Object.keys(changed).length || JSON.stringify([states,history]) !== before) {
        const j = { profile: this.profile, changed, states, history }
        atomic(journal, json(j))
        this.replay(j)
      }
      return result
    } finally { release() }
  }
  log(message) {
    fs.mkdirSync(checked(this.root), { recursive: true })
    fs.appendFileSync(checked(path.join(this.root,'relaunch.log')), new Date().toISOString()+' '+String(message).replace(/[\r\n]/g,' ')+'\n')
  }
}
