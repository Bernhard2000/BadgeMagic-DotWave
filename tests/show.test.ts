import { strict as assert } from 'node:assert'
import test from 'node:test'
import { scenes } from '../src/art'
import { MASK } from '../src/core/matrix'
import { compile } from '../src/core/project'
import { PROGRAM_LIMIT, usedBytes } from '../src/core/protocol'
import {
  countdownText,
  createShow,
  defaultParty,
  newYear,
  partyScenes,
  partyTarget,
  storedParty,
  zones,
} from '../src/core/show'
import { textPixels, defaults } from '../src/core/text'

const midnight = new Date(2027, 0, 1).getTime()
const party = defaultParty('de-AT')

test('the target is the coming midnight, or the one being celebrated', () => {
  assert.equal(newYear(new Date(2026, 11, 30, 12)), midnight)
  assert.equal(newYear(new Date(2026, 11, 31, 23, 59, 59, 999)), midnight)
  assert.equal(newYear(new Date(2027, 0, 1, 0, 59)), midnight)
  assert.equal(newYear(new Date(2027, 0, 1, 1, 0)), new Date(2028, 0, 1).getTime())
  assert.equal(partyTarget({ ...party, kind: 'event', date: '' }, new Date()), null)
  assert.equal(
    partyTarget({ ...party, kind: 'event', date: '2027-05-04T18:30' }, new Date()),
    new Date(2027, 4, 4, 18, 30).getTime(),
  )
})
test('the countdown rounds up and never shows a second twice', () => {
  assert.equal(countdownText(3_600_000), '01:00:00')
  assert.equal(countdownText(3_599_001), '01:00:00')
  assert.equal(countdownText(3_599_000), '59:59')
  assert.equal(countdownText(47 * 3_600_000), '47:00:00')
})
test('every second of the final minute appears for exactly that second', () => {
  const show = createShow(party, midnight)
  for (let s = 60; s > 0; s--)
    for (const ms of [0, 50, 500, 950])
      assert.equal(show.at(midnight - s * 1000 + ms).caption, String(s), s + ' ' + ms)
  assert.equal(show.at(midnight).caption, '2027')
  assert.ok(show.at(midnight).pixels.every(n => n === MASK))
  assert.equal(show.at(midnight + 1000).caption, '2026')
  assert.equal(show.at(midnight + 2500).caption, '2027')
  assert.equal(createShow({ ...party, offset: 5 }, midnight).at(midnight - 500).caption, '2027')
})
test('all acts draw complete frames and mix countdown, scenes, phrases and the clock', () => {
  const show = createShow(party, midnight)
  const seen = new Set<string>()
  for (let ms = midnight - 45 * 60_000; ms < show.end; ms += 850) {
    const { pixels, caption } = show.at(ms)
    assert.equal(pixels.length, 44)
    assert.ok(pixels.every(n => Number.isInteger(n) && n >= 0 && n <= MASK))
    seen.add(caption)
  }
  for (const id of party.scenes) assert.ok(seen.has(scenes.find(s => s.id === id)!.name), id)
  assert.ok(seen.has('GUTEN RUTSCH! :clover:'))
  assert.ok(seen.has('PROSIT NEUJAHR! :wine:'))
  assert.ok(seen.has('23:20'))
  assert.ok(seen.has('NOCH'))
})
test('the walls of the final countdown never fill a column pair of the badge', () => {
  const show = createShow(party, midnight)
  let walls = 0
  for (let left = 10_000; left > 3000; left -= show.grid) {
    const { pixels } = show.at(midnight - left)
    for (let x = 0; x < 44; x += 2) {
      if (Math.abs(x - 21) < 10) continue
      assert.ok(!(pixels[x] === MASK && pixels[x + 1] === MASK), `${left} ms, column ${x}`)
      if (pixels[x] === MASK || pixels[x + 1] === MASK) walls++
    }
  }
  assert.ok(walls > 200, String(walls))
})
test('the current time returns often, except in the final minute', () => {
  const two = (n: number) => String(n).padStart(2, '0')
  const time = (ms: number) => two(new Date(ms).getHours()) + ':' + two(new Date(ms).getMinutes())
  for (const every of [10, 20, 60, 120]) {
    const show = createShow({ ...party, every }, midnight)
    let last = midnight - 90 * 60_000
    for (let ms = last; ms < show.end; ms += 250) {
      const { caption } = show.at(ms)
      const minute = ms >= midnight - 60_000 && ms < midnight + 14_000
      if (minute) {
        assert.notEqual(caption, time(ms))
        last = ms
      } else if (caption === time(ms)) last = ms
      assert.ok(ms - last <= 30_000, every + ': no clock for 30 s at ' + new Date(ms).toTimeString())
    }
  }
  const hidden = createShow({ ...party, clock: false }, midnight)
  for (let ms = midnight - 600_000; ms < midnight + 600_000; ms += 500)
    if (ms < midnight - 60_000 || ms > midnight + 14_000) assert.notEqual(hidden.at(ms).caption, time(ms))
  // A rehearsal shows the time as it will be on the night.
  const now = new Date(2026, 11, 30, 15, 7).getTime()
  const trial = createShow(party, now, true, midnight)
  const seen = new Set<string>()
  for (let ms = now + 14_000; ms < now + 50_000; ms += 250) seen.add(trial.at(ms).caption)
  assert.ok(seen.has('00:00'))
})
test('the tour announces each zone at its own midnight, but never disturbs the local one', () => {
  const show = createShow(party, midnight)
  const tokyo = Date.UTC(2026, 11, 31, 15)
  if (Math.abs(tokyo - midnight) > 3_600_000) assert.match(show.at(tokyo + 2000).caption, /2027 IN TOKIO/)
  assert.doesNotMatch(createShow({ ...party, tour: false }, midnight).at(tokyo + 2000).caption, /TOKIO/)
  for (let ms = midnight - 599_000; ms < midnight + 14_000; ms += 500)
    assert.doesNotMatch(show.at(ms).caption, / IN /)
  for (const [, ...names] of zones)
    for (const name of names) assert.deepEqual(textPixels(name, defaults).missing, [], name)
})
test('an empty selection still produces a countdown and a celebration', () => {
  const plain = createShow({ ...party, kind: 'event', title: 'JA!', scenes: [], tour: false }, midnight)
  assert.equal(plain.at(midnight - 30_000).caption, '30')
  assert.match(plain.at(midnight - 1_800_000 + 5000).caption, /29:55|23:30/)
  assert.equal(plain.at(midnight + 60_000).pixels.length, 44)
  assert.ok(partyScenes.every(id => scenes.some(s => s.id === id)))
})
test('the stored set fits stock memory and its 42 frame limit', () => {
  for (const stride of [44, 48] as const) {
    const project = storedParty(party, midnight, stride)
    const slots = project.messages.map(m => compile(m, stride))
    assert.ok(usedBytes(slots.map(s => s.slot)) <= PROGRAM_LIMIT)
    for (const { frames, slot, missing } of slots) {
      assert.ok(frames.length <= 42 && slot.columns.length <= 2040)
      assert.deepEqual(missing, [])
    }
    assert.equal(new Set(project.messages.map(m => m.id)).size, project.messages.length)
  }
})
