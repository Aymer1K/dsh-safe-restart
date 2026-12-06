import { createHash } from 'node:crypto'

export const sha256 = data => createHash('sha256').update(data).digest('hex')
export function integrity(data, blockSize = 4*1024*1024) {
  if (!Number.isSafeInteger(blockSize) || blockSize <= 0) throw Error('Invalid integrity block size')
  const blocks = []
  for (let i=0; i<data.length; i+=blockSize) blocks.push(sha256(data.subarray(i,i+blockSize)))
  if (!blocks.length) blocks.push(sha256(data))
  return { algorithm:'SHA256', hash:sha256(data), blockSize, blocks }
}
export function pack(header, payload) {
  const json = Buffer.from(JSON.stringify(header))
  const padded = Math.ceil((json.length+4)/4)*4
  const prefix = Buffer.alloc(padded+12)
  prefix.writeUInt32LE(4)
  prefix.writeUInt32LE(padded+4,4)
  prefix.writeUInt32LE(padded,8)
  prefix.writeUInt32LE(json.length,12)
  json.copy(prefix,16)
  return Buffer.concat([prefix,payload])
}
export function unpack(archive) {
  const start=8+archive.readUInt32LE(4), length=archive.readUInt32LE(12)
  if (archive.readUInt32LE(0)!==4 || archive.readUInt32LE(8)!==start-12 || start < length+16 || start>archive.length) throw Error('Invalid ASAR pickle')
  const header=JSON.parse(archive.toString('utf8',16,16+length))
  const payload=archive.subarray(start)
  const entries = new Map()
  function walk(dir,prefix) {
    for(const [name,entry] of Object.entries(dir.files)) {
      const key=prefix+name
      if(entry.files) walk(entry,key+'/')
      else {
        if(!entry.link && !entry.unpacked) {
          const n=Number(entry.offset)
          if(!Number.isSafeInteger(n) || n<0 || !Number.isSafeInteger(entry.size) || entry.size<0 || n+entry.size>payload.length) throw Error('Invalid ASAR offset: '+key)
        }
        entries.set(key,entry)
      }
    }
  }
  walk(header,'')
  return {header,payload,entries,read(key) {
    const e=entries.get(key)
    if(!e || e.link || e.unpacked) throw Error('Expected packed file: '+key)
    return payload.subarray(Number(e.offset),Number(e.offset)+e.size)
  }}
}
export function replaceMain(archive, main) {
  const a=unpack(archive), entry=a.entries.get('lib/main.js')
  const old=a.read('lib/main.js'), start=Number(entry.offset), end=start+old.length
  const payload=Buffer.concat([a.payload.subarray(0,start),main,a.payload.subarray(end)])
  for(const [key,e] of a.entries) {
    if(e===entry || e.offset===undefined || e.unpacked) continue
    const off=Number(e.offset)
    if(e.size && off < end && off+e.size > start) throw Error('Overlapping ASAR file: '+key)
    if(off>=end) e.offset=String(off+main.length-old.length)
  }
  entry.size=main.length
  entry.integrity=integrity(main,entry.integrity?.blockSize)
  return pack(a.header,payload)
}
export function verifyArchive(original,output,expected) {
  const a=unpack(original), b=unpack(output)
  if(a.entries.size!==b.entries.size) throw Error('ASAR file count changed')
  for(const [key,e] of a.entries) {
    const f=b.entries.get(key)
    if(!f) throw Error('Missing ASAR entry: '+key)
    if(key==='lib/main.js') {
      const data=b.read(key)
      if(!expected.equals(data) || JSON.stringify(f.integrity)!==JSON.stringify(integrity(data,f.integrity?.blockSize))) throw Error('Main integrity mismatch')
    } else {
      const meta = ({offset,...rest})=>rest
      if(JSON.stringify(meta(e))!==JSON.stringify(meta(f)) || (!e.link && !e.unpacked && !a.read(key).equals(b.read(key)))) throw Error('ASAR file changed: '+key)
    }
  }
}
