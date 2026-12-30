import { strict as assert } from 'node:assert'
import test from 'node:test'
import { defaults, excerptAt, paginate, scrollMs, textPixels } from '../src/core/text'
import {
  lastPosition,
  liveWindow,
  pageProgram,
  playReading,
  sectionMap,
  STOCK_COLUMNS,
  type Reading,
  type ReaderIO,
} from '../src/core/reader'

function harness() {
  let t = 0
  const actions: string[] = [],
    writes: number[] = [],
    frames: Uint8Array[] = []
  const io: ReaderIO = {
    now: () => t,
    delay: async ms => {
      t += ms
    },
    awake: async on => {
      actions.push('awake ' + on)
      return true
    },
    liveStart: async () => {
      actions.push('start')
      return true
    },
    liveStop: async () => {
      actions.push('stop')
      return true
    },
    liveFrame: async f => {
      frames.push(f)
      t += 35
      return true
    },
    write: async (_target, data, _signal, progress) => {
      progress(1)
      writes.push(t)
      return { bytes: data.length }
    },
  }
  return { io, actions, writes, frames }
}
const text = 'This long message has more than one page. No skipped words.'
const pages = paginate(text, defaults, 72).pages
const session: Reading = {
  pages,
  start: 0,
  mode: 'relay',
  speed: 8,
  style: defaults,
  brightness: 100,
  timing: 1.2,
  target: { deviceId: 'test', kind: 'usb' },
}
test('timed uploads are sequential, honor scroll allowance and start from bookmark', async () => {
  const h = harness()
  await playReading({ ...session, start: 1 }, new AbortController().signal, () => {}, h.io)
  assert.equal(h.writes.length, pages.length - 1)
  assert.equal(h.writes[1], scrollMs(pages[1].columns, 8) * 1.2)
  assert.deepEqual(h.actions, ['awake true', 'awake false'])
})
test('stopping an upload queue leaves no scheduled writes', async () => {
  const h = harness(),
    c = new AbortController()
  await assert.rejects(
    playReading(
      session,
      c.signal,
      p => {
        if (p.stage === 'playing') c.abort()
      },
      h.io,
    ),
    /Stopped/,
  )
  assert.equal(h.writes.length, 1)
  assert.deepEqual(h.actions, ['awake true', 'awake false'])
})
test('reader never falls back to flash or leaks live mode after a failure', async () => {
  const h = harness()
  h.io.liveFrame = async () => {
    throw new Error('lost radio')
  }
  await assert.rejects(
    playReading(
      { ...session, mode: 'live', target: { kind: 'ble', deviceId: 'test' } },
      new AbortController().signal,
      () => {},
      h.io,
    ),
    /lost radio/,
  )
  assert.deepEqual(h.actions, ['awake true', 'start', 'stop', 'awake false'])
  assert.deepEqual(h.writes, [])
})
test('preview never accesses hardware and live stream respects slow acknowledgments', async () => {
  const h = harness(),
    s = new AbortController().signal
  await playReading({ ...session, mode: 'preview', target: undefined }, s, () => {}, h.io)
  assert.deepEqual(h.actions, [])
  const before = h.io.now()
  await playReading(
    { ...session, mode: 'live', target: { kind: 'ble', deviceId: 'test' } },
    s,
    () => {},
    h.io,
  )
  assert.ok(h.frames.length > 100)
  assert.ok(h.frames.every(f => f.length === 89 && f[0] === 3))
  assert.equal(h.io.now() - before, h.frames.length * 35)
  assert.equal(h.writes.length, 0)
})
test('live stream keeps its pace although timers and the radio are late', async () => {
  const h = harness()
  let t = 0,
    late = 0
  const sent: number[] = []
  const io: ReaderIO = {
    ...h.io,
    now: () => t,
    delay: async ms => void (t += ms + (late++ % 4) * 3),
    liveFrame: async f => {
      sent.push(t)
      // One lost connection attempt in the middle of the text
      t += sent.length === 60 ? 900 : 23 + (sent.length % 3) * 4
      return h.io.liveFrame(f)
    },
  }
  const live: Reading = { ...session, speed: 7, mode: 'live', target: { kind: 'ble', deviceId: 'test' } }
  await playReading(live, new AbortController().signal, () => {}, io)
  assert.ok(sent.length > 100)
  const pace = (from: number, to: number) => (sent[to] - sent[from]) / (to - from)
  assert.ok(Math.abs(pace(1, 58) - 50) < 0.5)
  // Continue at the normal pace afterwards instead of rushing through the text.
  assert.ok(Math.abs(pace(64, 99) - 50) < 0.5)
})
test('streaming has no blank 44-pixel gaps between storage pages', () => {
  const stream = liveWindow(pages, 0, defaults)
  const columns: number[] = []
  for (let n = stream.advance(); n; n = stream.advance()) columns.push(n.pixels[43])
  const strip = textPixels(text, defaults).columns
  assert.deepEqual(columns.slice(0, strip.length), strip)
})

