import { blank, centered, HEIGHT, MASK, shiftY, viewport, WIDTH, type Pixels } from './matrix'
import { MAX_FRAMES } from './project'
import { pick, type Random } from './random'
import { defaults, textPixels } from './text'

/** Frames with how long each one stays. The last one is the result. */
export type Reveal = { caption: string; frames: Pixels[]; times: number[] }

const pips: [number, number][][] = [
  [],
  [[4, 4]],
  [
    [2, 2],
    [6, 6],
  ],
  [
    [2, 2],
    [4, 4],
    [6, 6],
  ],
  [
    [2, 2],
    [6, 2],
    [2, 6],
    [6, 6],
  ],
  [
    [2, 2],
    [6, 2],
    [4, 4],
    [2, 6],
    [6, 6],
  ],
  [
    [2, 2],
    [6, 2],
    [2, 4],
    [6, 4],
    [2, 6],
    [6, 6],
  ],
]
function die(value: number, solid: boolean): Pixels {
  const outline = 0b111111111
  const columns = Array.from({ length: 9 }, (_, x) =>
    x === 0 || x === 8 ? 0b011111110 : solid ? outline : 0b100000001,
  )
  for (const [x, y] of pips[value]) columns[x] ^= 1 << y
  return columns
}
function table(values: number[], lift: number[], solid = false): Pixels {
  const gap = 5
  const width = values.length * 9 + (values.length - 1) * gap
  const frame = blank()
  const start = Math.floor((WIDTH - width) / 2)
  values.forEach((value, i) =>
    die(value, solid).forEach(
      (column, x) => (frame[start + i * (9 + gap) + x] = shiftY(column, 1 + lift[i])),
    ),
  )
  return frame
}
export function rollDice(count: number, random: Random): Reveal {
  const face = () => 1 + Math.min(5, Math.floor(random() * 6))
  const result = Array.from({ length: count }, face)
  const frames: Pixels[] = []
  const times: number[] = []
  const steps = 12
  for (let i = 0; i < steps; i++) {
    // Later dice come to rest later.
    const values = result.map((value, d) => (i >= steps - count + d ? value : face()))
    frames.push(
      table(
        values,
        values.map((_, d) => (i >= steps - count + d ? 0 : [-1, 0, 1, 0][(i + d) % 4])),
      ),
    )
    times.push(60 + i * 14)
  }
  frames.push(table(result, Array(count).fill(0), true))
  times.push(260)
  frames.push(table(result, Array(count).fill(0)))
  times.push(2400)
  const sum = result.reduce((a, b) => a + b, 0)
  return { caption: count > 1 ? result.join(' + ') + ' = ' + sum : String(sum), frames, times }
}

const strip = (text: string, font: 'bold' | 'tall' | 'classic' | 'mini' = 'bold') =>
  textPixels(text, { ...defaults, font }).columns
