import { bytes64, errorText, host, type ShowStatus, type Target } from './host'
import { WIDTH, type Pixels } from './matrix'

/**
 * A live display that no longer depends on this page being awake. The editor draws
 * frames ahead of time. The native host plays each one at its wall-clock time.
 */
export type Program = {
  /** Recognize the display again after the editor was reloaded. */
  tag: string
  title: string
  grid: number
  /** Cues fall on anchor + n × grid, so a new second starts exactly on time. */
  anchor: number
  end?: number
  at: (ms: number) => Pixels
  /**
   * A long text has its own time, which starts at 0 with its first column. The host waits
   * for a slow radio, a lost badge or a pause instead of skipping columns.
   * `strip` returns the columns that pass by, beginning with the left edge of picture `first`.
   */
  text?: { from: number; strip: (first: number, count: number) => Pixels }
}
/** Texts are recognized by their tag, even after a reload without their program. */
export const isText = (tag: string) => tag.startsWith('text-')
export type Chunk = {
  from: number
  to: number
  frames: string
  times: number[]
  order: number[]
  /** The frames are one strip, and `order` names the first column of each picture. */
  scroll?: true
  last: boolean
}
export const CHUNK_MS = 5 * 60_000
/** The system may close a hidden editor at any time. Hand over as much as possible, up to a full evening. */
export const AHEAD_MS = 12 * 3_600_000 - CHUNK_MS
/** Fast playlists change up to 40 times per second. Hosts hold 600,000 waiting changes. */
export const MAX_WAITING = 400_000

const pack = (columns: Pixels) => {
  const raw = new Uint8Array(columns.length * 2)
  const view = new DataView(raw.buffer)
  columns.forEach((n, x) => view.setUint16(x * 2, n, true))
  return bytes64(raw)
}

export function render(program: Program, from: number, to: number): Chunk {
  const { grid, anchor, end, text } = program
  const stop = end === undefined ? to : Math.min(to, end)
  if (text) {
    const count = Math.ceil((stop - from) / grid)
    const order = Array.from({ length: count }, (_, i) => i)
    const frames = pack(text.strip(Math.round(from / grid), count + WIDTH - 1))
    return {
      from,
      to: stop,
      frames,
      times: order.map(i => i * grid),
      order,
      scroll: true,
      last: stop === end,
    }
  }
  const known = new Map<string, number>()
  const unique: Pixels[] = []
  const times: number[] = []
  const order: number[] = []
  const cue = (ms: number) => {
    const pixels = program.at(ms)
    const key = pixels.join()
    let index = known.get(key)
    if (index === undefined) {
      known.set(key, (index = unique.length))
      unique.push(pixels)
    }
    if (order.at(-1) === index) return
    times.push(ms - from)
    order.push(index)
  }
  cue(from)
  let next = anchor + Math.ceil((from - anchor) / grid) * grid
  if (next === from) next += grid
  for (; next < stop; next += grid) cue(next)
  return { from, to: stop, frames: pack(unique.flat()), times, order, last: stop === end }
}

export type Phase = 'idle' | 'connecting' | 'playing' | 'reconnecting' | 'stopping'
export type SessionState = {
  phase: Phase
  tag: string
  title: string
  device: string
  paused: boolean
  error: string
}
export type SessionIO = Pick<
  typeof host,
  'showStart' | 'showQueue' | 'showStatus' | 'showPause' | 'showStop'
> & {
  now: () => number
  hidden: () => boolean
}
const idle: SessionState = { phase: 'idle', tag: '', title: '', device: '', paused: false, error: '' }

