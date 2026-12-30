import { strict as assert } from 'node:assert'
import test from 'node:test'
import { Jump, Pong, Snake, games, type Key } from '../src/core/games'
import { askOracle, drawName, flipCoin, parseNames, revealAt, rollDice, storedReveal } from '../src/core/luck'
import { MASK } from '../src/core/matrix'
import { seeded } from '../src/core/random'
import { STORED_FRAMES, visualAt, visualLoop, visuals } from '../src/core/visuals'

const none = new Set<Key>()
const valid = (frame: number[]) =>
  frame.length === 44 && frame.every(n => Number.isInteger(n) && n >= 0 && n <= MASK)

test('snake eats, grows, wraps and only dies by biting itself', () => {
  const snake = new Snake(seeded(4))
  snake.press('left')
  for (let i = 0; i < 14; i++) snake.step()
  assert.equal(snake.score, 1)
  assert.equal(snake.body.length, 5)
  snake.food = { x: 0, y: 0 }
  for (let i = 0; i < 44; i++) snake.step()
  assert.equal(snake.over, false)
  assert.equal(snake.body[0].x, 28)
  // Two quick turns between steps are both kept. A tight curl with five segments bites the tail.
  snake.press('up')
  snake.press('left')
  snake.step()
  snake.step()
  assert.deepEqual(snake.body[0], { x: 27, y: 4 })
  snake.press('down')
  snake.step()
  assert.equal(snake.over, true)
})
test('pong is playable, ends after three misses and rewards returns', () => {
  const idle = new Pong(seeded(1))
  idle.left = 0
  for (let i = 0; i < 20000 && !idle.over; i++) {
    idle.left = idle.ball.y > 5 ? 0 : 8
    idle.step(none)
  }
  assert.equal(idle.over, true)
  const skilled = new Pong(seeded(1))
  for (let i = 0; i < 4000 && !skilled.over; i++) {
    const aim = skilled.ball.y - 1
    skilled.step(new Set<Key>(aim < skilled.left - 0.5 ? ['up'] : aim > skilled.left + 0.5 ? ['down'] : []))
    assert.ok(valid(skilled.draw()))
  }
  assert.ok(skilled.score > 20, String(skilled.score))
})
test('every obstacle in the jumping game can be cleared', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const game = new Jump(seeded(seed))
    for (let i = 0; i < 6000 && !game.over; i++) {
      const next = game.obstacles.find(o => o.x + o.rows[0].length > 5)
      if (next && next.x <= 10) game.press('up')
      game.step(none)
    }
    assert.ok(game.score > 300, 'seed ' + seed + ' ended at ' + game.score)
  }
  const lazy = new Jump(seeded(2))
  for (let i = 0; i < 400; i++) lazy.step(none)
  assert.equal(lazy.over, true)
  for (const { make } of games) assert.ok(valid(make(seeded(3)).draw()))
})
test('party tools end on a fair result and fit a stored message', () => {
  const random = seeded(99)
  const seen = new Map<string, number>()
  const count = (key: string) => seen.set(key, (seen.get(key) ?? 0) + 1)
  for (let i = 0; i < 3000; i++) {
    count(rollDice(1, random).caption)
    count(flipCoin(true, random).caption)
    count(drawName(['ANNA', 'BEN', 'CEM'], random).caption)
  }
  for (let n = 1; n <= 6; n++) assert.ok(seen.get(String(n))! > 380, String(seen.get(String(n))))
  assert.ok(seen.get('KOPF')! > 1350 && seen.get('ZAHL')! > 1350)
  for (const name of ['ANNA', 'BEN', 'CEM']) assert.ok(seen.get(name)! > 850)
  const long = drawName(['MAXIMILIAN MUSTERMANN-HUBER VON GRAZ'], random)
  for (const reveal of [rollDice(3, random), flipCoin(false, random), askOracle(true, random), long]) {
    assert.equal(reveal.frames.length, reveal.times.length)
    assert.ok(reveal.frames.every(valid))
    assert.ok(revealAt(reveal, 60_000).done)
    const stored = storedReveal(reveal)
    assert.ok(stored.length <= 36 && stored.length % 2 === 0)
  }
  assert.match(rollDice(3, random).caption, /^\d \+ \d \+ \d = \d+$/)
  assert.deepEqual(parseNames(' Anna\n\nBen, Cem;; '), ['Anna', 'Ben', 'Cem'])
})
test('visuals are valid loops that move and return to the start', () => {
  for (const { id } of visuals) {
    for (const count of [STORED_FRAMES, 300]) {
      const frames = visualLoop(id, count)
      assert.equal(frames.length, count)
      assert.ok(frames.every(valid), id)
      assert.ok(new Set(frames.map(String)).size > 20, id)
    }
    assert.deepEqual(visualAt(id, 30_050), visualAt(id, 50))
    assert.notDeepEqual(visualAt(id, 0), visualAt(id, 1000))
  }
})
