import { abortError, host, type Target } from './host'
import { blank, clamp, WIDTH, type Pixels } from './matrix'
import { encode, livePacket, type Brightness } from './protocol'
import { scrollMs, stepMs, textPixels, type Section, type Typesetting } from './text'

// The newer stock firmware counts stored message length in one byte.
// A live frame is independent of this limit.
export const STOCK_COLUMNS = 255 * 8

// During the first 43 steps of a section, its first column is still moving
// across an otherwise blank display. Remember that entrance separately so a
// trip through a different section size can restore even those early frames.
export type Bookmark = { column: number; entrance: number }

export function sectionMap(pages: Section[], style: Typesetting) {
  let total = 0
  const starts = pages.map(section => {
    const start = total
    total += section.columns + style.spacing
    return start
  })
  function bookmark(page: number, position: number): Bookmark {
    if (!pages.length) return { column: 0, entrance: 0 }
    const i = clamp(page, 0, pages.length - 1)
    const at = clamp(position, 0, lastPosition(pages, i, style))
    return { column: starts[i] + Math.max(0, at - WIDTH + 1), entrance: Math.min(at, WIDTH - 1) }
  }
  function locate(mark: Bookmark) {
    if (!pages.length) return { page: 0, position: 0 }
    // Locate the section containing the leftmost source column, including
    // the inter-letter spacing that would otherwise disappear at a break.
    let page = 0
    while (page + 1 < pages.length && starts[page + 1] <= mark.column) page++
    const relative = mark.column - starts[page]
    const position = relative === 0 ? mark.entrance : relative + WIDTH - 1
    return { page, position: clamp(position, 0, lastPosition(pages, page, style)) }
  }
  return { bookmark, locate }
}

export type ReaderMode = 'preview' | 'single' | 'relay' | 'live'
export type Reading = {
  pages: Section[]
  start: number
  position?: number
  speed: number
  style: Typesetting
  brightness: Brightness
  timing: number
  mode: ReaderMode
  target?: Target
  paused?: () => boolean
}
export type Progress = {
  index: number
  position?: number
  fraction: number
  stage: 'connecting' | 'writing' | 'playing' | 'complete'
  pixels: Pixels
}
export type ReaderIO = Pick<typeof host, 'awake' | 'write' | 'liveStart' | 'liveFrame' | 'liveStop'> & {
  now: () => number
  delay: (ms: number, signal: AbortSignal) => Promise<void>
}
const defaultIO: ReaderIO = { ...host, now: () => performance.now() }
function check(signal: AbortSignal) {
  if (signal.aborted) throw abortError()
}

export function pageProgram(page: Section, r: Pick<Reading, 'style' | 'speed' | 'brightness'>) {
  const { columns } = textPixels(page.text, r.style)
  if (columns.length !== page.columns) throw new Error('Text changed. Recalculate sections before sending.')
  return encode([{ columns, mode: 0, speed: r.speed, blink: false, border: false }], r.brightness)
}

// Keep the previous tail and the next prefix in the same live frame. Section
// boundaries are storage constraints, never extra spaces in a BLE stream.
export function lastPosition(pages: Section[], index: number, style: Typesetting) {
  const trailing = index < pages.length - 1 ? style.spacing : 0
  return pages[index].columns + trailing + WIDTH - 2
}

// Position zero is the first column entering at the right edge. The final
// positions also cover the end of the word sliding out of the left edge.
export function liveWindow(pages: Section[], start: number, style: Typesetting, position = 0) {
  if (
    !pages[start] ||
    !Number.isInteger(position) ||
    position < 0 ||
    position > lastPosition(pages, start, style)
  )
    throw new Error('Choose a position within the current section.')
  let index = start,
    loaded = start,
    offset = position - WIDTH
  let strip = textPixels(pages[start].text, style).columns
  const gap = blank(style.spacing)
  return {
    advance() {
      offset++
      if (index >= pages.length) return null
      while (offset + WIDTH > strip.length && loaded + 1 < pages.length) {
        const part = textPixels(pages[++loaded].text, style).columns
        strip = strip.concat(gap, part)
      }
      const length = pages[index].columns + (index + 1 < pages.length ? style.spacing : 0)
      if (offset >= length) {
        if (++index >= pages.length) return null
        strip = strip.slice(length)
        offset = 0
      }
      const pixels = blank().map((_, x) => strip[offset + x] || 0)
      const position = offset + WIDTH - 1
      return { pixels, index, position, fraction: position / lastPosition(pages, index, style) }
    },
  }
}

