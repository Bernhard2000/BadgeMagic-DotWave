import gifenc from 'gifenc'
import { decompressFrame, parseGIF } from 'gifuct-js'
import { blank, clamp, HEIGHT, MASK, WIDTH, type Pixels } from './matrix'
import { MAX_FRAMES } from './project'
import { animationMs } from './motion'

export type ImageSettings = {
  threshold: number
  invert: boolean
  dither: boolean
  fit: 'contain' | 'cover' | 'stretch'
  layout: 'single' | 'strip44' | 'strip48'
  zoom: number
  panX: number
  panY: number
}
export const defaultImageSettings: ImageSettings = {
  threshold: 128,
  invert: false,
  dither: false,
  fit: 'contain',
  layout: 'single',
  zoom: 1,
  panX: 0,
  panY: 0,
}
export type MediaSource = {
  width: number
  height: number
  count: number
  suggested: ImageSettings
  speed: number
  render(settings: ImageSettings): Pixels[]
}
type Format = 'png' | 'strip44' | 'strip48' | 'svg' | 'gif' | 'json'
type Raster = { width: number; height: number; data: Uint8ClampedArray }
const maxFile = 16 * 1024 * 1024

export function parseBadgeArt(input: unknown): Pixels {
  const error = 'Expected a rectangular grid of 0s and 1s, up to 44 × 11.'
  if (!Array.isArray(input) || !input.length || input.length > HEIGHT || !Array.isArray(input[0]))
    throw new Error(error)
  const width = input[0].length
  if (!width || width > WIDTH) throw new Error(error)
  const out = blank(),
    left = Math.floor((WIDTH - width) / 2),
    top = Math.floor((HEIGHT - input.length) / 2)
  for (const [y, row] of input.entries()) {
    if (!Array.isArray(row) || row.length !== width) throw new Error(error)
    for (const [x, bit] of row.entries()) {
      if (bit !== 0 && bit !== 1) throw new Error(error)
      out[left + x] |= bit << (top + y)
    }
  }
  return out
}

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Cannot create an image canvas on this device.')
  return ctx
}

// Check dimensions before asking the browser for a potentially large RGBA bitmap.
// Verify the decoded dimensions again because EXIF orientation can swap the axes.
function checkSize(width: number, height: number) {
  if (!width || !height || width * height > 24_000_000 || Math.max(width, height) > 16384)
    throw new Error('Choose an image up to 24 megapixels and 16,384 pixels per side.')
}

function checkStill(data: Uint8Array) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const tag = (offset: number) => String.fromCharCode(...data.subarray(offset, offset + 4))
  if (data.length >= 24 && tag(0) === '\x89PNG' && tag(12) === 'IHDR')
    return checkSize(view.getUint32(16), view.getUint32(20))
  if (data.length >= 30 && tag(0) === 'RIFF' && tag(8) === 'WEBP') {
    if (tag(12) === 'VP8X') {
      const read24 = (n: number) => view.getUint16(n, true) + data[n + 2] * 65536
      return checkSize(read24(24) + 1, read24(27) + 1)
    }
    if (tag(12) === 'VP8L') {
      const dimensions = view.getUint32(21, true)
      return checkSize((dimensions & 16383) + 1, ((dimensions >>> 14) & 16383) + 1)
    }
    if (tag(12) === 'VP8 ')
      return checkSize(view.getUint16(26, true) & 16383, view.getUint16(28, true) & 16383)
  }
  if (data[0] === 255 && data[1] === 216) {
    // Find the JPEG start-of-frame marker, skipping EXIF, ICC and other segments.
    let i = 2
    while (i + 8 < data.length && data[i] === 255) {
      while (data[i] === 255) i++
      if (i + 7 >= data.length) break
      const marker = data[i++]
      if (marker === 0xda || marker === 0xd9) break
      const length = view.getUint16(i)
      if (length < 2 || i + length > data.length) break
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return checkSize(view.getUint16(i + 5), view.getUint16(i + 3))
      i += length
    }
  }
  throw new Error('Choose a valid PNG, JPEG, WebP or GIF image.')
}

