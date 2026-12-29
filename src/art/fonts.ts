import { columns } from './bitmap'
import { classic, mini } from './letters'
import { cyrillicClassic, cyrillicMini, cyrillicShared } from './cyrillic'
import { greekClassic, greekMini, greekShared } from './greek'

const fullSize: Record<string, string> = { ...classic, ...greekClassic, ...cyrillicClassic }
const small: Record<string, string> = { ...mini, ...greekMini, ...cyrillicMini }
const shared: Record<string, string> = { ...greekShared, ...cyrillicShared }

export type FontId = 'classic' | 'bold' | 'mini' | 'tall'

export const fonts: { id: FontId; name: string; height: number }[] = [
  { id: 'classic', name: 'Classic', height: 7 },
  { id: 'bold', name: 'Bold', height: 9 },
  { id: 'mini', name: 'Mini', height: 5 },
  { id: 'tall', name: 'Tall', height: 9 },
]

const alternate: Record<string, string> = {
  ʼ: "'",
  '“': '"',
  '”': '"',
  '„': '"',
  '‘': "'",
  '’': "'",
  '‚': "'",
  '′': "'",
  '″': '"',
  '–': '-',
  '—': '-',
  '−': '-',
  '‑': '-',
  '‐': '-',
  '\u00ad': '-',
  '∕': '/',
  '∙': '·',
  '⋅': '·',
  '❤': '♥',
  '♫': '♪',
  '✔': '✓',
  '✕': '×',
  Đ: 'Ð',
  '΄': '´',
}

// Unicode decomposition keeps the pixel letters consistent across languages.
const marks: Record<string, string[]> = {
  '\u0300': ['#..', '.#.'],
  '\u0301': ['..#', '.#.'],
  '\u0302': ['.#.', '#.#'],
  '\u0303': ['.#.#', '#.#.'],
  '\u0304': ['###'],
  '\u0306': ['#..#', '.##.'],
  '\u0307': ['#'],
  '\u0308': ['#.#'],
  '\u030a': ['.#.', '#.#', '.#.'],
  '\u0308\u0301': ['..#.', '.#..', '#..#'],
  '\u030b': ['.#..#', '#..#.'],
  '\u030c': ['#.#', '.#.'],
  '\u0327': ['.#', '#.'],
  '\u0328': ['#.', '.#'],
  '\u0326': ['.#', '#.'],
}

function stretch(rows: string[], char: string, bold: boolean) {
  // Extend vertical strokes in Tall. Bold reinforces the broad crossbars.
  let repeat = [1, 5]
  if (bold && /[A-Z0-9Α-ΩА-Я]/.test(char)) repeat = [0, 6]
  if (bold && /[a-zα-ωа-я]/.test(char)) repeat = [2, 6]
  if (bold && 'mwuvxyz'.includes(char)) repeat = [2, 5]
  if ('ij!:;?'.includes(char)) repeat = [2, 4]
  if ('XKkN0'.includes(char)) repeat = [1, 5]
  // Keep the entire hook on Greek descenders. A straight stem can lose one row.
  if ('ζξςχЂђ'.includes(char)) repeat.pop()
  else if (rows.length === 9) rows.splice(7, 1)
  return rows.flatMap((row, i) => (repeat.includes(i) ? [row, row] : [row]))
}

function thicken(pixels: number[]) {
  // Grow each stroke by one column, leaving a gap in narrow counters (M, W, 8).
  const extended = [0, ...pixels, 0]
  return pixels.concat(0).map((_, x) => {
    const gap = extended[x] & ~extended[x + 1] & (extended[x + 2] ?? 0)
    return extended[x + 1] | (extended[x] & ~gap)
  })
}

function accented(rows: string[], mark: string[], top: number, below: boolean) {
  const width = Math.max(rows[0].length, mark[0].length)
  function center(row: string) {
    const left = Math.floor((width - row.length) / 2)
    return '.'.repeat(left) + row + '.'.repeat(width - row.length - left)
  }

  // Keep the baseline unless the accent would cross the edge of the display.
  while (!rows[0].includes('#')) {
    rows.shift()
    top++
  }
  while (!rows[rows.length - 1].includes('#')) rows.pop()
  // Preserve the full diacritic on tall capitals by shortening a doubled stroke.
  while (rows.length + mark.length > 11) {
    const repeated = rows.findIndex((row, i) => row === rows[i - 1])
    rows.splice(repeated > 0 ? repeated : 1, 1)
  }
  const gap = below || rows.length + mark.length >= 11 ? [] : ['.']
  const result = below ? [...rows, ...mark] : [...mark, ...gap, ...rows]
  if (!below) top -= mark.length + gap.length
  return columns(result.map(center), Math.min(11 - result.length, Math.max(0, top)))
}

export function glyph(char: string, font: FontId): number[] | null {
  if ([...char].length !== 1) return null
  if (/^\p{Zs}$/u.test(char)) return Array<number>(font === 'mini' ? 2 : font === 'bold' ? 4 : 3).fill(0)
  const [first, ...accents] = [...(alternate[char] ?? char).normalize('NFD')]
  const accent = accents.join('')
  const mark = marks[accent]
  if (accent && !mark) return null

  const face = font === 'mini' ? small : fullSize
  const base = shared[first] ?? first
  const below = ['\u0326', '\u0327', '\u0328'].includes(accent)
  // Above the stem, the accent replaces the dot. An ogonek sits below the
  // baseline, so the dot on į must remain.
  let letter = base
  if (mark && !below && base === 'i') letter = 'ı'
  if (mark && !below && base === 'j') letter = 'ȷ'
  const design = face[letter]
  if (!design) return null
  let rows = design.split('/')
  if (font === 'tall' || font === 'bold') rows = stretch(rows, letter, font === 'bold')
  const top = font === 'classic' ? 2 : font === 'mini' ? 3 : 1
  const pixels = mark ? accented(rows, mark, top, below) : columns(rows, top)
  while (pixels[0] === 0) pixels.shift()
  while (pixels.at(-1) === 0) pixels.pop()
  return font === 'bold' ? thicken(pixels) : pixels
}
