import { blank, HEIGHT, mod, WIDTH, type Pixels } from './matrix'
import { seeded } from './random'

const TAU = Math.PI * 2
const plot = (frame: Pixels, x: number, y: number) => {
  x = Math.round(x)
  y = Math.round(y)
  if (x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT) frame[x] |= 1 << y
}
const loop = (count: number, draw: (frame: Pixels, i: number, phase: number) => void) =>
  Array.from({ length: count }, (_, i) => {
    const frame = blank()
    draw(frame, i, i / count)
    return frame
  })
/** Smooth noise that repeats after `wide` × `high` cells. */
function field(wide: number, high: number, seed: number) {
  const random = seeded(seed)
  const values = Array.from({ length: wide * high }, random)
  const ease = (n: number) => n * n * (3 - 2 * n)
  return (x: number, y: number) => {
    const [cx, cy] = [Math.floor(x), Math.floor(y)]
    const [fx, fy] = [ease(x - cx), ease(y - cy)]
    const at = (a: number, b: number) => values[mod(b, high) * wide + mod(a, wide)]
    const top = at(cx, cy) * (1 - fx) + at(cx + 1, cy) * fx
    const low = at(cx, cy + 1) * (1 - fx) + at(cx + 1, cy + 1) * fx
    return top * (1 - fy) + low * fy
  }
}

// Every visual returns a loop of the requested length that repeats without a jump.
function fire(count: number) {
  const cells = Math.max(4, Math.round(count / 4))
  const [large, small] = [field(16, cells, 3), field(24, cells * 2, 8)]
  return loop(count, (frame, _, phase) => {
    for (let x = 0; x < WIDTH; x++)
      for (let y = 0; y < HEIGHT; y++) {
        const heat =
          large((x * 16) / WIDTH, y / 4 + phase * cells) * 0.7 +
          small((x * 24) / WIDTH, y / 2 + phase * cells * 2) * 0.4
        if (heat > 0.93 - y * 0.075) plot(frame, x, y)
      }
  })
}
function stars(count: number) {
  const random = seeded(21)
  const list = Array.from({ length: 34 }, () => ({
    angle: random() * TAU,
    offset: random(),
    turns: Math.max(1, Math.round((count / 26) * (0.7 + random() * 0.6))),
    twist: random() * TAU,
  }))
  return loop(count, (frame, _, phase) => {
    for (const { angle, offset, turns, twist } of list) {
      const path = phase * turns + offset
      // Each pass takes a new direction. Passes repeat with the loop.
      const direction = angle + twist * (Math.floor(path) % turns)
      const depth = path % 1
      const reach = depth ** 2.2 * 27
      for (let tail = 0; tail <= depth * 3; tail++)
        plot(
          frame,
          21.5 + (reach - tail) * Math.cos(direction),
          5 + (reach - tail) * 0.55 * Math.sin(direction),
        )
    }
  })
}
function code(count: number) {
  const random = seeded(5)
  const drops = Array.from({ length: WIDTH }, () => ({
    turns: Math.max(1, Math.round((count / 18) * (0.6 + random() * 0.8))),
    offset: random(),
    length: 3 + Math.floor(random() * 6),
  }))
  return loop(count, (frame, _, phase) => {
    drops.forEach(({ turns, offset, length }, x) => {
      if (x % 2 && x % 3) return
      const head = Math.floor(((phase * turns + offset) % 1) * (HEIGHT + 9))
      for (let i = 0; i < length; i++) if (i < 2 || (x * 5 + (head - i) * 7) % 4) plot(frame, x, head - i)
    })
  })
}
function life(count: number) {
  const generations = Math.min(count, 90)
  const frames: Pixels[] = []
  for (let seed = 11; frames.length < count; seed++) {
    const random = seeded(seed)
    let cells = Array.from({ length: WIDTH }, () => {
      let column = 0
      for (let y = 0; y < HEIGHT; y++) if (random() < 0.34) column |= 1 << y
      return column
    })
    const seen = new Set<string>()
    const run: Pixels[] = []
    while (run.length < generations && !seen.has(cells.join())) {
      seen.add(cells.join())
      run.push(cells)
      cells = cells.map((column, x) => {
        let next = 0
        for (let y = 0; y < HEIGHT; y++) {
          let around = 0
          for (const dx of [-1, 0, 1])
            for (const dy of [-1, 0, 1])
              if ((dx || dy) && cells[mod(x + dx, WIDTH)] & (1 << mod(y + dy, HEIGHT))) around++
          if (around === 3 || (around === 2 && column & (1 << y))) next |= 1 << y
        }
        return next
      })
    }
    // Boards that settle quickly are dull. Try the next one.
    if (run.length >= Math.min(generations, 60)) frames.push(...run)
  }
  return frames.slice(0, count)
}
function plasma(count: number) {
  const turns = Math.max(1, Math.round(count / 60))
  const dither = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
  return loop(count, (frame, _, phase) => {
    const t = phase * TAU * turns
    for (let x = 0; x < WIDTH; x++)
      for (let y = 0; y < HEIGHT; y++) {
        const [cx, cy] = [21.5 + 14 * Math.cos(t), 5 + 5 * Math.sin(t)]
        const wave =
          Math.sin(x / 5 + t) +
          Math.sin(y / 2.4 - t) +
          Math.sin(Math.hypot(x - cx, (y - cy) * 1.6) / 2.6 - t * 2)
        // Ordered dithering gives the impression of brightness steps.
        if (wave * 0.42 > (dither[(y % 4) * 4 + (x % 4)] - 7.5) / 16) plot(frame, x, y)
      }
  })
}
function snowfall(count: number) {
  const random = seeded(77)
  const flakes = Array.from({ length: 30 }, (_, i) => ({
    x: random() * WIDTH,
    offset: random(),
    turns: Math.max(1, Math.round((count / 34) * (i % 3 ? 1 : 1.8))),
    sway: random() * TAU,
    big: i % 9 === 0,
  }))
  return loop(count, (frame, _, phase) => {
    for (const { x, offset, turns, sway, big } of flakes) {
      const y = ((phase * turns + offset) % 1) * 15 - 2
      const left = x + 1.5 * Math.sin(phase * TAU * turns + sway)
      plot(frame, left, y)
      if (big)
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ])
          plot(frame, left + dx, y + dy)
    }
  })
}
function fireworks(count: number) {
  const random = seeded(2027)
  const total = Math.max(3, Math.round(count / 9))
  const shells = Array.from({ length: total }, (_, i) => ({
    start: Math.round((i * count) / total),
    x: 5 + random() * 34,
    y: 2.5 + random() * 3,
    rays: 8 + Math.floor(random() * 3) * 4,
    size: 3 + random() * 3,
    drift: random() * 6 - 3,
  }))
  return loop(count, (frame, i) => {
    for (const { start, x, y, rays, size, drift } of shells) {
      const age = mod(i - start, count)
      if (age < 6) {
        const rise = age / 6
        plot(frame, x - drift * (1 - rise), 11 - (11 - y) * rise)
        plot(frame, x - drift * (1 - rise), 12 - (11 - y) * rise)
      } else if (age < 16) {
        const life = age - 6
        const reach = size * (1 - 0.6 ** (life + 1))
        for (let ray = 0; ray < rays; ray++) {
          if (life > 5 && (ray + life) % 2) continue
          const angle = (TAU * ray) / rays
          const inner = ray % 2 ? 0.6 : 1
          plot(
            frame,
            x + 1.3 * reach * inner * Math.cos(angle),
            y + reach * inner * Math.sin(angle) + life * life * 0.03,
          )
        }
      }
    }
  })
}
function equalizer(count: number) {
  const random = seeded(9)
  const beats = Math.max(1, Math.round(count / 6))
  const bars = Array.from({ length: 15 }, (_, i) => ({
    strength: 5 + 5 * Math.exp(-(((i - 3) / 4) ** 2)) + random() * 2,
    level: Array.from({ length: beats }, () => 0.35 + random() * 0.65),
  }))
  return loop(count, (frame, _, phase) => {
    const beat = phase * beats
    const index = Math.floor(beat)
    bars.forEach(({ strength, level }, i) => {
      const fall = 1 - (beat % 1) * 0.75
      const height = Math.max(1, Math.round(strength * level[index] * fall))
      const peak = Math.max(1, Math.round(strength * level[index]))
      for (let y = 0; y < Math.min(height, HEIGHT); y++)
        for (const dx of [0, 1]) plot(frame, i * 3 + dx, HEIGHT - 1 - y)
      for (const dx of [0, 1]) plot(frame, i * 3 + dx, HEIGHT - 1 - Math.min(peak, HEIGHT - 1))
    })
  })
}