// Bound block counts before gifuct-js allocates a separate object per extension
// and sub-block. A byte limit alone permits millions of tiny records.
function checkGif(data: Uint8Array) {
  const tableBytes = (flags: number) => (flags & 128 ? 6 << (flags & 7) : 0)
  let i = 13 + tableBytes(data[10]),
    frames = 0,
    blocks = 0,
    records = 0
  while (i < data.length) {
    const marker = data[i++]
    if (marker === 0x3b && frames) return
    if (++records > 4096) throw new Error('This GIF has too many extension records.')
    if (marker === 0x2c) {
      if (++frames > MAX_FRAMES) throw new Error(`Choose a GIF with at most ${MAX_FRAMES} frames.`)
      i += 10 + tableBytes(data[i + 8]) // image descriptor, local table, LZW code size
    } else if (marker === 0x21) i++
    else break
    while (i < data.length && data[i]) {
      if (++blocks > 200_000) throw new Error('This GIF has too many data blocks.')
      i += data[i] + 1
    }
    i++
  }
  throw new Error('This GIF is incomplete or invalid.')
}

// Limit the logical screen *and* individual patches before entering the LZW decoder.
// Keep just the displayed RGBA frames, never a full set of decompressed patch indices.
function decodeGif(buffer: ArrayBuffer, stride: 44 | 48) {
  const gif = parseGIF(buffer)
  const { width, height, backgroundColorIndex } = gif.lsd
  const frames = gif.frames.filter(item => 'image' in item)
  if (
    !frames.length ||
    !width ||
    !height ||
    frames.length > MAX_FRAMES ||
    width * height > 4_000_000 ||
    width * height * frames.length > 16_000_000
  )
    throw new Error(`Choose a smaller GIF with at most ${MAX_FRAMES} frames and 16 million total pixels.`)
  const screen = new Uint8ClampedArray(width * height * 4)
  const images: Raster[] = [],
    delays: number[] = []
  const background = gif.gct?.[backgroundColorIndex]
  for (const item of frames) {
    const { left, top, width: w, height: h } = item.image.descriptor
    const { minCodeSize, blocks } = item.image.data
    if (
      !w ||
      !h ||
      left + w > width ||
      top + h > height ||
      !blocks.length ||
      minCodeSize < 2 ||
      minCodeSize > 8
    )
      throw new Error('The GIF contains an invalid frame.')
    const { patch, disposalType, delay, transparentIndex } = decompressFrame(item, gif.gct, true)
    const opaque = transparentIndex === undefined && background
    if (!images.length && opaque) {
      for (let i = 0; i < screen.length; i += 4) {
        screen.set(background, i)
        screen[i + 3] = 255
      }
    }
    const previous = disposalType === 3 ? screen.slice() : null
    for (let y = 0; y < h; y++) {
      let dst = ((top + y) * width + left) * 4
      for (let src = y * w * 4; src < (y + 1) * w * 4; src += 4, dst += 4) {
        if (!patch[src + 3]) continue
        screen[dst] = patch[src]
        screen[dst + 1] = patch[src + 1]
        screen[dst + 2] = patch[src + 2]
        screen[dst + 3] = 255
      }
    }
    images.push({ width, height, data: screen.slice() })
    delays.push(delay || 100)
    if (previous) screen.set(previous)
    else if (disposalType === 2) {
      for (let y = top; y < top + h; y++) {
        const start = (y * width + left) * 4
        if (!opaque) screen.fill(0, start, start + w * 4)
        else
          for (let i = start; i < start + w * 4; i += 4) {
            screen.set(background, i)
            screen[i + 3] = 255
          }
      }
    }
  }

  // The badge has one speed per message. Quantize holds to whole frame slots,
  // reserving at least one slot for every distinct source frame.
  let speed = 1,
    best = Infinity
  for (let candidate = 1; candidate <= 8; candidate++) {
    const tick = animationMs(candidate, stride)
    const slots = delays.map(ms => Math.max(1, Math.round(ms / tick)))
    if (candidate > 1 && slots.reduce((n, k) => n + k, 0) > MAX_FRAMES) continue
    const error = delays.reduce((n, ms, i) => n + Math.abs(ms - slots[i] * tick), 0)
    if (error < best) {
      speed = candidate
      best = error
    }
  }
  const holds = delays.map(ms => Math.max(1, Math.round(ms / animationMs(speed, stride))))
  const extras = holds.reduce((n, count) => n + count - 1, 0)
  const scale = extras ? Math.min(1, (MAX_FRAMES - images.length) / extras) : 1
  let elapsed = 0
  const sequence = images.flatMap((image, i) => {
    const start = Math.round(elapsed)
    elapsed += (holds[i] - 1) * scale
    return Array<Raster>(1 + Math.round(elapsed) - start).fill(image)
  })
  return { images: sequence, speed }
}

