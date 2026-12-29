import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import {
  badgeSymbol,
  codeImage,
  matrixImage,
  readPanel,
  symbol,
  type Photo,
  type CodeKind,
} from '../src/core/codes'
import { encode } from '../src/core/protocol'
import { blank } from '../src/core/matrix'

prepareZXingModule({
  overrides: {
    wasmBinary: Uint8Array.from(readFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm')).buffer,
  },
})
const decode = async (input: Photo) => (await readBarcodes(input as ImageData))[0]?.text
for (const [kind, text] of [
  ['rect', 'HELLO'],
  ['rect', 'https://ex.org/a'],
  ['rect', 'a1234567'],
  ['micro', '00342'],
  ['matrix', 'DOTWAVE'],
  ['qr', 'https://example.org/a/longer/link?q=abc'],
] as [CodeKind, string][]) {
  test(kind + ' decodes with independent ZXing reader / ' + text, async () => {
    const grid = symbol(kind, text)
    assert.equal(await decode(codeImage(grid)), text)
    if (kind === 'qr') return assert.throws(() => badgeSymbol(grid))
    const frame = badgeSymbol(grid)
    const program = encode([{ columns: frame, speed: 4, mode: 4, blink: false, border: false }], 100)
    const back = blank()
    for (let x = 0; x < 44; x++)
      for (let y = 0; y < 11; y++) {
        const offset = 64 + Math.floor(x / 8) * 11 + y
        if (program[offset] & (128 >> (x % 8))) back[x] |= 1 << y
      }
    assert.equal(await decode(matrixImage(back)), text)
    const width = 44 * 16,
      height = 11 * 16
    const data = new Uint8ClampedArray(width * height * 4)
    for (let x = 0; x < width; x++)
      for (let y = 0; y < height; y++) {
        const on =
          back[Math.floor(x / 16)] & (1 << Math.floor(y / 16)) && Math.hypot((x % 16) - 8, (y % 16) - 8) < 6
        data[(y * width + x) * 4] = on ? 255 : 15
        data[(y * width + x) * 4 + 3] = 255
      }
    const corners = [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ] as const
    const sampled = readPanel({ width, height, data }, [...corners], 138).pixels
    assert.deepEqual(sampled, frame)
    assert.equal(await decode(matrixImage(sampled)), text)
    for (const [low, high] of [
      [4, 68],
      [156, 231],
    ]) {
      const photo = data.map((n, i) =>
        i % 4 === 0 ? (n === 255 ? high : low + (Math.floor(i / 4) % 11)) : n,
      )
      const auto = readPanel({ width, height, data: photo }, [...corners])
      assert.deepEqual(auto.pixels, frame)
      assert.ok(auto.threshold > low && auto.threshold < high)
    }
  })
}
test('incompatible payloads and geometries are never silently truncated', () => {
  for (const value of ['123456', '-2', 'π', '']) assert.throws(() => symbol('micro', value))
  assert.throws(() => symbol('rect', 'a'.repeat(19)))
  assert.throws(() => symbol('matrix', 'Z'.repeat(50)))
})
