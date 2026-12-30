import { animals } from './animals'
import { banners } from './banners'
import { additionalEmoji as firstEmoji } from './emoji'
import { icons as first, type Icon } from './icons'
import { keywords } from './keywords'
import { occasions } from './occasions'
import { people } from './people'
import type { Drawn } from './sheet'
import { work } from './work'
export { type FontId, fonts, glyph } from './fonts'
export { type Icon } from './icons'
export { type Scene, scenes } from './scenes'

const thumb = first.find(icon => icon.id === 'thumb')!
const flip = (column: number) => {
  let result = 0
  for (let y = 0; y < 11; y++) if (column & (1 << y)) result |= 1 << (10 - y)
  return result
}
const drawn: Drawn[] = [
  ...occasions,
  ...animals,
  ...people,
  {
    id: 'thumbs-down',
    name: 'Thumbs down',
    category: 'Hands',
    emoji: '👎',
    words: 'daumen runter dislike schlecht',
    pixels: thumb.pixels.map(flip),
  },
  ...work,
  ...banners,
]
export const icons: Icon[] = [
  ...first,
  ...drawn.map(({ id, name, category, pixels }) => ({ id, name, category, pixels })),
]
export const additionalEmoji: Record<string, string> = {
  ...firstEmoji,
  ...Object.fromEntries(drawn.flatMap(({ id, emoji }) => (emoji ? [[id, emoji]] : []))),
}
/** Extra search words for an icon, in German and English. */
export const iconWords = new Map([...keywords, ...drawn.map(({ id, words }) => [id, words] as const)])