// Sample across each LED's footprint when reducing a photo. Alpha multiplies
// the luminance after inversion, so transparent padding can never light an LED.
const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
function rasterize(image: Raster, left: number, width: number, settings: ImageSettings): Pixels {
  const { fit, invert, dither } = settings
  const zoom = clamp(settings.zoom, 1, 4)
  const scale = (fit === 'cover' ? Math.max : Math.min)(WIDTH / width, HEIGHT / image.height)
  const w = (fit === 'stretch' ? WIDTH : width * scale) * zoom
  const h = (fit === 'stretch' ? HEIGHT : image.height * scale) * zoom
  const dx = ((WIDTH - w) * (1 + clamp(settings.panX, -1, 1))) / 2
  const dy = ((HEIGHT - h) * (1 + clamp(settings.panY, -1, 1))) / 2
  const nx = clamp(Math.ceil(width / w), 1, 8)
  const ny = clamp(Math.ceil(image.height / h), 1, 8)
  const out = blank(),
    data = image.data
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      let light = 0
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const px = Math.floor(((x + (i + 0.5) / nx - dx) * width) / w)
          const py = Math.floor(((y + (j + 0.5) / ny - dy) * image.height) / h)
          if (px < 0 || px >= width || py < 0 || py >= image.height) continue
          const k = (py * image.width + left + px) * 4
          const value = 0.2126 * data[k] + 0.7152 * data[k + 1] + 0.0722 * data[k + 2]
          light += ((invert ? 255 - value : value) * data[k + 3]) / 255
        }
      const offset = dither ? (bayer[(y % 4) * 4 + (x % 4)] - 7.5) * 16 : 0
      if (light >= clamp(settings.threshold + offset, 1, 254) * nx * ny) out[x] |= 1 << y
    }
  return out
}

function detectLayout(image: Raster): ImageSettings['layout'] {
  const { width, height, data } = image
  if (height !== HEIGHT || width <= WIDTH) return 'single'
  if (width % 48 === 0) {
    // At 528 pixels both strides fit. Prefer 48 only for dark gutter columns.
    if (width % WIDTH === 0) {
      for (let x = 44; x < width; x += 48)
        for (let y = 0; y < height; y++) {
          for (let i = 0; i < 4; i++) {
            const k = (y * width + x + i) * 4
            if (data[k + 3] && Math.max(data[k], data[k + 1], data[k + 2]) > 127) return 'strip44'
          }
        }
    }
    return 'strip48'
  }
  return width % WIDTH === 0 ? 'strip44' : 'single'
}

function source(images: Raster[], speed: number, width: number, height: number): MediaSource {
  const suggested: ImageSettings = { ...defaultImageSettings }
  if (images.length === 1) suggested.layout = detectLayout(images[0])
  // A black symbol on a transparent canvas would otherwise appear blank.
  const { data } = images[0]
  let transparent = false,
    dark = false,
    bright = false
  for (let i = 0; i < data.length && !bright; i += 4) {
    if (!data[i + 3]) transparent = true
    else if (data[i + 3] >= 128) {
      if (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2] >= 128) bright = true
      else dark = true
    }
  }
  suggested.invert = transparent && dark && !bright
  function render(settings: ImageSettings) {
    const stride = settings.layout === 'strip48' ? 48 : settings.layout === 'strip44' ? 44 : 0
    if (stride && (height !== HEIGHT || width % stride))
      throw new Error(
        `A ${stride}-column strip must be 11 pixels high and a multiple of ${stride} pixels wide.`,
      )
    const tiles = stride ? width / stride : 1
    if (tiles * images.length > MAX_FRAMES)
      throw new Error(`A badge animation can have up to ${MAX_FRAMES} frames.`)
    return images.flatMap(image =>
      Array.from({ length: tiles }, (_, i) =>
        rasterize(image, i * stride, stride ? WIDTH : image.width, settings),
      ),
    )
  }
  const count =
    suggested.layout === 'single' ? images.length : width / (suggested.layout === 'strip48' ? 48 : 44)
  if (count > MAX_FRAMES) throw new Error(`Choose a strip with at most ${MAX_FRAMES} frames.`)
  return { width, height, speed, suggested, count, render }
}

