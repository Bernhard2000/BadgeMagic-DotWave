import { glyph, icons, additionalEmoji, type FontId } from '../art'
import { blank, shiftY, trim, WIDTH, type Pixels } from './matrix'
import { MAX_COLUMNS } from './protocol'

export type Stamps = Record<string, Pixels>
export type Typesetting = { font: FontId; spacing: number; offset: number; stamps?: Stamps }
export const defaults: Typesetting = { font: 'classic', spacing: 1, offset: 0 }
export const MAX_STAMPS = 256
export const MAX_STORY = 1_000_000

const shorthand: Record<string, string> = {
  ...additionalEmoji,
  heart: '♥',
  smile: '☺',
  wink: '😉',
  cool: '😎',
  ghost: '👻',
  alien: '👾',
  robot: '🤖',
  skull: '☠',
  bee: '🐝',
  cat: '🐱',
  paw: '🐾',
  fish: '🐟',
  butterfly: '🦋',
  flower: '🌷',
  tree: '🌲',
  mountain: '⛰',
  star: '★',
  sparkle: '✦',
  bolt: '⚡',
  sun: '☀',
  moon: '🌙',
  planet: '🪐',
  cloud: '☁',
  snow: '❄',
  bike: '🚲',
  rocket: '🚀',
  coffee: '☕',
  cake: '🎂',
  gift: '🎁',
  camera: '📷',
  music: '♫',
  pad: '🎮',
  check: '✓',
  cross: '✖',
  warning: '⚠',
  right: '→',
  left: '←',
  wifi: '📶',
  peace: '☮',
  flag: '🏁',
}
const inline = new Map(icons.map(icon => [icon.id, icon.pixels]))
const emoji = new Map(Object.entries(shorthand).map(([id, ch]) => [ch, id]))
for (const [ch, id] of Object.entries({
  '❤': 'heart',
  '💚': 'heart',
  '♡': 'heart',
  '⭐': 'star',
  '✨': 'sparkle',
  '🙂': 'smile',
  '😊': 'smile',
  '🎵': 'music',
  '🐈': 'cat',
}))
  emoji.set(ch, id)
export const token = (id: string) => shorthand[id] || ':' + id + ':'

// Keep a compact copy in the message. Removing a library item must not
// change an existing message, even after exporting and reopening a project.
export function attachStamp(existing: Stamps = {}, name: string, frame: Pixels) {
  const pixels = trim(frame)
  if (!pixels.length) throw new Error('Choose a design with at least one lit pixel.')
  const slug =
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 35)
      .replace(/^-+|-+$/g, '') || 'art'
  const base = 'my-' + slug
  let id = base
  for (let n = 2; existing[id]; n++) {
    const saved = existing[id]
    if (saved.length === pixels.length && saved.every((v, i) => v === pixels[i]))
      return { id, stamps: existing }
    id = base + '-' + n
  }
  if (Object.keys(existing).length >= MAX_STAMPS)
    throw new Error('This message already has 256 custom stamps.')
  return { id, stamps: { ...existing, [id]: pixels } }
}

type Unit = { label: string; pixels: Pixels; space: boolean }
export type Section = { text: string; columns: number }
export type Layout = { pages: Section[]; missing: string[]; width: number }
const faces = new Map<string, Pixels | null>()

function* units(text: string, { font, stamps }: Typesetting, missing: Set<string>): Generator<Unit> {
  const cleaned = text
    .normalize('NFC')
    .replace(/[\ufe0e\ufe0f\u200b]/gu, '')
    .replace(/\r\n?|\n|\t/g, ' ')
  const pattern = /:([a-z0-9-]{1,48}):/iy
  for (let i = 0; i < cleaned.length;) {
    let char = String.fromCodePoint(cleaned.codePointAt(i)!)
    let pixels = inline.get(emoji.get(char) || '')
    if (char === ':') {
      pattern.lastIndex = i
      const match = pattern.exec(cleaned)
      if (match) {
        const key = match[1].toLowerCase()
        const stamp = inline.get(key) ?? (key.startsWith('my-') ? stamps?.[key] : undefined)
        if (stamp) {
          pixels = stamp
          char = match[0]
        }
      }
    }
    if (!pixels) {
      const key = font + char
      if (!faces.has(key)) {
        if (faces.size > 4096) faces.clear()
        faces.set(key, glyph(char, font))
      }
      pixels = faces.get(key) || undefined
      if (!pixels) {
        if (missing.size < 12) missing.add(char)
        pixels = glyph('?', font)!
      }
    }
    yield { label: char, pixels, space: /^\s$/u.test(char) }
    i += char.length
  }
}

