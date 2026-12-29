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
}
export type Chunk = {
  from: number
  to: number
  frames: string
  times: number[]
  order: number[]
  last: boolean
}
export const CHUNK_MS = 5 * 60_000
/** The system may close a hidden editor at any time. Hand over as much as possible, up to a full evening. */
export const AHEAD_MS = 12 * 3_600_000 - CHUNK_MS
/** Fast playlists change up to 40 times per second. Hosts hold 600,000 waiting changes. */
export const MAX_WAITING = 400_000

export function render(program: Program, from: number, to: number): Chunk {
  const { grid, anchor, end } = program
  const stop = end === undefined ? to : Math.min(to, end)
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
  const raw = new Uint8Array(unique.length * WIDTH * 2)
  const view = new DataView(raw.buffer)
  unique.forEach((pixels, i) => pixels.forEach((n, x) => view.setUint16((i * WIDTH + x) * 2, n, true)))
  return { from, to: stop, frames: bytes64(raw), times, order, last: stop === end }
}

export type Phase = 'idle' | 'connecting' | 'playing' | 'reconnecting' | 'stopping'
export type SessionState = { phase: Phase; tag: string; title: string; device: string; error: string }
export type SessionIO = Pick<typeof host, 'showStart' | 'showQueue' | 'showStatus' | 'showStop'> & {
  now: () => number
  hidden: () => boolean
}
const idle: SessionState = { phase: 'idle', tag: '', title: '', device: '', error: '' }

export class Session {
  state = idle
  private listeners = new Set<() => void>()
  private program: Program | undefined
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
    this.set({ phase: 'connecting', tag: program.tag, title: program.title, device, error: '' })
    try {
      await this.io.showStart(target, program.title, program.tag)
    } catch (e) {
      this.finish(errorText(e))
      return false
    }
    this.queued = 0
    this.last = false
    this.set({ phase: 'playing' })
    this.watch()
    await this.fill()
    return true
  }

  /** Continue a show that outlived the page. Without a program it plays what is already queued. */
  async resume(rebuild: (tag: string) => Program | undefined) {
    if (this.active) return
    let status: ShowStatus
    try {
      status = await this.io.showStatus()
    } catch {
      return
    }
    if (status.state === 'idle' || status.state === 'ended' || this.active) return
    this.program = rebuild(status.tag)
    this.queued = Math.max(status.until, 0)
    this.last = !this.program
    this.set({ phase: status.state, tag: status.tag, title: status.title, device: '', error: '' })
    this.watch()
    void this.fill()
  }

  /** Replace everything from now on, for example after a point was scored. */
  update(program: Program) {
    if (!this.active || this.state.phase === 'stopping') return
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
    this.program = undefined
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
      if (status.state === 'idle' || status.state === 'ended') return this.finish(status.error ?? '')
      if (this.state.phase !== 'stopping' && this.state.phase !== status.state)
        this.set({ phase: status.state, error: status.error ?? '' })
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
        const now = this.io.now()
        if (queued >= now + AHEAD_MS) break
        const replace = queued <= now
        this.chunks = replace ? [] : this.chunks.filter(chunk => chunk.to > now)
        if (this.chunks.reduce((sum, chunk) => sum + chunk.count, 0) > MAX_WAITING) break
        const from = replace ? now : queued
        if (program.end !== undefined && from >= program.end) {
          this.last = true
          break
        }
        const chunk = render(program, from, from + CHUNK_MS)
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