async function preflight(file: File) {
  if (!file.size || file.size > maxFile) throw new Error('Choose a non-empty image up to 16 MiB.')
  const buffer = await file.arrayBuffer()
  const data = new Uint8Array(buffer)
  const id = String.fromCharCode(...data.subarray(0, 6))
  if (id === 'GIF87a' || id === 'GIF89a') {
    checkGif(data)
    return buffer
  }
  checkStill(data)
  return null
}

async function bitmap(file: File, scan: boolean) {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('This image could not be decoded.')
  })
  try {
    const { width, height } = image
    checkSize(width, height)
    const ratio = !scan && height === HEIGHT ? 1 : Math.min(1, 2048 / Math.max(width, height))
    const w = Math.max(1, Math.round(width * ratio)),
      h = Math.max(1, Math.round(height * ratio))
    const ctx = surface(w, h)
    if (scan) {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, w, h)
    }
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, w, h)
    return { image: ctx.getImageData(0, 0, w, h), width, height }
  } finally {
    image.close()
  }
}

export async function openPhoto(file: File): Promise<ImageData> {
  const gif = await preflight(file)
  if (gif) {
    const view = new DataView(gif)
    checkSize(view.getUint16(6, true), view.getUint16(8, true))
  }
  // createImageBitmap reads the first frame. A white backdrop keeps dark QR
  // modules visible when their original margins were transparent.
  return (await bitmap(file, true)).image
}

export async function openArt(file: File, stride: 44 | 48 = 44): Promise<MediaSource> {
  const gif = await preflight(file)
  if (gif) {
    const { images, speed } = decodeGif(gif, stride)
    return source(images, images.length === 1 ? 7 : speed, images[0].width, images[0].height)
  }
  const { image, width, height } = await bitmap(file, false)
  return source([image], 7, width, height)
}

export function exportArt(frames: Pixels[], format: Format, speed: number, frameWidth: 44 | 48 = 44): Blob {
  if (
    !frames.length ||
    frames.length > MAX_FRAMES ||
    frames.some(
      frame =>
        frame.length !== WIDTH ||
        frame.some(column => !Number.isInteger(column) || column < 0 || column > MASK),
    )
  )
    throw new Error('Choose valid 44 × 11 frames to export.')
  const first = frames[0]
  if (format === 'json') {
    const rows = Array.from({ length: HEIGHT }, (_, y) => first.map(n => (n >> y) & 1))
    return new Blob([JSON.stringify(rows)], { type: 'application/json' })
  }
  if (format === 'svg') {
    let path = ''
    for (let x = 0; x < WIDTH; x++)
      for (let y = 0; y < HEIGHT; y++) if (first[x] & (1 << y)) path += `M${x} ${y}h1v1h-1z`
    return new Blob(
      [
        `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="11" viewBox="0 0 44 11" shape-rendering="crispEdges"><rect width="44" height="11"/><path fill="white" d="${path}"/></svg>`,
      ],
      { type: 'image/svg+xml' },
    )
  }
  if (format === 'gif') {
    if (!Number.isInteger(speed) || speed < 1 || speed > 8) throw new Error('Choose a speed from 1 to 8.')
    const gif = typeof gifenc === 'function' ? gifenc() : gifenc.GIFEncoder()
    const index = new Uint8Array(WIDTH * HEIGHT)
    for (const [i, frame] of frames.entries()) {
      for (let x = 0; x < WIDTH; x++)
        for (let y = 0; y < HEIGHT; y++) index[y * WIDTH + x] = (frame[x] >> y) & 1
      gif.writeFrame(index, WIDTH, HEIGHT, {
        delay: animationMs(speed, frameWidth),
        repeat: 0,
        palette: i
          ? undefined
          : [
              [0, 0, 0],
              [255, 255, 255],
            ],
      })
    }
    gif.finish()
    return new Blob([gif.bytes()], { type: 'image/gif' })
  }
  const stride = format === 'strip48' ? 48 : WIDTH
  const tiles = format === 'png' ? [first] : frames
  const ctx = surface(stride * tiles.length, HEIGHT)
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, ctx.canvas.width, HEIGHT)
  ctx.fillStyle = '#fff'
  for (const [i, tile] of tiles.entries()) {
    for (let x = 0; x < WIDTH; x++)
      for (let y = 0; y < HEIGHT; y++) if (tile[x] & (1 << y)) ctx.fillRect(i * stride + x, y, 1, 1)
  }
  const png = atob(ctx.canvas.toDataURL('image/png').split(',')[1])
  return new Blob([Uint8Array.from(png, c => c.charCodeAt(0))], { type: 'image/png' })
}
