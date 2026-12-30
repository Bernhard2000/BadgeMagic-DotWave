import { strict as assert } from 'node:assert'
import test from 'node:test'
import type { ShowStatus } from '../src/core/host'
import { blank, type Pixels } from '../src/core/matrix'
import {
  AHEAD_MS,
  CHUNK_MS,
  MAX_WAITING,
  render,
  Session,
  type Program,
  type SessionIO,
} from '../src/core/session'
import { createShow, defaultParty } from '../src/core/show'
import { textProgram } from '../src/core/reader'
import { defaults, paginate } from '../src/core/text'

function unpack(frames: string): Pixels[] {
  const raw = Buffer.from(frames, 'base64')
  return Array.from({ length: raw.length / 88 }, (_, i) =>
    Array.from({ length: 44 }, (_, x) => raw.readUInt16LE((i * 44 + x) * 2)),
  )
}
const counter = (grid = 1000): Program => ({
  tag: 'test',
  title: 'Counter',
  grid,
  anchor: 0,
  at: ms => blank().fill(Math.floor(ms / 1000) % 2048),
})

test('chunks contain each picture once and change exactly on the grid', () => {
  const chunk = render({ ...counter(250), at: ms => blank().fill(Math.floor(ms / 1000) % 3) }, 1600, 7600)
  assert.deepEqual(chunk.times, [0, 400, 1400, 2400, 3400, 4400, 5400])
  assert.deepEqual(chunk.order, [0, 1, 2, 0, 1, 2, 0])
  assert.deepEqual(
    unpack(chunk.frames).map(f => f[0]),
    [1, 2, 0],
  )
  assert.equal(render({ ...counter(), end: 5000 }, 1000, 9000).to, 5000)
  assert.equal(render({ ...counter(), end: 5000 }, 1000, 9000).last, true)
})
test('midnight falls on a frame boundary in the queued New Year show', () => {
  const target = new Date(2027, 0, 1).getTime()
  const show = createShow(defaultParty('de'), target)
  const from = target - 12_345
  const chunk = render(
    { tag: 'party', title: '', grid: show.grid, anchor: target, end: show.end, at: ms => show.at(ms).pixels },
    from,
    from + 20_000,
  )
  const index = chunk.times.indexOf(target - from)
  assert.ok(index > 0)
  const pictures = unpack(chunk.frames)
  assert.deepEqual(pictures[chunk.order[index]], show.at(target).pixels)
  for (let s = 10; s > 0; s--) assert.ok(chunk.times.includes(target - s * 1000 - from), String(s))
})

function harness() {
  let now = 1_000_000
  let status: ShowStatus = { state: 'playing', title: '', tag: '', until: 0 }
  const queued: { from: number; to: number; replace: boolean; last: boolean }[] = []
  const log: string[] = []
  const io: SessionIO = {
    now: () => now,
    hidden: () => true,
    showStart: async (_target, _title, _tag, paced) => !!log.push(paced ? 'start text' : 'start'),
    showQueue: async ({ from, to, replace, last }) => !!queued.push({ from, to, replace, last }),
    showStatus: async () => status,
    showPause: async on => !!log.push(on ? 'pause' : 'resume'),
    showStop: async () => {
      log.push('stop')
      status = { state: 'ended' }
      return true
    },
  }
  return {
    io,
    queued,
    log,
    advance: (ms: number) => (now += ms),
    report: (next: ShowStatus) => (status = next),
  }
}
const settle = () => new Promise(resolve => setTimeout(resolve, 15))
const badge = { kind: 'ble', deviceId: 'x' } as const

test('a session stays hours ahead, tops up, replaces on change and stops', async () => {
  const h = harness()
  const session = new Session(h.io, 3)
  assert.ok(await session.start(badge, 'Badge', counter(60_000)))
  assert.equal(h.queued.length, AHEAD_MS / CHUNK_MS)
  assert.deepEqual(
    h.queued.map(c => c.replace),
    [true, ...Array(AHEAD_MS / CHUNK_MS - 1).fill(false)],
  )
  for (let i = 1; i < h.queued.length; i++) assert.equal(h.queued[i].from, h.queued[i - 1].to)
  // An hour in a throttled background tab is caught up in a single wake-up.
  h.advance(3_600_000)
  await settle()
  assert.equal(h.queued.length, AHEAD_MS / CHUNK_MS + 12)
  h.report({ state: 'reconnecting', title: '', tag: '', until: 0, error: 'Out of range' })
  await settle()
  assert.equal(session.state.phase, 'reconnecting')
  h.queued.length = 0
  session.update({ ...counter(60_000), title: 'Other', end: 4_600_000 + 7 * 60_000 })
  await settle()
  assert.deepEqual(
    h.queued.map(c => [c.replace, c.last]),
    [
      [true, false],
      [false, true],
    ],
  )
  assert.equal(session.state.title, 'Other')
  await session.stop()
  await settle()
  assert.equal(session.state.phase, 'idle')
  assert.deepEqual(h.log, ['start', 'stop'])
})
test('failures are reported and a running show is found again after a reload', async () => {
  const h = harness()
  h.io.showStart = async () => {
    throw new Error('F055 service not present.')
  }
  const session = new Session(h.io, 3)
  assert.equal(await session.start(badge, 'Badge', counter()), false)
  assert.match(session.state.error, /F055/)
  assert.equal(session.active, false)
  await assert.rejects(session.start({ kind: 'usb', deviceId: 'x' }, '', counter()), /F055/)

  h.report({ state: 'playing', title: 'New Year', tag: 'party', until: 1_300_000 })
  await session.resume(tag => (tag === 'party' ? counter(60_000) : undefined))
  await settle()
  assert.equal(session.state.title, 'New Year')
  assert.equal(h.queued[0].from, 1_300_000)
  assert.equal(h.queued[0].replace, false)
  h.report({ state: 'ended', error: 'The editor stopped supplying frames.' })
  await settle()
  assert.equal(session.state.phase, 'idle')
  assert.match(session.state.error, /editor/)
})

