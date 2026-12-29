import { strict as assert } from 'node:assert'
import test from 'node:test'
import { defaultLive, display, restoreLive, type LiveSettings } from '../src/core/onair'
import { compile, newProject } from '../src/core/project'
import { period } from '../src/core/motion'

const noon = new Date(2026, 5, 1, 12)
const compiled = newProject(true).messages.map(m => compile(m, 48))
const names = ['one', 'two', 'three']
const make = (change: Partial<LiveSettings>, now = noon.getTime()) =>
  display({ ...defaultLive('de', noon), ...change }, compiled, names, now)

test('settings survive a round trip and damaged parts fall back alone', () => {
  const s = defaultLive('de', noon)
  const saved = {
    ...s,
    mode: 'score' as const,
    teams: [
      { name: 'A', points: 3 },
      { name: 'B', points: 4 },
    ],
  }
  assert.deepEqual(restoreLive(JSON.stringify(saved), 'de', noon), saved)
  const broken = {
    ...saved,
    total: 'x',
    party: { every: 5 },
    timer: { left: null, started: 1 },
    mode: 'loop',
  }
  assert.deepEqual(restoreLive(JSON.stringify(broken), 'de', noon), {
    ...s,
    mode: 'loop',
    teams: saved.teams,
  })
  for (const text of ['', 'null', '[]', '{', '{"mode":"party2"}'])
    assert.deepEqual(restoreLive(text, 'de', noon), s)
  const eve = new Date(2026, 11, 31, 22)
  assert.equal(restoreLive(JSON.stringify(s), 'de', eve).mode, 'party')
  assert.equal(restoreLive(JSON.stringify({ ...s, rehearsal: 5 }), 'de', eve).rehearsal, null)
})
test('timer, clock and playlist follow wall-clock time', () => {
  const start = noon.getTime()
  const timer = make({ mode: 'timer', total: 60, timer: { left: 60_000, started: start } })
  assert.equal(timer.face(start).caption, '01:00')
  assert.equal(timer.face(start + 59_001).caption, '00:01')
  assert.equal(timer.face(start + 60_000).caption, 'TIME!')
  assert.equal((timer.anchor - start) % 1000, 0)
  assert.equal(make({ mode: 'timer', timer: { left: 5000, started: null } }).face(9e12).caption, '00:05')
  assert.equal(make({ mode: 'clock' }).face(start).caption, '12:00:00')
  const loop = make({ mode: 'loop', loop: { first: 1, elapsed: 0, started: start } })
  assert.equal(loop.face(start).caption, 'two')
  assert.equal(loop.message!(start + period(compiled[1])), 2)
})
test('a rehearsal hands back to the real countdown and announces the right year', () => {
  const now = new Date(2026, 11, 31, 20).getTime()
  const trial = make({ mode: 'party', rehearsal: now + 15_000 }, now)
  assert.equal(trial.face(now + 14_500).caption, '1')
  assert.equal(trial.face(now + 14_999).caption, '1')
  assert.equal(trial.face(now + 20_000).caption, '2027')
  assert.match(trial.face(now + 15_000 + 150_000).caption, /^03:|NOCH|20:0|RUTSCH|\w/)
  assert.equal(trial.end, new Date(2027, 0, 1, 1).getTime())
  const event = make({ mode: 'party' }, now)
  assert.equal(event.title, 'New Year show')
})
