// One 11-bit word per column, with bit 0 at the top. Only the protocol
// encoders need to know about the badge's two different byte layouts.
export type Pixels = number[]
export const WIDTH = 44,
  HEIGHT = 11,
  MASK = (1 << HEIGHT) - 1
export const blank = (width = WIDTH): Pixels => Array(width).fill(0)
export const clamp = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x))
export const mod = (x: number, n: number) => ((x % n) + n) % n
export const centered = (pixels: Pixels, width = WIDTH) =>
  viewport(pixels, Math.min(0, Math.floor((pixels.length - width) / 2)), width)
export function viewport(strip: ArrayLike<number>, left: number, width = WIDTH): Pixels {
  return Array.from({ length: width }, (_, x) => strip[x + left] ?? 0)
}
export function trim(pixels: Pixels): Pixels {
  let a = 0,
    b = pixels.length
  while (a < b && !pixels[a]) a++
  while (b > a && !pixels[b - 1]) b--
  return pixels.slice(a, b)
}
export function invert(pixels: Pixels): Pixels {
  return pixels.map(x => x ^ MASK)
}
export function shiftY(value: number, dy: number) {
  return Math.abs(dy) >= HEIGHT ? 0 : dy < 0 ? value >>> -dy : (value << dy) & MASK
}
export function translate(pixels: Pixels, dx: number, dy: number, wrap = false): Pixels {
  return pixels.map((_, x) => {
    const n = pixels[wrap ? mod(x - dx, pixels.length) : x - dx] || 0
    if (!wrap) return shiftY(n, dy)
    const s = mod(dy, HEIGHT)
    return ((n << s) | (n >> (HEIGHT - s))) & MASK
  })
}
export function flipY(pixels: Pixels) {
  return pixels.map(column => {
    let n = 0
    for (let y = 0; y < HEIGHT; y++) n = (n << 1) | ((column >> y) & 1)
    return n
  })
}
export type Point = { x: number; y: number }
export type Tool = 'pen' | 'erase' | 'line' | 'rect' | 'ellipse' | 'fill' | 'move' | 'stamp'
export type Brush = {
  tool: Tool
  size: number
  solid: boolean
  mirrorX: boolean
  mirrorY: boolean
  stamp?: Pixels
  erase?: boolean
}
export const defaultBrush: Brush = { tool: 'pen', size: 1, solid: false, mirrorX: false, mirrorY: false }

export function draw(input: Pixels, start: Point, end: Point, brush: Brush): Pixels {
  const { tool, size, solid, mirrorX, mirrorY, stamp, erase } = brush
  if (tool === 'move') return translate(input, end.x - start.x, end.y - start.y)
  const out = [...input]
  const paint = (x: number, y: number) => {
    if (x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT) {
      if (tool === 'erase' || erase) out[x] &= ~(1 << y)
      else out[x] |= 1 << y
    }
  }
  const dot = (x: number, y: number) => {
    paint(x, y)
    if (mirrorX) paint(WIDTH - 1 - x, y)
    if (mirrorY) paint(x, HEIGHT - 1 - y)
    if (mirrorX && mirrorY) paint(WIDTH - 1 - x, HEIGHT - 1 - y)
  }
  const dab = (x: number, y: number) => {
    const d = Math.floor((size - 1) / 2)
    for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) dot(x + i - d, y + j - d)
  }
  const x0 = Math.min(start.x, end.x),
    x1 = Math.max(start.x, end.x)
  const y0 = Math.min(start.y, end.y),
    y1 = Math.max(start.y, end.y)
  if (tool === 'stamp' && stamp) {
    stamp.forEach((v, i) => {
      for (let j = 0; j < HEIGHT; j++)
        if (v & (1 << j)) dot(end.x - Math.floor(stamp.length / 2) + i, end.y + j - 5)
    })
  } else if (tool === 'fill') {
    const value = (input[end.x] >> end.y) & 1
    const queue = [end],
      visited = blank()
    while (queue.length) {
      const { x, y } = queue.pop()!
      if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT || visited[x] & (1 << y)) continue
      visited[x] |= 1 << y
      if (((input[x] >> y) & 1) !== value) continue
      for (const i of mirrorX ? [x, WIDTH - 1 - x] : [x])
        for (const j of mirrorY ? [y, HEIGHT - 1 - y] : [y])
          out[i] = value ? out[i] & ~(1 << j) : out[i] | (1 << j)
      queue.push({ x: x + 1, y }, { x: x - 1, y }, { x, y: y - 1 }, { x, y: y + 1 })
    }
  } else if (tool === 'rect') {
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) if (solid || x === x0 || y === y0 || x === x1 || y === y1) dab(x, y)
  } else if (tool === 'ellipse' && x1 > x0 && y1 > y0) {
    const inOval = (x: number, y: number) =>
      ((x * 2 - x0 - x1) / (x1 - x0 + 0.5)) ** 2 + ((y * 2 - y0 - y1) / (y1 - y0 + 0.5)) ** 2 <= 1
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++)
        if (
          inOval(x, y) &&
          (solid || !inOval(x - 1, y) || !inOval(x + 1, y) || !inOval(x, y - 1) || !inOval(x, y + 1))
        )
          dab(x, y)
  } else {
    const steps = Math.max(1, x1 - x0, y1 - y0)
    for (let i = 0; i <= steps; i++)
      dab(
        Math.round(start.x + ((end.x - start.x) * i) / steps),
        Math.round(start.y + ((end.y - start.y) * i) / steps),
      )
  }
  return out
}
