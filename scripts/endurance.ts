/** Offline, accelerated playback through the production reader and encoders.
 * The sink checks each packet against one continuous rendering of the text.
 * No physical badge is opened and virtual time is not a hardware benchmark.
 */
import assert from 'node:assert/strict'
import { playReading, STOCK_COLUMNS, type ReaderIO, type Reading } from '../src/core/reader'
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
  frames = 0,
  awake = false,
  live = false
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
    assert.ok(awake && !live && target.kind === 'usb')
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
  liveStart: async target => {
    assert.ok(awake && !live && target.kind === 'ble')
    live = true
    return true
  },
  liveFrame: async packet => {
    assert.ok(live && awake)
    assert.equal(packet.length, 89)
    assert.equal(packet[0], 3)
    for (let x = 0; x < WIDTH; x++) {
      const actual = packet[x * 2 + 1] + packet[x * 2 + 2] * 256
      const desired = expected[frames + x - WIDTH + 1] ?? 0
      if (actual !== desired) assert.fail('Unexpected LED column ' + x + ' in frame ' + frames)
    }
    frames++
    // Occasional slow acknowledgements must not skip columns.
    time += frames % 101 === 0 ? 115 : 18
    return true
  },
  liveStop: async () => {
    assert.ok(live)
    live = false
    return true
  },
}

for (const [mode, layout] of [
  ['relay', stock],
  ['relay', wide],
  ['live', wide],
] as const) {
  plan = layout
  uploads = 0
  offset = 0
  frames = 0
  time = 0
  let final = -1
  const task: Reading = {
    ...base,
    pages: plan.pages,
    mode,
    target: { kind: mode === 'relay' ? 'usb' : 'ble', deviceId: 'virtual' },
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
  assert.ok(!awake && !live)
  assert.equal(uploads, mode === 'relay' ? plan.pages.length : 0)
  assert.equal(offset, mode === 'relay' ? expected.length : 0)
  assert.equal(frames, mode === 'relay' ? 0 : expected.length + WIDTH - 1)
  const count =
    mode === 'relay'
      ? uploads + (plan === stock ? ' stock-safe USB uploads' : ' maximum-size USB uploads')
      : frames + ' BLE frames'
  console.log(count + ' · ' + duration(time) + ' simulated playback · all pixels matched')
}
console.log(
  Array.from(source).length +
    ' characters · ' +
    expected.length +
    ' rendered columns · virtual transports only',
)