test('every scroll position can resume on the same LEDs, including gaps and short sections', () => {
  for (const spacing of [0, 1, 4]) {
    const style = { ...defaults, spacing }
    const source = 'A 🐝 :coffee: night at the café. B'
    const pages = paginate(source, style, 24).pages
    const stream = liveWindow(pages, 0, style)
    let seen = 0
    for (let frame = stream.advance(); frame; frame = stream.advance()) {
      const resumed = liveWindow(pages, frame.index, style, frame.position).advance()
      assert.deepEqual(resumed, frame)
      assert.ok(frame.fraction >= 0 && frame.fraction <= 1)
      seen++
    }
    assert.equal(seen, textPixels(source, style).columns.length + 43)
    for (const invalid of [-1, NaN, 0.1, lastPosition(pages, 0, style) + 1])
      assert.throws(() => liveWindow(pages, 0, style, invalid), /position/)
    assert.equal(excerptAt('X:coffee: 🐝', style, 6), '…:coffee: 🐝')
  }
})
test('a live pause holds the last frame and keeps the session active without storage writes', async () => {
  const h = harness()
  let hold = false
  const stream = {
    ...session,
    pages: [pages[0]],
    mode: 'live' as const,
    target: { kind: 'ble' as const, deviceId: 'test' },
    paused: () => hold && h.io.now() < 12300,
  }
  await playReading(
    stream,
    new AbortController().signal,
    () => {
      hold = true
    },
    h.io,
  )
  assert.deepEqual(h.frames[1], h.frames[0])
  assert.deepEqual(h.frames[2], h.frames[0])
  assert.notDeepEqual(h.frames[3], h.frames[0])
  assert.equal(h.writes.length, 0)
  assert.deepEqual(h.actions, ['awake true', 'start', 'stop', 'awake false'])
})

test('holding the USB timer delays the next upload while the badge continues locally', async () => {
  const h = harness()
  await playReading(
    { ...session, paused: () => h.io.now() < 10000 },
    new AbortController().signal,
    () => {},
    h.io,
  )
  assert.equal(h.writes[0], 0)
  assert.equal(h.writes[1], 10000 + scrollMs(pages[0].columns, 8) * 1.2)
})

test('stock sections fit the one-byte length including an exact 2,040-column message', () => {
  const style = { ...defaults, spacing: 0 }
  const pages = paginate('i'.repeat(2041), style, STOCK_COLUMNS).pages
  assert.deepEqual(
    pages.map(page => page.columns),
    [2040, 1],
  )
  const programs = pages.map(page => pageProgram(page, { ...session, style }))
  assert.deepEqual(
    programs.map(bytes => Array.from(bytes.slice(16, 18))),
    [
      [0, 255],
      [0, 1],
    ],
  )
  assert.deepEqual(
    programs.map(bytes => bytes.length),
    [64 + 255 * 11, 64 + 11],
  )
})

test('stored sections preserve words, custom stamps and all columns of a long mixed-language draft', () => {
  const source = 'Hello, Καλημέρα! :my-tour: Grüße 🐝 Привіт :coffee: '.repeat(400) + 'W'.repeat(1600)
  const style = { ...defaults, stamps: { 'my-tour': Array(44).fill(1337) } }
  const stored = paginate(source, style, STOCK_COLUMNS)
  assert.ok(stored.pages.length > 40)
  assert.equal(stored.pages.map(p => p.text).join(''), source)
  const columns = stored.pages.flatMap((page, i) => {
    const bytes = pageProgram(page, { ...session, style })
    assert.equal(bytes[16], 0)
    assert.ok(bytes[17] > 0)
    assert.ok(page.columns <= STOCK_COLUMNS)
    return [...(i ? [0] : []), ...textPixels(page.text, style).columns]
  })
  assert.deepEqual(columns, textPixels(source, style).columns)
})

test('reflow keeps the first visible column including entrances, overlaps and spacing at page breaks', () => {
  for (const spacing of [0, 1, 4]) {
    const style = { ...defaults, spacing }
    const source = 'A 🐝 :coffee: B ä! The next sentence. '.repeat(2)
    const a = paginate(source, style, 58).pages
    const b = paginate(source, style, 94).pages
    const from = sectionMap(a, style),
      to = sectionMap(b, style)
    for (let i = 0; i < a.length; i++) {
      for (let x = 0; x <= lastPosition(a, i, style); x++) {
        const mark = from.bookmark(i, x)
        assert.deepEqual(from.locate(mark), { page: i, position: x })
        const moved = to.locate(mark)
        assert.equal(to.bookmark(moved.page, moved.position).column, mark.column)
        if (x >= 43) {
          const oldFrame = liveWindow(a, i, style, x).advance()!.pixels
          const nextFrame = liveWindow(b, moved.page, style, moved.position).advance()!.pixels
          assert.deepEqual(nextFrame, oldFrame)
        }
      }
    }
  }
})
