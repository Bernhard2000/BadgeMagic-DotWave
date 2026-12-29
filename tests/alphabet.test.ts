import assert from 'node:assert/strict'
import test from 'node:test'
import { fonts, glyph } from '../src/art'
import { defaults, textPixels } from '../src/core/text'

// Check both the font itself and the NFC path through the app. Make sure a
// letter can't disappear into another glyph of the same alphabet at 3 × 5.
function alphabet(name: string, capitals: string, lowercase: string, examples: string[]) {
  test(name + ' letters fit the badge and remain distinguishable in all four fonts', () => {
    for (const { id } of fonts) {
      for (const letters of [capitals, lowercase]) {
        const seen = new Map<string, string>()
        for (const char of letters) {
          const label = id + ' ' + char
          const pixels = glyph(char, id)
          assert.ok(pixels, label)
          assert.ok(pixels.length > 0 && pixels[0] && pixels.at(-1), label)
          assert.ok(pixels.every(p => Number.isInteger(p) && p >= 0 && p <= 2047), label)
          const shape = pixels.join(',')
          assert.ok(!seen.has(shape), label + ' looks identical to ' + seen.get(shape))
          seen.set(shape, char)
        }
      }
      for (const example of examples) {
        const style = { ...defaults, font: id }
        const normal = textPixels(example, style)
        assert.deepEqual(normal.missing, [], id + ' ' + example)
        assert.deepEqual(textPixels(example.normalize('NFD'), style), normal)
        if (process.env.ART_PREVIEW) {
          console.log(id, example)
          for (let y = 0; y < 11; y++) console.log(normal.columns.map(p => p & (1 << y) ? '██' : '  ').join(''))
        }
      }
    }
  })
}

alphabet('Modern Greek',
  'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩΆΈΉΊΌΎΏΪΫ',
  'αβγδεζηθικλμνξοπρςστυφχψωάέήίόύώϊϋΐΰ',
  ['Καλημέρα!', 'Γεια σας', 'Αθήνα · ΐ ΰ', 'Ίρις και Ζωή'])

alphabet('Cyrillic',
  'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯЀЂЃЄЅІЇЈЉЊЋЌЍЎЏҐҒҖҚҢҮҰҲҶҺӘӨ',
  'абвгдеёжзийклмнопрстуфхцчшщъыьэюяѐђѓєѕіїјљњћќѝўџґғҗқңүұҳҷһәө',
  ['Здравей!', 'Привіт, Київ!', 'Ёж и щука', 'Срђан · Љуба', 'Добры дзень', 'Ѓорѓи', 'Қазақша', '№ 25'])
