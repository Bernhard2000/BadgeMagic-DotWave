import { mkdir, writeFile } from 'node:fs/promises'
import { scenes } from '../src/art'
import { badgeSymbol, symbol } from '../src/core/codes'
import { designs, iconTour, quickPicks } from '../src/core/examples'
import { pack, parseLibrary, parseProject } from '../src/core/files'
import { artMessage, compile, newProject, textMessage, type Message } from '../src/core/project'
import { encode } from '../src/core/protocol'
import { defaults, paginate } from '../src/core/text'
import { catalogue } from './catalogue'

await mkdir('build', { recursive: true })
const demo = newProject(true)
const greeting = encode(
  demo.messages.map(message => compile(message, demo.stride).slot),
  demo.brightness,
  new Date(2026, 11, 29, 0, 0, 0),
)
await writeFile('build/hello.bin', greeting)
const library = designs().map(({ id, name, frames, speed }) => ({ id, name, frames, speed }))
const json = await pack(library).text()
parseLibrary(JSON.parse(json))
await writeFile('build/dotwave-clipart.art.json', json + '\n')
const catalogueFiles = await catalogue('build/dotwave-clipart', json + '\n')
await writeFile('build/catalogue-files.json', JSON.stringify(catalogueFiles))
const picked = library.filter(c => quickPicks.includes(c.id))
const scene = (id: string): Message => {
  const art = scenes.find(s => s.id === id)!
  return artMessage(art.frames, art.name)
}
const title = textMessage('GOOD MORNING ☕')
const signs = textMessage('🐝  +  🐟  +  :chicken:')
const wifi = textMessage(':wifi:  ON AIR  :radioactive:')
const micro = artMessage([badgeSymbol(symbol('micro', '00128'))], 'Micro QR · 00128')
const compact = artMessage([badgeSymbol(symbol('rect', 'HELLO'))], 'Rectangular QR · HELLO')
const menu = [title, scene('cafe'), signs, scene('reef'), wifi, micro, compact, scene('skyline')]
const project = {
  ...newProject(),
  name: 'Eight little scenes',
  library: picked,
  messages: menu.map((m, i) => ({ ...m, id: 'scene-' + (i + 1) })),
}
parseProject(project)
const compiled = project.messages.map(m => compile(m, project.stride))
if (compiled.some(c => c.missing.length)) throw new Error('Sample uses unsupported characters.')
const bytes = encode(
  compiled.map(c => c.slot),
  project.brightness,
).length
await writeFile('build/eight-little-scenes.dotwave.json', JSON.stringify(project) + '\n')
const tour = iconTour()
const plan = paginate(tour, defaults)
if (plan.missing.length) throw new Error('Missing tour glyphs: ' + plan.missing.join(' '))
await writeFile('build/pixel-parade.txt', tour)
console.log(
  library.length +
    ' designs · ' +
    menu.length +
    ' sample messages (' +
    bytes +
    ' bytes) · ' +
    Array.from(tour).length +
    ' tour characters · ' +
    plan.pages.length +
    ' reader sections',
)