test('an evening is handed over completely, while busy playlists respect the host limit', async () => {
  const h = harness()
  const session = new Session(h.io, 1000)
  const target = 1_000_000 + 9 * 3_600_000
  await session.start(badge, 'Badge', { ...counter(60_000), end: target })
  assert.equal(h.queued.at(-1)!.to, target)
  assert.equal(h.queued.at(-1)!.last, true)
  await session.stop()

  const busy = harness()
  const loop = new Session(busy.io, 1000)
  let n = 0
  await loop.start(badge, 'Badge', { ...counter(25), at: () => blank().fill(n++ % 2) })
  const cues = (busy.queued.at(-1)!.to - 1_000_000) / 25
  assert.ok(cues > MAX_WAITING && cues < 600_000, String(cues))
  await loop.stop()
})

const words = 'A long text for the way home. '.repeat(6000)
const style = { ...defaults }
const story = (tag = 'text-a-1', from = { column: 0, entrance: 0 }) =>
  textProgram(paginate(words, style).pages, style, 2, from, tag)

test('a text is queued in its own time, however late the badge is', async () => {
  const h = harness()
  const session = new Session(h.io, 3)
  const program = story('text-a-1', { column: 1000, entrance: 43 })
  const playing = (at: number, paused = false) =>
    h.report({ state: 'playing', title: '', tag: program.tag, until: 0, at, paused })
  playing(program.text.from)
  assert.ok(await session.start(badge, 'Badge', program))
  assert.deepEqual(h.log, ['start text'])
  const first = h.queued[0]
  assert.equal(first.from, 1043 * 175)
  assert.ok(h.queued.every(c => !c.replace && (c.from - first.from) % 175 === 0))
  for (let i = 1; i < h.queued.length; i++) assert.equal(h.queued[i].from, h.queued[i - 1].to)
  const until = h.queued.at(-1)!.to
  assert.ok(until >= first.from + AHEAD_MS && until < program.end)

  // Hours pass, but the badge was away. Nothing is replaced or skipped.
  const count = h.queued.length
  h.advance(5 * 3_600_000)
  await settle()
  assert.equal(h.queued.length, count)
  playing(first.from + 3_600_000)
  await settle()
  assert.equal(h.queued[count].from, until)
  assert.ok(h.queued.length > count + 10)

  // Other live settings do not touch a running text.
  session.update(counter())
  assert.equal(session.state.tag, program.tag)
  await session.pause(true)
  assert.deepEqual(h.log, ['start text', 'pause'])
  assert.equal(session.state.paused, true)
  playing(first.from + 3_600_000, true)
  await settle()
  const held = session.position()
  h.advance(60_000)
  assert.equal(session.position(), held)
  await session.pause(false)
  h.report({ state: 'ended', tag: program.tag, at: first.from + 7_000_000 })
  await settle()
  assert.equal(session.state.phase, 'idle')
  assert.equal(session.position(), first.from + 7_000_000)
})
test('the place in a text is estimated between reports at the pace of the radio', async () => {
  const h = harness()
  const session = new Session(h.io, 1000)
  h.report({ state: 'playing', title: '', tag: 'text-a-1', until: 1e9, at: 5000 })
  const status = await session.resume(() => story())
  assert.ok(status && 'at' in status && status.at === 5000)
  h.advance(400)
  assert.equal(session.position(), 5400)
  h.advance(60_000)
  assert.equal(session.position(), 7000)
  await session.stop()
  h.report({ state: 'ended', tag: 'text-a-1', at: 7000 })
  assert.ok((await new Session(h.io).resume(() => undefined))?.state === 'ended')
})
