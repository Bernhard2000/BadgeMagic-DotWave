import { strict as assert } from 'node:assert'
import test from 'node:test'
import { blank, defaultBrush, draw, translate, flipY, MASK } from '../src/core/matrix'
import { encode, filmstrip, livePacket, MAX_COLUMNS, type Slot } from '../src/core/protocol'

const one: Slot = {
  mode: 0,
  speed: 1,
  columns: [1, 2, 4, 8, 16, 32, 64, 128, 256],
  blink: true,
  border: false,
}
test('header and legacy 8 × 11 chunks are MSB-first with separate slot padding', () => {
  const two: Slot = { columns: [MASK], mode: 8, speed: 8, blink: false, border: true }
  const bytes = encode([one, two], 25, new Date(2026, 11, 29, 1, 15, 17))
  assert.equal(bytes.length, 97)
  assert.deepEqual(
    [...bytes.slice(0, 20)],
    [119, 97, 110, 103, 0, 64, 1, 2, 0, 120, 0, 0, 0, 0, 0, 0, 0, 2, 0, 1],
  )
  assert.deepEqual([...bytes.slice(38, 44)], [26, 12, 29, 1, 15, 17])
  assert.deepEqual(
    [...bytes.slice(64, 86)],
    [128, 64, 32, 16, 8, 4, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 0, 0],
  )
  assert.deepEqual([...bytes.slice(86)], Array(11).fill(128))
})
test('lengths are big endian and writes fail closed at the 8 KiB limit', () => {
  assert.equal(MAX_COLUMNS, 5904)
  const bytes = encode([{ ...one, columns: blank(MAX_COLUMNS) }], 100)
  assert.deepEqual([...bytes.slice(16, 18)], [2, 226])
  assert.equal(bytes.length, 8182)
  for (const columns of [blank(MAX_COLUMNS + 1), [], [-1], [2048], [0.1]])
    assert.throws(() => encode([{ ...one, columns }], 100))
  assert.throws(() => encode([], 100))
  assert.throws(() => encode(Array(9).fill(one), 100))
  assert.throws(() => encode([{ ...one, speed: 9 }], 100))
  assert.equal(encode(Array(8).fill(one), 75)[6], 255)
})
test('live profile uses low byte first and a separate opcode', () => {
  const f = blank()
  f[0] = 1025
  f[43] = 511
  const p = livePacket(f)
  assert.deepEqual([...p.slice(0, 3)], [3, 1, 4])
  assert.deepEqual([...p.slice(87)], [255, 1])
  assert.throws(() => livePacket([1]))
})
test('frame packing handles both OEM variants and odd loop lengths', () => {
  const a = blank().fill(3),
    b = blank().fill(4)
  assert.deepEqual(filmstrip([a, b, a], 44), [a, b, a, a, b, a].flat())
  assert.equal(filmstrip(Array(133).fill(a), 44).length, 134 * 44)
  assert.deepEqual(filmstrip([a, b], 48).slice(43, 50), [3, 0, 0, 0, 0, 4, 4])
})
test('drawing, mirrored strokes, fills, and transforms are immutable', () => {
  const a = blank()
  const b = draw(a, { x: 1, y: 1 }, { x: 5, y: 5 }, { ...defaultBrush, tool: 'rect' })
  assert.equal(b[3], 34)
  const c = draw(b, { x: 2, y: 2 }, { x: 2, y: 2 }, { ...defaultBrush, tool: 'fill' })
  assert.equal(c[3], 62)
  assert.equal(c[0], 0)
  assert.deepEqual(flipY(flipY(c)), c)
  assert.deepEqual(translate(translate(c, 44, 11, true), 2, -2, true), translate(c, 2, -2, true))
  const d = draw(a, { x: 0, y: 0 }, { x: 6, y: 6 }, { ...defaultBrush, mirrorX: true, mirrorY: true })
  assert.equal(d[43], 1025)
  assert.equal(a[0], 0)
})