export async function playReading(
  r: Reading,
  signal: AbortSignal,
  update: (p: Progress) => void,
  io = defaultIO,
) {
  const { mode, target, pages, start } = r
  if (!pages[start]) throw new Error('Enter some text and choose a section first.')
  if (mode === 'relay' && target?.kind !== 'usb') throw new Error('Timed uploads need USB.')
  if (mode === 'live' && target?.kind !== 'ble') throw new Error('Live frames need Bluetooth.')
  if (mode !== 'preview' && !target) throw new Error('Choose a writable badge.')
  if (
    !Number.isInteger(r.speed) ||
    r.speed < 1 ||
    r.speed > 8 ||
    !Number.isFinite(r.timing) ||
    r.timing < 0.25 ||
    r.timing > 4
  )
    throw new Error('Choose a valid playback speed.')
  let live = false,
    index = start
  async function waitForResume(frame: Pixels) {
    const begin = io.now()
    let refreshed = begin
    while (r.paused?.()) {
      check(signal)
      // Both native transports have an idle watchdog. Keep a paused
      // display stationary without piling up writes or touching storage.
      if (live && io.now() - refreshed >= 5000) {
        await io.liveFrame(livePacket(frame))
        refreshed = io.now()
      }
      await io.delay(100, signal)
    }
    return io.now() - begin
  }
  check(signal)
  try {
    if (mode !== 'preview') await io.awake(true).catch(() => false)
    check(signal)
    if (mode === 'live' || mode === 'preview') {
      if (mode === 'live') {
        update({ index, fraction: 0, stage: 'connecting', pixels: blank() })
        await io.liveStart(target!)
        live = true
      }
      const stream = liveWindow(pages, start, r.style, r.position)
      let due = io.now()
      for (;;) {
        check(signal)
        const step = stream.advance()
        if (!step) break
        index = step.index
        if (live) await io.liveFrame(livePacket(step.pixels))
        update({ ...step, stage: 'playing' })
        // Wait for each acknowledgement. If the radio is slow, stretch time
        // instead of dropping columns or queueing frames indefinitely.
        // Make up for one late step at most, so the pace stays even.
        due = Math.max(due + stepMs(r.speed), io.now() - stepMs(r.speed))
        const remaining = due - io.now()
        if (remaining > 0) await io.delay(remaining, signal)
        if (r.paused?.()) {
          await waitForResume(step.pixels)
          due = io.now()
        }
      }
    } else {
      for (let i = start; i < pages.length; i++) {
        check(signal)
        index = i
        const page = pages[i],
          raw = pageProgram(page, r)
        const strip = textPixels(page.text, r.style).columns
        const writing = (fraction: number) =>
          update({
            index,
            fraction,
            stage: 'writing',
            pixels: strip.slice(0, WIDTH).concat(blank()).slice(0, WIDTH),
          })
        writing(0)
        await io.write(target!, raw, signal, writing)
        check(signal)
        if (mode === 'single') break
        let begin = io.now()
        const total = scrollMs(page.columns, r.speed) * r.timing
        while (io.now() - begin < total) {
          check(signal)
          const fraction = (io.now() - begin) / total
          const x = Math.floor(fraction * (Math.ceil(strip.length / 8) * 8 + WIDTH)) - WIDTH
          const pixels = blank().map((_, j) => strip[x + j] || 0)
          update({ index, fraction, stage: 'playing', pixels })
          if (r.paused?.()) begin += await waitForResume(pixels)
          await io.delay(Math.max(1, Math.min(90, total - (io.now() - begin))), signal)
        }
        if (r.paused?.()) await waitForResume(blank())
      }
    }
    check(signal)
  } finally {
    try {
      if (live) await io.liveStop()
    } finally {
      if (mode !== 'preview') await io.awake(false).catch(() => false)
    }
  }
  update({ index, fraction: 1, stage: 'complete', pixels: blank() })
}
