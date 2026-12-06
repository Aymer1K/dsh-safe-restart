import { deflateSync } from 'node:zlib'

function chunk(type, payload) {
  const body = Buffer.concat([Buffer.from(type), payload])
  let crc = 0xffffffff
  for (const byte of body) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  }
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(payload.length)
  body.copy(out,4)
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, out.length-4)
  return out
}
function filled(kind,x,y) {
  if (kind === 'safe') {
    const width = y < 8 ? 5.8 : (14-y)*0.95
    return y > 2 + Math.abs(x-8)*0.34 && y < 14 && Math.abs(x-8) < width
      && !(y > 5.4 && y < 9.8 && Math.abs(x-8) < 1)
  }
  if (kind === 'restore') x = 16-x
  const r = Math.hypot(x-8,y-8)
  return (r > 4.1 && r < 6 && !(x > 8 && y < 7 && y > x-7)) ||
    (x > 8.2 && x <= 13.8 && y < 7 && y >= 7-(x-8.2))
}
export function trayIcon(kind) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(16); header.writeUInt32BE(16,4); header[8]=8; header[9]=6
  const raw = Buffer.alloc(16*65)
  for (let y=0;y<16;y++) for (let x=0;x<16;x++) {
    let samples=0
    for(let j=0;j<4;j++) for(let i=0;i<4;i++) samples+=Number(filled(kind,x+(i+0.5)/4,y+(j+0.5)/4))
    const offset=y*65+1+x*4
    raw.set(kind==='safe' ? [212,152,38] : [78,143,223],offset)
    raw[offset+3]=Math.round(samples*255/16)
  }
  const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))])
  return 'data:image/png;base64,'+png.toString('base64')
}