function fitted(text: string): Pixels {
  for (const font of ['bold', 'tall', 'classic', 'mini'] as const) {
    const columns = strip(text, font)
    if (columns.length <= WIDTH) return columns
  }
  return strip(text, 'classic')
}
/** Show a word, flashing twice, or scroll it if it is too wide. */
function announce(text: string, frames: Pixels[], times: number[]) {
  const columns = fitted(text)
  if (columns.length <= WIDTH) {
    const still = centered(columns)
    for (const [pixels, ms] of [
      [still.map(p => p ^ MASK), 110],
      [still, 110],
      [still.map(p => p ^ MASK), 110],
      [still, 2400],
    ] as const) {
      frames.push(pixels)
      times.push(ms)
    }
    return
  }
  const stops = Math.min(MAX_FRAMES - frames.length - 1, Math.ceil((columns.length - WIDTH + 12) / 2))
  const step = (columns.length - WIDTH + 12) / stops
  for (let i = 0; i <= stops; i++) {
    frames.push(viewport(columns, Math.round(i * step) - 6))
    times.push(i === 0 ? 500 : i === stops ? 900 : 65)
  }
}
export function flipCoin(german: boolean, random: Random): Reveal {
  const heads = random() < 0.5
  const frames: Pixels[] = []
  const times: number[] = []
  for (let i = 0; i < 16; i++) {
    const turn = Math.cos((Math.PI * i) / 4)
    const half = Math.max(0.5, Math.abs(turn) * 5)
    const rise = 0
    const frame = blank()
    for (let x = 0; x < WIDTH; x++) {
      const dx = (x - 21.5) / half
      if (Math.abs(dx) > 1) continue
      const reach = Math.sqrt(1 - dx * dx) * 5
      for (let y = 0; y < HEIGHT; y++) {
        const edge = Math.hypot(dx * 5, y - 5)
        const face = turn > 0 ? edge < 2 : Math.abs(dx * 5) < 1.2 && Math.abs(y - 5) < 3
        if (Math.abs(y - 5 + rise) <= reach && (edge > 3.9 || half < 2 || face)) frame[x] |= 1 << y
      }
    }
    frames.push(frame)
    times.push(45 + i * 6)
  }
  const caption = german ? (heads ? 'KOPF' : 'ZAHL') : heads ? 'HEADS' : 'TAILS'
  announce(caption, frames, times)
  return { caption, frames, times }
}
const answers = {
  en: [
    'YES!',
    'NO',
    'MAYBE',
    'OF COURSE',
    'NO WAY',
    'ASK LATER',
    'DO IT!',
    'BETTER NOT',
    'SURE',
    'AFTER A DRINK',
  ],
  de: [
    'JA!',
    'NEIN',
    'VIELLEICHT',
    'NA KLAR',
    'NIEMALS',
    'FRAG SPÄTER',
    'MACH ES!',
    'LIEBER NICHT',
    'SICHER',
    'NACH EINEM BIER',
  ],
}
export function askOracle(german: boolean, random: Random): Reveal {
  const caption = pick(answers[german ? 'de' : 'en'], random)
  const frames: Pixels[] = []
  const times: number[] = []
  for (let i = 0; i < 14; i++) {
    const frame = blank()
    const size = 5.2
    const [ox, oy] = [Math.round(3 * Math.sin(i * 1.9)), 0]
    for (let x = 0; x < WIDTH; x++)
      for (let y = 0; y < HEIGHT; y++) {
        const [dx, dy] = [x - 21.5 - ox, y - 5 - oy]
        const distance = Math.hypot(dx, dy)
        // A ball with a bright window, and sparks that close in on it.
        if (distance <= size && !(distance < 2.6 && (i + x + y) % 3)) frame[x] |= 1 << y
        const ring = 21 - i * 1.3
        if (Math.abs(Math.hypot(dx, dy * 2) - ring) < 0.6 && (x + y + i) % 2) frame[x] |= 1 << y
      }
    frames.push(frame)
    times.push(90)
  }
  announce(caption, frames, times)
  return { caption, frames, times }
}
export function parseNames(text: string) {
  return text
    .split(/[\n,;]+/)
    .map(name => name.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 200)
}
export function drawName(names: string[], random: Random): Reveal {
  const winner = pick(names, random)
  // A reel that slows down and stops on the winner.
  const reel = Array.from({ length: 8 }, (_, i) => (i === 7 ? winner : pick(names, random)))
  const faces = reel.map(name => centered(fitted(name).slice(0, WIDTH)))
  const frames: Pixels[] = []
  const times: number[] = []
  faces.slice(1).forEach((face, i) => {
    const jump = i < 4 ? 4 : i < 6 ? 3 : 2
    for (let y = jump; y < HEIGHT + 1; y += jump) {
      frames.push(faces[i].map((column, x) => shiftY(column, -y) | shiftY(face[x], HEIGHT + 1 - y)))
      times.push(40 + i * 9)
    }
  })
  announce(winner, frames, times)
  return { caption: winner, frames, times }
}
/** Which frame shows after some time. */
export function revealAt({ frames, times }: Reveal, ms: number) {
  let i = 0
  while (i < frames.length - 1 && ms >= times[i]) ms -= times[i++]
  return { pixels: frames[i], done: i === frames.length - 1 }
}
/** An evenly timed loop for a stored message, at most `limit` frames, with the result held at the end. */
export function storedReveal(reveal: Reveal, limit = 36): Pixels[] {
  const total = reveal.times.reduce((a, b) => a + b, 0)
  // Stock firmware shows about eight frames per second at speed 7.
  const count = Math.min(limit, Math.ceil(total / 133))
  const even = count + (count % 2)
  return Array.from({ length: Math.min(limit, even) }, (_, i) => revealAt(reveal, (i * total) / even).pixels)
}
