#!/usr/bin/env node
/**
 * Makes a copy of a logo image with its white background removed.
 *
 * The logo files were exported on an opaque white square. The app's background is cream
 * (#F7F5F2), so the logo showed as a white box on the sign-in screen and the launch screen. This
 * turns white into transparency ("colour to alpha"): each pixel becomes the colour and opacity
 * that, laid over white, gives the original pixel. Solid colour stays solid, the soft edge pixels
 * become partly transparent, and the white shapes inside the mark become cut-outs.
 *
 *   node scripts/make-transparent-mark.js <in.png> <out.png>
 *
 * Reads 8-bit RGBA or RGB PNGs (not interlaced). No dependencies.
 */
const fs = require('fs')
const zlib = require('zlib')

function readPng(file) {
  const buf = fs.readFileSync(file)
  let pos = 8
  let width = 0
  let height = 0
  let colorType = 0
  const idat = []
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    const data = buf.subarray(pos + 8, pos + 8 + len)
    if (type === 'IHDR') {
      width = data.readUInt32BE(0)
      height = data.readUInt32BE(4)
      colorType = data[9]
      if (data[8] !== 8 || (colorType !== 6 && colorType !== 2) || data[12] !== 0) {
        throw new Error(`${file}: only 8-bit RGB or RGBA, non-interlaced PNGs are supported`)
      }
    } else if (type === 'IDAT') idat.push(data)
    pos += 12 + len
  }
  const bpp = colorType === 6 ? 4 : 3
  const stride = width * bpp
  const raw = zlib.inflateSync(Buffer.concat(idat))
  const px = Buffer.alloc(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0
      const b = y > 0 ? px[(y - 1) * stride + x] : 0
      const c = x >= bpp && y > 0 ? px[(y - 1) * stride + x - bpp] : 0
      let v = line[x]
      if (filter === 1) v += a
      else if (filter === 2) v += b
      else if (filter === 3) v += (a + b) >> 1
      else if (filter === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      px[y * stride + x] = v & 255
    }
  }
  return { width, height, bpp, px }
}

function chunk(type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  head.write(type, 4, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0)
  return Buffer.concat([head, data, crc])
}

function writePng(file, width, height, rgba) {
  const stride = width * 4
  const raw = Buffer.alloc(height * (stride + 1))
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  fs.writeFileSync(
    file,
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', ihdr),
      chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
      chunk('IEND', Buffer.alloc(0)),
    ])
  )
}

const [input, output] = process.argv.slice(2)
if (!input || !output) {
  console.error('usage: node scripts/make-transparent-mark.js <in.png> <out.png>')
  process.exit(1)
}
const { width, height, bpp, px } = readPng(input)
const out = Buffer.alloc(width * height * 4)
// Anything this close to white is background, including the faintly off-white box in the export.
const BACKGROUND_BELOW = 0.03
let cleared = 0
for (let i = 0, o = 0; i < px.length; i += bpp, o += 4) {
  const r = px[i]
  const g = px[i + 1]
  const b = px[i + 2]
  const sourceAlpha = bpp === 4 ? px[i + 3] / 255 : 1
  let alpha = Math.max(255 - r, 255 - g, 255 - b) / 255
  if (alpha < BACKGROUND_BELOW) {
    cleared++
    continue // stays 0,0,0,0
  }
  const lift = (c) => Math.max(0, Math.min(255, Math.round(255 - (255 - c) / alpha)))
  out[o] = lift(r)
  out[o + 1] = lift(g)
  out[o + 2] = lift(b)
  out[o + 3] = Math.round(alpha * sourceAlpha * 255)
}
writePng(output, width, height, out)
console.log(`${output}: ${width}x${height}, ${((cleared / (width * height)) * 100).toFixed(1)}% now transparent`)
