import {
  blank,
  centered,
  clamp,
  HEIGHT,
  MASK,
  mod,
  shiftY,
  translate,
  viewport,
  WIDTH,
  type Pixels,
} from './matrix'
import { type Compiled } from './project'
import { stepMs } from './text'

export const animationPresets = [
  'Bounce',
  'Wave',
  'Sparkle',
  'Scanner',
  'Glitch',
  'Dissolve',
  'Spin',
  'Float',
  'Typewriter',
  'Zoom',
  'Shake',
  'Explode',
  'Rain',
  'Fire',
  'Roll',
  'Blinds',
] as const
export type Preset = (typeof animationPresets)[number]
/** Move single LEDs. `place` returns the new position of each lit one. */
function scatter(pixels: Pixels, place: (x: number, y: number) => [number, number]): Pixels {
  const next = blank(pixels.length)
  pixels.forEach((column, x) => {
    for (let y = 0; y < HEIGHT; y++) {
      if (!(column & (1 << y))) continue
      const [nx, ny] = place(x, y).map(Math.round)
      if (nx >= 0 && nx < next.length && ny >= 0 && ny < HEIGHT) next[nx] |= 1 << ny
    }
  })
  return next
}
/** 0 while hidden, 1 while complete: appear, stay for a while, then leave. */
const appear = (phase: number) => clamp(phase < 0.42 ? phase / 0.33 : (1 - phase) / 0.25, 0, 1)
export function animate(pixels: Pixels, preset: Preset, count = 12): Pixels[] {
  const first = Math.max(
    0,
    pixels.findIndex(p => p),
  )
  let last = pixels.length - 1
  while (last > first && !pixels[last]) last--
  return Array.from({ length: count }, (_, i) => {
    const phase = i / count,
      angle = Math.PI * phase * 2
    switch (preset) {
      case 'Bounce':
        return translate(pixels, 0, Math.round(2 * Math.sin(angle)))
      case 'Float':
        return translate(pixels, Math.round(3 * Math.sin(angle)), Math.round(Math.cos(angle)))
      case 'Wave':
        return pixels.map((p, x) => shiftY(p, Math.round(1.7 * Math.sin(x / 4 + angle))))
      case 'Spin': {
        const d = Math.cos(angle)
        return pixels.map((_, x) => pixels[Math.round(21.5 + (x - 21.5) / (d || 0.001))] || 0)
      }
      case 'Glitch':
        return pixels.map((p, x) => {
          if (i % 5 > 1) return p
          const stripe = 3 << ((i * 3) % 10)
          return (p & ~stripe) | ((pixels[mod(x - 3 - (i % 4), WIDTH)] || 0) & stripe)
        })
      case 'Scanner':
        return pixels.map((n, x) => (x === Math.floor(phase * WIDTH) ? MASK : n))
      case 'Sparkle':
        return pixels.map((p, x) => {
          const n = (x * 29 + 7) % 37
          return n % count === i && n < 21 ? p | (1 << ((x * 3 + 7) % 11)) : p
        })
      case 'Dissolve':
        return pixels.map((n, x) => {
          for (let y = 0; y < HEIGHT; y++)
            if (((x * 37 + y * 13 + x * y * 17) % 47) / 47 < (1 - Math.cos(angle)) * 0.45) n &= ~(1 << y)
          return n
        })
      case 'Typewriter': {
        const typing = Math.max(1, Math.round(count * 0.66))
        const edge = first + Math.round(((last - first + 1) * Math.min(i + 1, typing)) / typing)
        return pixels.map((p, x) => (x < edge ? p : x < edge + 2 && i % 2 === 0 ? 0b01111111110 : 0))
      }
      case 'Zoom': {
        const size = Math.max(0.12, appear(phase + 0.5 / count))
        return pixels.map((_, x) => {
          const source = pixels[Math.round(21.5 + (x - 21.5) / size)] || 0
          let column = 0
          for (let y = 0; y < HEIGHT; y++)
            if (source & (1 << Math.round(5 + (y - 5) / size)) && Math.abs(y - 5) <= 5 * size)
              column |= 1 << y
          return column
        })
      }
      case 'Shake':
        return translate(pixels, [0, 2, -2, 1, -1, 0][i % 6], [0, -1, 1, 1, -1, 0][(i * 5) % 6])
      case 'Explode': {
        const force = 1 - appear(phase + 0.5 / count)
        return scatter(pixels, (x, y) => {
          const speed = 1 + (((x * 17 + y * 31) % 13) / 13) * 2
          return [x + (x - 21.5) * force * speed, y + (y - 5 || 0.6) * force * speed * 1.6]
        })
      }
      case 'Rain': {
        const show = appear(phase + 0.5 / count)
        const leaving = phase >= 0.42
        return pixels.map((p, x) => {
          const delay = ((x * 7 + 3) % 11) / 11
          const drop = Math.round((1 - clamp(show * 2 - delay, 0, 1)) * HEIGHT)
          return shiftY(p, leaving ? drop : -drop)
        })
      }
      case 'Fire':
        return pixels.map((p, x) => {
          const height = Math.round(
            2.2 +
              1.3 * Math.sin(x * 0.9 + angle) +
              1.2 * Math.sin(x * 1.7 - angle * 2) +
              Math.sin(x * 2.9 + angle * 3),
          )
          // Leave a dark outline so the artwork stays readable.
          const near = [-1, 0, 1].reduce((mask, dx) => {
            const n = pixels[x + dx] || 0
            return mask | n | (n << 1) | (n >> 1)
          }, 0)
          let flame = 0
          for (let y = 0; y < clamp(height, 0, 6); y++) flame |= 1 << (HEIGHT - 1 - y)
          return p | (flame & ~near)
        })
      case 'Roll': {
        // One blank row separates the end from the beginning.
        const turn = Math.round(phase * (HEIGHT + 1))
        return pixels.map(p => (shiftY(p, turn) | shiftY(p, turn - HEIGHT - 1)) & MASK)
      }
      case 'Blinds': {
        const open = Math.round(appear(phase + 0.5 / count) * 4)
        return pixels.map(p => {
          for (let y = 0; y < HEIGHT; y++) if (y % 4 >= open) p &= ~(1 << y)
          return p
        })
      }
    }
  })
}

