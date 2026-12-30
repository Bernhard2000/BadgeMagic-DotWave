/** Offline, accelerated playback through the production reader and encoders.
 * The sink checks each packet against one continuous rendering of the text.
 * No physical badge is opened and virtual time is not a hardware benchmark.
 */
import assert from 'node:assert/strict'
import { playReading, STOCK_COLUMNS, textProgram, type ReaderIO, type Reading } from '../src/core/reader'
import { CHUNK_MS, render } from '../src/core/session'
import { defaults, duration, paginate, textPixels } from '../src/core/text'
import { WIDTH } from '../src/core/matrix'
import { PROGRAM_LIMIT } from '../src/core/protocol'

const source = Array.from(
  { length: 1850 },
  (_, i) =>
    'Stop ' +
    (i + 1) +
    '. A little bee 🐝 finds ' +
    (((i * 13) % 97) + 1) +
    ' flowers by the café. :coffee:\n',
).join('')
const style = defaults
const wide = paginate(source, style)
const stock = paginate(source, style, STOCK_COLUMNS)
assert.ok(stock.pages.length > wide.pages.length && stock.pages.every(page => page.columns <= STOCK_COLUMNS))
let plan = stock
const expected = textPixels(source, style).columns
assert.deepEqual(plan.missing, [])
assert.ok(source.length > 100_000 && plan.pages.length > 80)
const base: Reading = {
  pages: plan.pages,
  start: 0,
  speed: 6,
  style,
  brightness: 100,
  timing: 1.1,
  mode: 'preview',
}

let time = 0,
  offset = 0,
  uploads = 0,
  awake = false
const io: ReaderIO = {
  now: () => time,
  delay: async ms => {
    time += ms
  },
  awake: async on => {
    assert.notEqual(on, awake)
    awake = on
    return true
  },
  write: async (target, bytes, _signal, progress) => {
    assert.ok(awake && target.kind === 'usb')
    assert.ok(bytes.length <= PROGRAM_LIMIT)
    assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'wang')
    const page = plan.pages[uploads]
    const blocks = bytes[16] * 256 + bytes[17]
    if (plan === stock) assert.ok(blocks <= 255)
    assert.equal(blocks, Math.ceil(page.columns / 8))
    assert.equal(bytes.length, 64 + blocks * 11)
    if (uploads) offset += style.spacing
    for (let x = 0; x < blocks * 8; x++) {
      let column = 0
      for (let y = 0; y < 11; y++) {
        const row = bytes[64 + (x >> 3) * 11 + y]
        column |= ((row >> (7 - (x & 7))) & 1) << y
      }
      assert.equal(column, x < page.columns ? expected[offset + x] : 0)
    }
    offset += page.columns
    uploads++
    progress(1)
    return { bytes: Math.ceil(bytes.length / 64) * 64 }
  },
}

for (const layout of [stock, wide]) {
  plan = layout
  uploads = 0
  offset = 0
  time = 0
  let final = -1
  const task: Reading = {
    ...base,
    pages: plan.pages,
    mode: 'relay',
    target: { kind: 'usb', deviceId: 'virtual' },
  }
  await playReading(
    task,
    new AbortController().signal,
    state => {
      if (state.stage === 'complete') final = state.index
    },
    io,
  )
  assert.equal(final, plan.pages.length - 1)
  assert.ok(!awake)
  assert.equal(uploads, plan.pages.length)
  assert.equal(offset, expected.length)
  const kind = plan === stock ? ' stock-safe USB uploads' : ' maximum-size USB uploads'
  console.log(uploads + kind + ' · ' + duration(time) + ' simulated playback · all pixels matched')
}

// The native player shows each picture of these chunks in order.
const program = textProgram(wide.pages, style, base.speed, { column: 0, entrance: 0 }, 'text-test')
let frames = 0
for (let from = 0; from < program.end; from += CHUNK_MS) {
  const chunk = render(program, from, from + CHUNK_MS)
  const strip = Buffer.from(chunk.frames, 'base64')
  assert.ok(chunk.scroll && chunk.last === chunk.to >= program.end)
  for (const [i, first] of chunk.order.entries()) {
    assert.equal(chunk.from + chunk.times[i], frames * program.grid)
    for (let x = 0; x < WIDTH; x++) {
      const desired = expected[frames + x - WIDTH + 1] ?? 0
      if (strip.readUInt16LE((first + x) * 2) !== desired)
        assert.fail('Unexpected LED column ' + x + ' in frame ' + frames)
    }
    frames++
  }
}
assert.equal(frames, expected.length + WIDTH - 1)
console.log(frames + ' live frames · ' + duration(program.end) + ' playback · all pixels matched')
console.log(
  Array.from(source).length +
    ' characters · ' +
    expected.length +
    ' rendered columns · virtual transports only',
)