export function textPixels(text: string, style: Typesetting) {
  const missing = new Set<string>(),
    columns: Pixels = []
  const gap = blank(style.spacing)
  for (const unit of units(text, style, missing)) {
    if (columns.length) columns.push(...gap)
    for (const c of unit.pixels) columns.push(shiftY(c, style.offset))
  }
  return { columns, missing: [...missing] }
}

// Locate an excerpt without splitting emoji or the :name: of a stamp.
export function excerptAt(text: string, style: Typesetting, column: number) {
  let at = 0,
    width = 0
  let excerpt = ''
  for (const unit of units(text, style, new Set())) {
    width += unit.pixels.length + (width ? style.spacing : 0)
    if (width <= column) {
      at += unit.label.length
      continue
    }
    if (excerpt.length >= 110) return (at ? '…' : '') + excerpt + '…'
    excerpt += unit.label
  }
  return (at ? '…' : '') + excerpt
}

/** Choose one of the drawn fonts. A one-column gap matters more than
 * preserving the original face when the alternative joins adjacent strokes. */
export function fitStill(text: string, style: Typesetting) {
  if (!text.trim()) return null
  const faces = new Set<FontId>([style.font, 'classic', 'tall', 'mini'])
  for (const spaced of [true, false]) {
    for (const font of faces) {
      for (let spacing = spaced ? Math.max(1, style.spacing) : 0; spacing >= (spaced ? 1 : 0); spacing--) {
        const candidate = { ...style, font, spacing, offset: 0 }
        let length = 0
        for (const unit of units(text, candidate, new Set())) {
          length += unit.pixels.length + (length ? spacing : 0)
          if (length > WIDTH) break
        }
        if (length <= WIDTH) return candidate
      }
    }
  }
  return null
}

/** Keep only page boundaries and widths for long texts. The selected page
 * is rasterized on demand. A long word is split only if it cannot fit alone. */
export function paginate(text: string, style: Typesetting, limit = MAX_COLUMNS): Layout {
  if (!Number.isInteger(limit) || limit < 16 || limit > MAX_COLUMNS) throw new Error('Invalid page width.')
  if (text.length > MAX_STORY) throw new Error('Choose a text up to one million characters.')
  const missing = new Set<string>(),
    pages: Section[] = []
  let current = '',
    width = 0,
    total = 0,
    breakAt = 0,
    breakWidth = 0
  function commit(value: string, columns: number) {
    if (value) {
      pages.push({ text: value, columns })
      total += columns
    }
  }
  for (const u of units(text, style, missing)) {
    if (u.pixels.length > limit) throw new Error('This stamp is wider than a page.')
    // A wide stamp can still overflow after carrying the last word to
    // the next page. In that case, split the word before the stamp too.
    while (width && width + style.spacing + u.pixels.length > limit) {
      if (breakAt) {
        commit(current.slice(0, breakAt), breakWidth)
        current = current.slice(breakAt)
        width = current ? width - breakWidth - style.spacing : 0
        breakAt = 0
      } else {
        commit(current, width)
        current = ''
        width = 0
      }
    }
    width += (width ? style.spacing : 0) + u.pixels.length
    current += u.label
    if (u.space) {
      breakAt = current.length
      breakWidth = width
    }
  }
  commit(current, width)
  return { pages, missing: [...missing], width: total }
}

export const stepMs = (speed: number) => 25 * (9 - speed)
export const scrollMs = (width: number, speed: number) => (Math.ceil(width / 8) * 8 + 44) * stepMs(speed)
export function duration(ms: number, precise = false) {
  const s = Math.floor(ms / 1000)
  return (
    (s >= 3600 ? Math.floor(s / 3600) + ':' : '') +
    String(Math.floor(s / 60) % 60).padStart(2, '0') +
    ':' +
    String(s % 60).padStart(2, '0') +
    (precise ? '.' + (Math.floor(ms / 100) % 10) : '')
  )
}