// FOSSASIA's lednamebadge.py reports these approximate animation rates for
// the original 48-column layout. Open firmware advances after five ticks.
const originalFrameRate = [1.2, 1.3, 2, 2.4, 2.8, 4.5, 7.5, 15]
export function animationMs(speed: number, stride: 44 | 48) {
  return stride === 44 ? 5 * stepMs(speed) : Math.round(1000 / originalFrameRate[speed - 1])
}
const stepsPerFrame = [0, 0, 33, 33, 44, 1, 66, 66, 132]
const tickMs = (c: Compiled) =>
  c.slot.mode === 5 ? animationMs(c.slot.speed, c.stride) : stepMs(c.slot.speed)
export function period(c: Compiled) {
  const { mode, speed, columns } = c.slot
  const step = stepMs(speed)
  if (mode <= 1) return step * (Math.ceil(columns.length / 8) * 8 + WIDTH)
  return tickMs(c) * c.frames.length * stepsPerFrame[mode]
}
export function frameAt(c: Compiled, ms: number) {
  const duration = period(c)
  return Math.floor((mod(ms, duration) * c.frames.length) / duration)
}

export function playback(c: Compiled, ms: number | null): Pixels {
  const { mode, columns, border, blink } = c.slot
  const t = ms ?? 0
  const step = Math.floor(mod(t, period(c)) / tickMs(c))
  let frame = c.frames[0]
  if (ms !== null && mode <= 1) {
    const gap = Math.ceil(columns.length / 8) * 8
    frame = viewport(columns, mode === 0 ? step - WIDTH : gap - step)
  } else if (ms === null && mode <= 1) {
    frame = centered(columns)
  } else if (ms !== null) {
    const n = stepsPerFrame[mode]
    const sub = step % n
    frame = c.frames[Math.floor(step / n) % c.frames.length]
    if (mode === 2 || mode === 3) {
      const dy = (mode === 2 ? 1 : -1) * (sub < 11 ? 11 - sub : sub < 22 ? 0 : 22 - sub)
      frame = translate(frame, 0, dy)
    } else if (mode === 6) {
      frame = frame.map((p, x) => {
        const d = (x * 7 + 3) % 11
        return shiftY(p, sub < 22 ? Math.min(0, sub - 11 - d) : Math.max(0, sub - 44 - d))
      })
    } else if (mode === 7) {
      const edge = Math.floor(clamp(Math.min(sub, 66 - sub), 0, 22))
      frame = frame.map((p, x) => (Math.abs(x - 21.5) <= edge ? p : 0))
    } else if (mode === 8) {
      frame = frame.map((p, x) => (sub < 44 ? (x <= sub ? p : frame[sub]) : x < sub - 88 ? 0 : p))
    }
  }
  if (blink && t % 1000 >= 500) return blank()
  if (!border) return frame
  const k = Math.floor(t / 100)
  return frame.map((p, x) => {
    if (!x || x === 43) return (0x1111 >> mod((x ? 1 : -1) * k, 4)) & MASK
    return (p & 1022) | Number((x + k) % 4 === 0) | (Number((x - k) % 4 === 0) << 10)
  })
}
