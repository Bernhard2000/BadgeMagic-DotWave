import assert from 'node:assert/strict'
import test from 'node:test'
import { icons } from '../src/art/icons'

function checkPixels(pixels: number[]) {
  assert.ok(pixels.some(Boolean))
  assert.ok(pixels.every(column => Number.isInteger(column) && column >= 0 && column <= 2047))
}

// Run ART_PREVIEW=1 npx tsx tests/art.test.ts to inspect pixels in a terminal.
function preview(items: {name: string, pixels: number[]}[], count: number) {
  if (!process.env.ART_PREVIEW) return
  const width = Math.max(...items.map(item => item.pixels.length)) * 2 + 3
  for (let i = 0; i < items.length; i += count) {
    const row = items.slice(i, i + count)
    console.log(row.map(item => item.name.padEnd(width)).join(''))
    for (let y = 0; y < 11; y++) {
      console.log(row.map(item => item.pixels.map(p => p & (1 << y) ? '██' : '  ').join('').padEnd(width)).join(''))
    }
  }
}

test('inline icons have unique IDs and fit the badge without side bearings', () => {
  assert.ok(icons.length >= 40)
  assert.equal(new Set(icons.map(icon => icon.id)).size, icons.length)
  for (const { pixels } of icons) {
    checkPixels(pixels)
    assert.ok(pixels.length >= 7 && pixels.length <= 13)
    assert.ok(pixels[0] && pixels.at(-1))
  }
  preview(icons, 4)
})
