import * as bwipModule from '@bwip-js/generic'
import { blank, clamp, HEIGHT, WIDTH, type Pixels, type Point } from './matrix'

// The generic ESM build puts raw() on its default object. Its CJS-style
// declaration instead describes that object as the entire module.
const bwip = (bwipModule as unknown as { default: typeof bwipModule }).default

export type CodeKind = 'rect' | 'micro' | 'matrix' | 'qr'
export const codeNames = {
  rect: 'Rectangular QR',
  micro: 'Micro QR',
  matrix: 'Data Matrix',
  qr: 'Standard QR',
}
export type SymbolGrid = { width: number; height: number; dark: number[]; version: string; margin: number }

export function symbol(kind: CodeKind, text: string): SymbolGrid {
  if (!text) throw new Error('Enter something to encode.')
  if (kind === 'micro' && !/^[0-9]{1,5}$/.test(text)) throw new Error('Micro QR M1 holds one to five digits.')
  const names = { rect: 'rectangularmicroqrcode', micro: 'microqrcode', matrix: 'datamatrix', qr: 'qrcode' }
  const versions = {
    rect: ['R7x43', 'R11x27', 'R9x43', 'R11x43'],
    micro: ['M1'],
    matrix: ['8x18', '8x32'],
    qr: [''],
  }
  if (text.length <= (kind === 'qr' ? 1000 : 42)) {
    for (const version of versions[kind]) {
      const options = {
        bcid: names[kind],
        text,
        ...(version && { version }),
        ...(kind === 'rect' || kind === 'qr' ? { eclevel: 'M' } : {}),
      }
      try {
        const grid = bwip.raw(options)[0]
        if ('pixs' in grid && grid.pixs.length === grid.pixx * grid.pixy)
          return {
            width: grid.pixx,
            height: grid.pixy,
            dark: grid.pixs,
            version,
            margin: kind === 'qr' ? 4 : kind === 'matrix' ? 1 : 2,
          }
      } catch {
        // Try the next supported geometry without changing the payload.
      }
    }
  }
  throw new Error(
    kind === 'qr'
      ? 'Try a shorter value for this code.'
      : 'Too long for this badge format. Shorten it or choose Standard QR for the phone screen.',
  )
}

// Leave surrounding LEDs off by default. A dark bezel can add quiet space
// for a reverse-polarity reader. Light background is also available.
export function badgeSymbol(grid: SymbolGrid, lightBackground = false): Pixels {
  if (grid.width > WIDTH || grid.height > HEIGHT)
    throw new Error('This code only fits on the companion screen.')
  const x0 = Math.floor((WIDTH - grid.width) / 2),
    y0 = Math.floor((HEIGHT - grid.height) / 2)
  const out = blank()
  const m = lightBackground ? grid.margin : 0
  for (let x = Math.max(0, x0 - m); x < Math.min(WIDTH, x0 + grid.width + m); x++)
    for (let y = Math.max(0, y0 - m); y < Math.min(HEIGHT, y0 + grid.height + m); y++) {
      const i = x - x0,
        j = y - y0
      const isDark = i >= 0 && j >= 0 && i < grid.width && j < grid.height && !!grid.dark[j * grid.width + i]
      if (isDark !== lightBackground) out[x] |= 1 << y
    }
  return out
}

export type Photo = Pick<ImageData, 'data' | 'width' | 'height'>
export type Corners = [Point, Point, Point, Point]

// Four taps on the outer corners of the matrix give a perspective transform.
// Sample inside each LED, ignoring gaps, so a phone photo can be read even
// when a general scanner sees only isolated dots.
export function readPanel(photo: Photo, corners: Corners, manual?: number) {
  const [a, b, c, d] = corners
  const dx1 = b.x - c.x,
    dx2 = d.x - c.x,
    dy1 = b.y - c.y,
    dy2 = d.y - c.y
  const sx = a.x - b.x + c.x - d.x,
    sy = a.y - b.y + c.y - d.y
  const det = dx1 * dy2 - dx2 * dy1
  if (Math.abs(det) < 1) throw new Error('Spread the handles to outline the LED area.')
  const g = (sx * dy2 - dx2 * sy) / det,
    h = (dx1 * sy - sx * dy1) / det
  const brightness: number[] = []
  for (let x = 0; x < WIDTH; x++)
    for (let y = 0; y < HEIGHT; y++) {
      let light = 0
      for (const i of [0.35, 0.5, 0.65])
        for (const j of [0.35, 0.5, 0.65]) {
          const u = (x + i) / WIDTH,
            v = (y + j) / HEIGHT,
            k = 1 + g * u + h * v
          const px = (a.x * (1 - u - v) + (1 + g) * b.x * u + (1 + h) * d.x * v) / k
          const py = (a.y * (1 - u - v) + (1 + g) * b.y * u + (1 + h) * d.y * v) / k
          const at =
            (clamp(Math.floor(py), 0, photo.height - 1) * photo.width +
              clamp(Math.floor(px), 0, photo.width - 1)) *
            4
          light += Math.max(photo.data[at], photo.data[at + 1], photo.data[at + 2])
        }
      brightness.push(light / 9)
    }
  const threshold = manual ?? autoThreshold(brightness)
  const pixels = blank()
  for (let i = 0; i < brightness.length; i++)
    if (brightness[i] >= threshold) pixels[Math.floor(i / HEIGHT)] |= 1 << (i % HEIGHT)
  return { pixels, threshold }
}

// Otsu's between-class variance on LED centers. For two peaks, use the
// midpoint of their means so camera exposure changes do not flip dim dots.
function autoThreshold(levels: number[]) {
  const sorted = [...levels].sort((a, b) => a - b)
  const sum = sorted.reduce((n, x) => n + x, 0)
  let low = 0,
    best = 0,
    threshold = 128
  for (let i = 1; i < sorted.length; i++) {
    low += sorted[i - 1]
    if (sorted[i] === sorted[i - 1]) continue
    const left = low / i,
      right = (sum - low) / (sorted.length - i)
    const score = i * (sorted.length - i) * (right - left) ** 2
    if (score > best) {
      best = score
      threshold = clamp(Math.round((left + right) / 2), 1, 254)
    }
  }
  return threshold
}

export function codeImage(grid: SymbolGrid, scale = 12): Photo {
  const width = (grid.width + 2 * grid.margin) * scale,
    height = (grid.height + 2 * grid.margin) * scale
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  for (let y = 0; y < grid.height * scale; y++)
    for (let x = 0; x < grid.width * scale; x++) {
      if (!grid.dark[Math.floor(y / scale) * grid.width + Math.floor(x / scale)]) continue
      const off = 4 * ((grid.margin * scale + y) * width + grid.margin * scale + x)
      data.fill(0, off, off + 3)
    }
  return { data, width, height }
}

export function matrixImage(frame: Pixels, reverse = false): Photo {
  return codeImage({
    width: WIDTH,
    height: HEIGHT,
    margin: 4,
    version: '',
    dark: Array.from(
      { length: WIDTH * HEIGHT },
      (_, i) => ((frame[i % WIDTH] >> Math.floor(i / WIDTH)) & 1) ^ Number(reverse),
    ),
  })
}
