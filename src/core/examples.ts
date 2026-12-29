import { icons, scenes } from '../art'
import { centered } from './matrix'
import { type Clip } from './project'
import { token } from './text'

export const quickPicks = ['coffee', 'beer', 'radioactive', 'wifi', 'fish', 'chicken', 'bee', 'pepe']

const keywords = new Map([
  ['coffee', 'espresso cappuccino mug kaffee'],
  ['beer', 'pint bier'],
  ['radioactive', 'radioactivity nuclear radiation hazard radioaktivität'],
  ['wifi', 'wireless wlan network'],
  ['fish', 'fisch'],
  ['chicken', 'hen rooster huhn'],
  ['bee', 'bumblebee honeybee biene'],
  ['pepe', 'frog frosch meme'],
])

export function searchTerms(item: { name: string; id: string; category: string }) {
  // Keep fields separate. Joining "owl" to "animals" must not match WLAN.
  return [item.name, item.id, item.category, ...(keywords.get(item.id)?.split(' ') ?? [])]
    .join('|')
    .toLowerCase()
    .replace(/[-: ]/g, '')
}

export function designs(): (Clip & { category: string; inline?: string })[] {
  return [
    ...icons.map(({ id, name, pixels, category }) => ({
      id,
      name,
      frames: [centered(pixels)],
      category,
      inline: id,
    })),
    ...scenes.map(({ id, name, frames }) => ({ id, name, frames, speed: 7, category: 'Scenes' })),
  ]
}

/** A useful long-text test. Each icon name also doubles as a search term. */
export function iconTour() {
  const categories = Array.from(new Set(icons.map(i => i.category))).sort()
  const parts = [
    'Welcome to the Dotwave pixel parade!  ' +
      token('bee') +
      '  Watch for your favorite. Every name is searchable in Clipart.',
  ]
  for (const [index, category] of categories.entries()) {
    const art = icons.filter(item => item.category === category).map(item => token(item.id) + ' ' + item.name)
    parts.push(
      'Chapter ' +
        (index + 1) +
        ' of ' +
        categories.length +
        '   /   ' +
        category.toUpperCase() +
        '   /   ' +
        art.join('    +    '),
    )
  }
  parts.push('End of the parade.  ' + token('heart') + '  Make your own in Draw and save it to My art.')
  return parts.join('\n\n     ')
}