export class Session {
  state = idle
  private listeners = new Set<() => void>()
  program: Program | undefined
  /** Where a text was at the last report, and how fast it moved since the one before. */
  private place = { at: 0, seen: 0, rate: 1 }
  private queued = 0
  private last = false
  private chunks: { to: number; count: number }[] = []
  private revision = 0
  private filling = false
  private timer: ReturnType<typeof setInterval> | undefined
  constructor(
    private io: SessionIO = { ...host, now: () => Date.now(), hidden: () => document.hidden },
    private poll = 1000,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  snapshot = () => this.state
  private set(change: Partial<SessionState>) {
    this.state = { ...this.state, ...change }
    for (const listener of this.listeners) listener()
  }
  get active() {
    return this.state.phase !== 'idle'
  }

  async start(target: Target, device: string, program: Program) {
    if (this.active) throw new Error('Stop the live display first.')
    if (target.kind !== 'ble') throw new Error('A live display needs a Bluetooth badge with F055.')
    this.program = program
    this.set({ ...idle, phase: 'connecting', tag: program.tag, title: program.title, device })
    try {
      await this.io.showStart(target, program.title, program.tag, !!program.text)
    } catch (e) {
      this.finish(errorText(e))
      return false
    }
    this.queued = program.text?.from ?? 0
    this.chunks = []
    this.last = false
    this.place = { at: this.queued, seen: this.io.now(), rate: 1 }
    this.set({ phase: 'playing' })
    this.watch()
    await this.fill()
    return true
  }

  /**
   * Continue a show that outlived the page. Without a program it plays what is already queued.
   * Returns the last report, which also tells where a finished text stopped.
   */
  async resume(rebuild: (tag: string) => Program | undefined) {
    if (this.active) return
    let status: ShowStatus
    try {
      status = await this.io.showStatus()
    } catch {
      return
    }
    if (status.state === 'idle' || status.state === 'ended' || this.active) return status
    this.program = rebuild(status.tag)
    this.queued = Math.max(status.until, 0)
    this.last = !this.program
    this.place = { at: status.at ?? 0, seen: this.io.now(), rate: 1 }
    const { state: phase, tag, title, paused = false } = status
    this.set({ ...idle, phase, tag, title, paused })
    this.watch()
    void this.fill()
    return status
  }

  /** The current time of a text. Between two reports it is estimated from its pace. */
  position() {
    const { at, seen, rate } = this.place
    const { phase, paused } = this.state
    const moving = phase === 'playing' && !paused
    return at + (moving ? rate * Math.min(this.io.now() - seen, 2 * this.poll) : 0)
  }

  async pause(paused: boolean) {
    if (!isText(this.state.tag)) return
    this.place = { at: this.position(), seen: this.io.now(), rate: 1 }
    this.set({ paused })
    await this.io.showPause(paused).catch(() => {})
  }

  /** Replace everything from now on, for example after a point was scored. */
  update(program: Program) {
    if (!this.active || this.state.phase === 'stopping' || isText(this.state.tag)) return
    this.program = program
    this.revision++
    this.queued = 0
    this.last = false
    if (program.tag !== this.state.tag || program.title !== this.state.title)
      this.set({ tag: program.tag, title: program.title })
    if (this.state.phase !== 'connecting') void this.fill()
  }

  async stop() {
    if (!this.active || this.state.phase === 'stopping') return
    this.set({ phase: 'stopping' })
    try {
      await this.io.showStop()
    } catch (e) {
      this.finish(errorText(e))
    }
  }

  private finish(error = '') {
    clearInterval(this.timer)
    this.revision++
    this.state = { ...idle, error }
    for (const listener of this.listeners) listener()
  }

  private watch() {
    clearInterval(this.timer)
    this.timer = setInterval(() => void this.check(), this.poll)
  }
  private async check() {
    try {
      const status = await this.io.showStatus()
      if (!this.active) return
      if ('at' in status && status.at !== undefined) {
        const seen = this.io.now()
        const passed = seen - this.place.seen
        const rate = passed > 0 ? Math.max(0, Math.min(1, (status.at - this.place.at) / passed)) : 1
        this.place = { at: status.at, seen, rate }
      }
      if (status.state === 'idle' || status.state === 'ended') return this.finish(status.error ?? '')
      const paused = status.paused ?? false
      if (
        this.state.phase !== 'stopping' &&
        (this.state.phase !== status.state || this.state.paused !== paused)
      )
        this.set({ phase: status.state, paused, error: status.error ?? '' })
    } catch {
      // The host answers again after a pause. Its player does not depend on this page.
    }
    void this.fill()
  }

  private async fill() {
    if (this.filling) return
    this.filling = true
    try {
      while (this.program && this.active && this.state.phase !== 'stopping' && !this.last) {
        const { program, revision, queued } = this
        const now = program.text ? this.place.at : this.io.now()
        if (queued >= now + AHEAD_MS) break
        // The host waits when a text runs out of columns, so nothing is ever replaced.
        const replace = !program.text && queued <= now
        this.chunks = replace ? [] : this.chunks.filter(chunk => chunk.to > now)
        if (this.chunks.reduce((sum, chunk) => sum + chunk.count, 0) > MAX_WAITING) break
        const from = replace ? now : queued
        if (program.end !== undefined && from >= program.end) {
          this.last = true
          break
        }
        // Every chunk of a text begins with a new column.
        const span = program.text ? Math.floor(CHUNK_MS / program.grid) * program.grid : CHUNK_MS
        const chunk = render(program, from, from + span)
        await this.io.showQueue({ ...chunk, replace })
        if (revision !== this.revision) continue
        this.queued = chunk.to
        this.chunks.push({ to: chunk.to, count: chunk.times.length })
        this.last = chunk.last
        // Let the page draw between chunks. Hidden pages throttle timers, so work through.
        if (!this.io.hidden()) await new Promise(resolve => setTimeout(resolve, 0))
      }
    } catch (e) {
      if (this.active && this.state.phase !== 'stopping') this.set({ error: errorText(e) })
    } finally {
      this.filling = false
    }
  }
}
export const session = new Session()
