import { strict as assert } from 'node:assert'
import test from 'node:test'
import { blank } from '../src/core/matrix'
import { centerInk, composite, outline, pingPong, scrollFilm, switchFrame } from '../src/core/compose'

test('frame order, loops and scroll bounds', () => {
  const frames = [[1], [2], [3], [4]]
  assert.deepEqual(switchFrame(frames, 0, 3), [[2], [3], [4], [1]])
  assert.deepEqual(switchFrame(frames, 1, -1), [[2], [1], [3], [4]])
  assert.deepEqual(pingPong(frames).flat(), [1, 2, 3, 4, 3, 2])
  assert.equal(scrollFilm(blank(140)).length, 122)
})
test('overlays clip without wrapping or touching unrelated pixels', () => {
  const a = blank()
  const p = composite(a, [1, 1, 1], -1, 2, 'add')
  assert.deepEqual(p.slice(0, 3), [4, 4, 0])
  assert.equal(composite(p, [4], 0, 0, 'cut')[0], 0)
  assert.equal(composite(p, [5], 0, 0, 'toggle')[0], 1)
  assert.deepEqual(centerInk(p).slice(20, 24), [0, 32, 32, 0])
  assert.deepEqual(outline(p).slice(0, 3), [10, 10, 4])
  assert.equal(a[0], 0)
})
test('fitting a loop respects the remaining padded or packed memory and slows short loops', async () => {
  const { shrinkLoop } = await import('../src/core/compose')
  const { filmstrip } = await import('../src/core/protocol')
  for (const stride of [44, 48] as const) {
    const frames = Array.from({ length: 103 }, (_, i) => blank().fill(i))
    const result = shrinkLoop(frames, 8, stride, 2048)!
    assert.ok(result.speed < 8)
    assert.ok(filmstrip(result.frames, stride).length <= 2048)
    assert.equal(result.frames[0], frames[0])
    assert.equal(frames.length, 103)
    assert.equal(shrinkLoop(frames, 8, stride, 75), null)
  }
  assert.equal(shrinkLoop(Array(7).fill(blank()), 5, 44, 44 * 10)?.frames.length, 6)
})
