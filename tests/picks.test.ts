import assert from 'node:assert/strict'
import test from 'node:test'
import {
  mergePicks,
  movePin,
  noPicks,
  parsePicks,
  pickDesigns,
  PLACES,
  recordUse,
  renamePicks,
  steady,
} from '../src/core/picks'

const DAY = 86_400_000
const all = () => true
const usual = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']

test('pins come first, then frequent designs, then the usual suggestions', () => {
  let picks = noPicks()
  assert.deepEqual(pickDesigns(picks, all, usual), { keys: usual, pinned: 0 })
  for (const key of ['x', 'y', 'y', 'c']) picks = recordUse(picks, key, 1000)
  picks = { ...picks, pins: ['z', 'a'] }
  assert.deepEqual(pickDesigns(picks, all, usual, PLACES, 1000), {
    keys: ['z', 'a', 'y', 'x', 'c', 'b', 'd', 'e'],
    pinned: 2,
  })
  // A deleted design leaves its place to the next one and returns with the design.
  assert.deepEqual(
    pickDesigns(picks, key => key !== 'z', usual, 3, 1000),
    { keys: ['a', 'y', 'x'], pinned: 1 },
  )
})

test('old habits fade and the history stays small', () => {
  let picks = noPicks()
  for (let i = 0; i < 6; i++) picks = recordUse(picks, 'old', 0)
  for (let i = 0; i < 2; i++) picks = recordUse(picks, 'new', 90 * DAY)
  assert.deepEqual(pickDesigns(picks, all, [], 2, 90 * DAY).keys, ['new', 'old'])
  assert.deepEqual(pickDesigns(picks, all, [], 2, 0).keys, ['old', 'new'])
  for (let i = 0; i < 200; i++) picks = recordUse(picks, 'design-' + i, 91 * DAY)
  assert.equal(Object.keys(picks.uses).length, 60)
})

test('buttons keep their place while the ranking changes', () => {
  assert.deepEqual(steady([], ['a', 'b', 'c'], 0), ['a', 'b', 'c'])
  assert.deepEqual(steady(['a', 'b', 'c'], ['c', 'a', 'b'], 0), ['a', 'b', 'c'])
  assert.deepEqual(steady(['a', 'b', 'c'], ['n', 'c', 'a'], 0), ['a', 'n', 'c'])
  assert.deepEqual(steady(['a', 'b', 'c'], ['p', 'c', 'a'], 1), ['p', 'a', 'c'])
  assert.deepEqual(steady(['a', 'b', 'c', 'd'], ['x', 'y'], 0), ['x', 'y'])
})

test('pins move by one place and stop at the ends', () => {
  assert.deepEqual(movePin(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c'])
  assert.deepEqual(movePin(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b'])
  assert.deepEqual(movePin(['a', 'b'], 'a', -1), ['a', 'b'])
  assert.deepEqual(movePin(['a', 'b'], 'b', 1), ['a', 'b'])
  assert.deepEqual(movePin(['a', 'b'], 'x', 1), ['a', 'b'])
})

test('damaged settings are ignored and backups only fill free places', () => {
  for (const bad of [null, 7, [], 'x']) assert.deepEqual(parsePicks(bad), noPicks())
  assert.deepEqual(
    parsePicks({ pins: ['a', 'a', 4], uses: { a: [1, 2], b: 'x', c: [1, null], d: [-1, 2] } }),
    {
      pins: ['a'],
      uses: { a: [1, 2] },
    },
  )
  const mine = { pins: usual.slice(0, 7), uses: { a: [2, 50], b: [1, 9] } } as ReturnType<typeof noPicks>
  const other = { pins: ['a', 'x', 'y'], uses: { a: [9, 10], b: [5, 20], c: [1, 1] } } as typeof mine
  assert.deepEqual(mergePicks(mine, other), {
    pins: [...usual.slice(0, 7), 'x'],
    uses: { a: [2, 50], b: [5, 20], c: [1, 1] },
  })
  assert.deepEqual(
    renamePicks(other, key => (key === 'x' ? undefined : key.toUpperCase())),
    { pins: ['A', 'Y'], uses: { A: [9, 10], B: [5, 20], C: [1, 1] } },
  )
})
