import { strict as assert } from 'node:assert'
import test from 'node:test'
import { icons, fonts } from '../src/art'
import { MAX_COLUMNS, encode } from '../src/core/protocol'
import { compile, newProject, textMessage } from '../src/core/project'
import { animationPresets, animate, playback, period } from '../src/core/motion'
import { defaults, paginate, textPixels, token } from '../src/core/text'
import { blank } from '../src/core/matrix'

test('the studio packs a screenplay-sized reader into exact word-aware pages', () => {
  const text = 'Zum Frühstück: Äpfel, 7:15. Hello, world! 🐝 '.repeat(2700)
  const plan = paginate(text, defaults)
  assert.ok(plan.pages.length > 80)
  assert.deepEqual(plan.missing, [])
  assert.equal(plan.pages.map(p => p.text).join(''), text)
  for (const page of plan.pages) {
    assert.ok(page.text.endsWith(' '))
    const { columns } = textPixels(page.text, defaults)
    assert.equal(columns.length, page.columns)
    assert.ok(columns.length <= MAX_COLUMNS)
    assert.ok(encode([{ columns, mode: 0, blink: false, border: false, speed: 5 }], 100).length <= 8192)
  }
})
test('unbroken text, spaces and emoji survive pagination with no dropped glyphs', () => {
  for (const font of fonts)
    for (const spacing of [0, 1, 3]) {
      const style = { ...defaults, font: font.id, spacing }
      const text = 'xx:bee:  supercalifragilisticexpialidocious🐝x ♥.+ ***          🦋'
      const pages = paginate(text, style, 44).pages
      assert.equal(pages.map(p => p.text).join(''), text)
      for (const p of pages) {
        assert.equal(textPixels(p.text, style).columns.length, p.columns)
        assert.ok(p.columns <= 44)
      }
    }
})
test('every inline stamp resolves and unknown text is visible', () => {
  for (const icon of icons)
    assert.deepEqual(textPixels(token(icon.id), defaults).columns, icon.pixels, icon.name)
  assert.deepEqual(textPixels('𐍈', defaults).missing, ['𐍈'])
  assert.deepEqual(textPixels('a\u0308', defaults), textPixels('ä', defaults))
})
test('default program fits, previews are well-formed and loops are periodic', () => {
  const project = newProject(true)
  assert.ok(
    encode(
      project.messages.map(m => compile(m, 48).slot),
      100,
    ).length < 8192,
  )
  for (const mode of [0, 1, 2, 3, 4, 5, 6, 7, 8] as const) {
    const c = compile({ ...textMessage('Hello there, everyone!'), mode, border: true }, 44)
    for (let ms = 0; ms < period(c); ms += 73) {
      const f = playback(c, ms)
      assert.equal(f.length, 44)
      assert.ok(f.every(n => n >= 0 && n <= 2047))
    }
    assert.deepEqual(
      playback({ ...c, slot: { ...c.slot, border: false } }, 0),
      playback({ ...c, slot: { ...c.slot, border: false } }, period(c)),
    )
  }
  for (const name of animationPresets) assert.equal(animate(blank().fill(42), name).length, 12)
})

test('wide icons do not overflow the carried word in a packed frame', () => {
  for (const limit of [16, 44, 1024, MAX_COLUMNS]) {
    const source = ' ' + 'W'.repeat(Math.floor((limit - 3) / 6)) + ':Pepe:'
    const plan = paginate(source, defaults, limit)
    assert.equal(plan.pages.map(p => p.text).join(''), source)
    for (const page of plan.pages) {
      assert.ok(page.columns <= limit)
      assert.equal(textPixels(page.text, defaults).columns.length, page.columns)
    }
  }
  assert.deepEqual(textPixels(':PEPE:', defaults), textPixels(':pepe:', defaults))
})

test('fit still selects a drawn font without cropping and declines long labels', async () => {
  const { fitStill } = await import('../src/core/text')
  assert.deepEqual(fitStill('HELLO ♥', defaults), defaults)
  assert.equal(fitStill('123456789', defaults)?.font, 'mini')
  assert.equal(fitStill('HELLO ♥', { ...defaults, offset: 5 })?.offset, 0)
  assert.equal(fitStill('AN IMPOSSIBLY LONG BADGE NAME', defaults), null)
  for (const item of ['ABC', 'Badges!', '123456789', '😎🐝☕', '0123456789012', '123456789abcdef']) {
    const style = fitStill(item, { ...defaults, spacing: 4 })
    if (style) assert.ok(textPixels(item, style).columns.length <= 44)
  }
})