export const visuals = [
  { id: 'fire', name: 'Fire', make: fire },
  { id: 'fireworks', name: 'Fireworks', make: fireworks },
  { id: 'stars', name: 'Starfield', make: stars },
  { id: 'code', name: 'Falling code', make: code },
  { id: 'plasma', name: 'Plasma', make: plasma },
  { id: 'life', name: 'Game of Life', make: life },
  { id: 'snow', name: 'Snowfall', make: snowfall },
  { id: 'equalizer', name: 'Equalizer', make: equalizer },
] as const
export type VisualId = (typeof visuals)[number]['id']
/** Milliseconds between two frames of a streamed visual. */
export const VISUAL_MS = 100
/** Half a minute before a streamed visual repeats. */
const LIVE_FRAMES = 300
/** Fits the 42 frames of stock build B. */
export const STORED_FRAMES = 36
const cache = new Map<string, Pixels[]>()
export function visualLoop(id: VisualId, count = LIVE_FRAMES): Pixels[] {
  const key = id + count
  let frames = cache.get(key)
  if (!frames) cache.set(key, (frames = visuals.find(v => v.id === id)!.make(count)))
  return frames
}
export function visualAt(id: VisualId, ms: number) {
  const frames = visualLoop(id)
  return frames[mod(Math.floor(ms / VISUAL_MS), frames.length)]
}
