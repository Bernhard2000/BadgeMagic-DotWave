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
] as const
export type Preset = (typeof animationPresets)[number]
export function animate(pixels: Pixels, preset: Preset, count = 12): Pixels[] {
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
