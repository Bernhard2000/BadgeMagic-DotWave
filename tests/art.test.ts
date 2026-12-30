import assert from 'node:assert/strict'
import test from 'node:test'
import { additionalEmoji, icons, iconWords, fonts, glyph, scenes } from '../src/art'
import { defaults, textPixels, token } from '../src/core/text'

function checkPixels(pixels: number[]) {
  assert.ok(pixels.some(Boolean))
  assert.ok(pixels.every(column => Number.isInteger(column) && column >= 0 && column <= 2047))
}

// Run ART_PREVIEW=1 npx tsx tests/art.test.ts to inspect pixels in a terminal.
function preview(items: { name: string; pixels: number[] }[], count: number) {
  if (!process.env.ART_PREVIEW) return
  const width = Math.max(...items.map(item => item.pixels.length)) * 2 + 3
  for (let i = 0; i < items.length; i += count) {
    const row = items.slice(i, i + count)
    console.log(row.map(item => item.name.padEnd(width)).join(''))
    for (let y = 0; y < 11; y++) {
      console.log(
        row
          .map(item =>
            item.pixels
              .map(p => (p & (1 << y) ? '██' : '  '))
              .join('')
              .padEnd(width),
          )
          .join(''),
      )
    }
  }
}

test('inline icons have unique IDs and fit the badge without side bearings', () => {
  assert.ok(icons.length >= 430)
  assert.ok(new Set(icons.map(icon => icon.category)).size >= 30)
  assert.equal(new Set(icons.map(icon => icon.pixels.join(','))).size, icons.length)
  assert.equal(new Set(icons.map(icon => icon.id)).size, icons.length)
  for (const { id, pixels } of icons) {
    assert.match(id, /^[a-z0-9-]{1,48}$/)
    checkPixels(pixels)
    assert.ok(pixels.length >= 7 && pixels.length <= 13)
    assert.ok(pixels[0] && pixels.at(-1), id)
  }
  preview(icons, 4)
})

test('all built-in icons survive text insertion, including emoji and colon shortcuts', () => {
  const values = Object.values(additionalEmoji)
  assert.equal(new Set(values).size, values.length)
  for (const [id, value] of Object.entries(additionalEmoji)) {
    assert.equal([...value].length, 1, id)
    assert.equal(token(id), value)
    assert.ok(
      icons.some(icon => icon.id === id),
      id,
    )
  }
  for (const { id, pixels } of icons) {
    for (const text of [token(id), `:${id}:`]) {
      assert.deepEqual(textPixels(text, defaults), { columns: pixels, missing: [] }, id)
    }
  }
})

test('all four faces render ASCII and European names with clear margins', () => {
  const latin =
    Array.from({ length: 95 }, (_, i) => String.fromCodePoint(i + 161)).join('') + 'ẞůšřłŠžŒČĘŸ€→♥…'
  const ascii = Array.from({ length: 94 }, (_, i) => String.fromCodePoint(i + 33)).join('')
  for (const { id, height } of fonts) {
    for (const char of ascii + latin) {
      const pixels = glyph(char, id)
      assert.ok(pixels, id + ' ' + char)
      checkPixels(pixels)
      assert.ok(pixels[0] && pixels.at(-1), id + ' ' + char)
    }
    const ink = glyph('H', id)!.reduce((a, b) => a | b)
    assert.equal(ink, ((1 << height) - 1) << ((11 - height) / 2))
    assert.notDeepEqual(glyph('ü', id), glyph('u', id))
    assert.ok(glyph(' ', id)?.every(p => p === 0))
    assert.equal(glyph('👽', id), null)
    assert.equal(glyph('abc', id), null)
  }
  for (const name of ['Dotwave', 'Badge Magic', 'Grüße!', 'ÄÉÜ gpy', 'MWN 208']) {
    preview(
      fonts.map(({ id }) => ({
        name: id + ' ' + name,
        pixels: [...name].flatMap(char => [...glyph(char, id)!, 0]),
      })),
      1,
    )
  }
})

test('each animation uses even groups of complete 44-column frames', () => {
  assert.ok(scenes.length >= 42)
  assert.equal(new Set(scenes.map(scene => scene.id)).size, scenes.length)
  for (const { frames } of scenes) {
    assert.equal(frames.length % 2, 0)
    assert.ok(new Set(frames.map(frame => frame.join(','))).size >= 4)
    for (const frame of frames) {
      assert.equal(frame.length, 44)
      checkPixels(frame)
    }
  }
  preview(
    scenes.map(({ name, frames }) => ({ name, pixels: frames[0] })),
    1,
  )
})

test('every icon has search words and every word list belongs to an icon', () => {
  const ids = new Set(icons.map(icon => icon.id))
  assert.deepEqual(
    [...ids].filter(id => !iconWords.get(id)?.trim()),
    [],
  )
  assert.deepEqual(
    [...iconWords.keys()].filter(id => !ids.has(id)),
    [],
  )
})
