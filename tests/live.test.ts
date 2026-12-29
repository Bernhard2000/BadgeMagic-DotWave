import { strict as assert } from 'node:assert'
import test from 'node:test'
import { broadcast, playlist, scoreFace, timerFace, wallClock, type BroadcastIO } from '../src/core/live'
import { blank, MASK } from '../src/core/matrix'
import { period } from '../src/core/motion'
import { compile, newProject } from '../src/core/project'

test('clock, timer and scores always produce a usable 44 × 11 frame', () => {
  const midnight = new Date(2010, 0, 1, 0, 2, 7)
  const noon = new Date(2010, 0, 1, 12, 59, 59)
  assert.equal(wallClock(midnight, true, false).caption, '00:02:07')
  assert.equal(wallClock(midnight, false, true).caption, '12:02')
  assert.equal(wallClock(noon, true, true).caption, '12:59:59')
  assert.equal(timerFace(1001, 5000).caption, '00:02')
  assert.equal(timerFace(0, 5000).caption, 'TIME!')
  assert.equal(timerFace(15000, 60000).pixels.filter(n => n & 1024).length, 11)
  for (const f of [
    wallClock(noon, true, false),
    timerFace(60000, 76000),
    scoreFace([
      { name: 'WW', points: 99 },
      { name: 'ÄB', points: 2 },
    ]),
  ]) {
    assert.equal(f.pixels.length, 44)
    assert.ok(f.pixels.every(n => n >= 0 && n <= MASK))
    assert.ok(f.pixels.some(Boolean))
  }
})
test('playlist loops from the current slot, or repeats a single message', () => {
  const compiled = newProject(true).messages.map(m => compile(m, 48))
  const length = period(compiled[2])
  assert.equal(playlist(compiled, 2, length - 1, true).index, 2)
  assert.equal(playlist(compiled, 2, length, true).index, 0)
  assert.equal(playlist(compiled, 2, length + 150, true).index, 0)
  assert.equal(playlist(compiled, 2, length + 150, false).index, 2)
  assert.equal(
    playlist(
      compiled,
      0,
      compiled.map(period).reduce((a, b) => a + b),
      true,
    ).index,
    0,
  )
})
function harness() {
  const controller = new AbortController()
  let now = 0
  const log: string[] = []
  const io: BroadcastIO = {
    now: () => now,
    delay: async ms => {
      now += ms
      if (now > 7500) controller.abort()
    },
    awake: async on => {
      log.push('awake ' + on)
      return true
    },
    liveStart: async () => {
      log.push('start')
      return true
    },
    liveFrame: async data => {
      log.push('frame ' + data[1])
      now += 70
      return true
    },
    liveStop: async () => {
      log.push('end')
      return true
    },
  }
  return { controller, io, log }
}
test('unchanged displays send only idle refreshes and release the radio', async () => {
  const { controller, io, log } = harness()
  await broadcast(
    { kind: 'ble', deviceId: 'badge' },
    controller.signal,
    () => blank().fill(io.now() < 1500 ? 1 : 2),
    () => log.push('ready'),
    io,
  )
  assert.deepEqual(log, [
    'awake true',
    'start',
    'frame 1',
    'ready',
    'frame 2',
    'frame 2',
    'end',
    'awake false',
  ])
})
test('unsupported badges and failed frames never become stored programs', async () => {
  const { controller, io, log } = harness()
  await assert.rejects(
    broadcast({ kind: 'usb', deviceId: 'badge' }, controller.signal, blank, () => {}, io),
    /F055/,
  )
  assert.equal(log.length, 0)
  io.liveFrame = async () => {
    throw new Error('Lost peripheral')
  }
  await assert.rejects(
    broadcast({ kind: 'ble', deviceId: 'badge' }, controller.signal, blank, () => {}, io),
    /Lost peripheral/,
  )
  assert.deepEqual(log, ['awake true', 'start', 'end', 'awake false'])
})
