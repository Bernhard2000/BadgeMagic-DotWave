import { type FontId } from '../art'
import { abortError, host, type Target } from './host'
import { centered, clamp, mod, WIDTH, type Pixels } from './matrix'
import { period, playback } from './motion'
import type { Compiled } from './project'
import { livePacket } from './protocol'
import { defaults, textPixels } from './text'

const digits = (n: number) => String(n).padStart(2, '0')
function words(value: string, font: FontId = 'tall') {
  return textPixels(value, { ...defaults, font }).columns
}

export function wallClock(date: Date, seconds: boolean, twelve: boolean) {
  const h = twelve ? date.getHours() % 12 || 12 : date.getHours()
  const caption =
    digits(h) + ':' + digits(date.getMinutes()) + (seconds ? ':' + digits(date.getSeconds()) : '')
  const pixels = centered(words(caption, seconds ? 'tall' : 'bold'))
  return { caption, pixels }
}

export function timerFace(milliseconds: number, total: number) {
  const remain = clamp(Math.ceil(milliseconds / 1000), 0, 5999)
  const caption = remain ? digits(Math.floor(remain / 60)) + ':' + digits(remain % 60) : 'TIME!'
  const bar = total > 0 ? Math.ceil(clamp(milliseconds / total, 0, 1) * WIDTH) : 0
  const pixels = centered(words(caption, 'bold')).map((n, x) => (x < bar ? n | 1024 : n))
  return { caption, pixels }
}

export type Team = { name: string; points: number }
export function scoreFace(teams: [Team, Team]) {
  const side = (t: Team) => {
    const logo = words(t.name.trim().toUpperCase() || '–', 'mini')
    // Each two-letter label gets eight columns, even for wide initials.
    const short =
      logo.length <= 8
        ? logo
        : Array.from({ length: 8 }, (_, x) => logo[Math.round(((logo.length - 1) * x) / 7)])
    return { logo: centered(short, 8), points: centered(words(digits(t.points)), 11) }
  }
  const [a, b] = teams.map(side)
  const pixels = [...a.logo, 0, ...a.points, 0, 0b00010001000, 0b00010001000, 0, ...b.points, 0, ...b.logo]
  const caption = teams.map(t => t.name + ' ' + digits(t.points)).join(' · ')
  return { caption, pixels }
}

/** Loop the open messages in displayed order, first visiting the chosen slot. */
export function playlist(compiled: Compiled[], first: number, elapsed: number, all: boolean) {
  const durations = compiled.map(period)
  const total = all ? durations.reduce((n, t) => n + t, 0) : durations[first]
  let ms = mod(elapsed, total)
  let index = first
  while (ms >= durations[index]) {
    ms -= durations[index]
    index = (index + 1) % compiled.length
  }
  return { pixels: playback(compiled[index], ms), index, position: ms / durations[index] }
}

export type BroadcastIO = Pick<typeof host, 'awake' | 'liveStart' | 'liveFrame' | 'liveStop' | 'delay'> & {
  now: () => number
}
const native: BroadcastIO = { ...host, now: () => performance.now() }

/**
 * The clock and scoreboard should show the latest state even on a slow radio.
 * Unlike a long text, they can skip intervening frames. Send the latest image
 * only when it changes, plus one refresh every five seconds for idle devices.
 */
export async function broadcast(
  target: Target,
  signal: AbortSignal,
  sample: () => Pixels,
  started: () => void,
  io: BroadcastIO = native,
) {
  if (target.kind !== 'ble') throw new Error('A live display needs a Bluetooth badge with F055.')
  if (signal.aborted) throw abortError()
  let opened = false
  try {
    await io.awake(true).catch(() => false)
    if (signal.aborted) throw abortError()
    await io.liveStart(target)
    opened = true
    let previous: Pixels | undefined
    let refreshed = 0
    while (!signal.aborted) {
      const current = sample()
      const now = io.now()
      if (!previous || now - refreshed >= 5000 || current.some((x, i) => previous![i] !== x)) {
        await io.liveFrame(livePacket(current))
        if (!previous && !signal.aborted) started()
        previous = current
        refreshed = io.now()
      }
      if (!signal.aborted) await io.delay(Math.max(5, 25 - (io.now() - now)), signal)
    }
  } catch (e) {
    if (!signal.aborted || !(e instanceof DOMException && e.name === 'AbortError')) throw e
  } finally {
    try {
      if (opened) await io.liveStop()
    } finally {
      await io.awake(false).catch(() => false)
    }
  }
}
