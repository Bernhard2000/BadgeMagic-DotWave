import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { designs, quickPicks, searchTerms } from '../src/core/examples'
import { HEIGHT, WIDTH, type Pixels } from '../src/core/matrix'
import { exportArt } from '../src/core/media'

function chunk(tag: string, data: Buffer) {
  const block = Buffer.alloc(12 + data.length)
  block.writeUInt32BE(data.length, 0)
  block.write(tag, 4)
  data.copy(block, 8)
  block.writeUInt32BE(crc32(block.subarray(4, -4)), block.length - 4)
  return block
}

// Pack one bit per pixel for the standalone catalogue, without a DOM or a browser.
// Each row has a zero filter byte. A 48-column strip has four dark padding LEDs.
export function stripPng(frames: Pixels[], stride: 44 | 48 = WIDTH) {
  const width = stride * frames.length
  const head = Buffer.alloc(13)
  head.writeUInt32BE(width, 0)
  head.writeUInt32BE(HEIGHT, 4)
  head[8] = 1
  const pitch = 1 + Math.ceil(width / 8)
  const rows = Buffer.alloc(pitch * HEIGHT)
  for (const [i, frame] of frames.entries()) {
    for (let x = 0; x < WIDTH; x++) {
      const px = i * stride + x
      for (let y = 0; y < HEIGHT; y++)
        if (frame[x] & (1 << y)) rows[y * pitch + 1 + (px >> 3)] |= 128 >> (px & 7)
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function html(label: string) {
  return label
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export async function catalogue(directory: string, packJson: string) {
  const art = designs()
  const categories = [...new Set(art.map(c => c.category))].sort()
  const featured = new Set(quickPicks)
  const files: string[] = []
  const cards: string[] = []
  for (const folder of ['icons', 'scenes']) await mkdir(join(directory, folder), { recursive: true })
  async function save(filename: string, data: Buffer | Blob | string) {
    if (files.includes(filename)) throw new Error('Duplicate asset ' + filename)
    files.push(filename)
    await writeFile(
      join(directory, filename),
      data instanceof Blob ? Buffer.from(await data.arrayBuffer()) : data,
    )
  }

  function order(item: (typeof art)[number]) {
    if (featured.has(item.id)) return quickPicks.indexOf(item.id)
    if (item.frames.length > 1) return 1000
    return 100 + categories.indexOf(item.category)
  }
  art.sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name, 'en'))
  for (const { id, name, category, frames, speed = 7 } of art) {
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Invalid asset ID.')
    const scene = frames.length > 1
    const base = (scene ? 'scenes/' : 'icons/') + id
    await save(base + '.png', stripPng([frames[0]]))
    await save(base + '.json', exportArt(frames, 'json', speed))
    await save(base + '.svg', exportArt(frames, 'svg', speed))
    if (scene) {
      await save(base + '.gif', exportArt(frames, 'gif', speed, 48))
      await save(base + '-44.png', stripPng(frames))
      await save(base + '-48.png', stripPng(frames, 48))
    }
    const label = html(name)
    const link = (text: string, extension: string) =>
      `<a href="${base}${extension}" download aria-label="${label} ${text}">${text}</a>`
    const links = link('PNG', '.png') + link('SVG', '.svg') + link('JSON', '.json')
    const loops = scene ? link('GIF', '.gif') + link('44 px', '-44.png') + link('48 px', '-48.png') : ''
    const artKey = scene ? frames.length + ' frames' : ':' + id + ':'
    const search = html(searchTerms({ id, name, category })) + (scene ? '|animated|gif' : '|icon')
    const motion = scene ? `data-motion="${base}.gif"` : ''
    if (!cards.length) cards.push('<h2 class="shelf">Clipart</h2>')
    if (scene && !cards.some(card => card.includes('>Scenes</h2>')))
      cards.push('<h2 class="shelf">Scenes</h2>')
    cards.push(`
      <article data-category="${html(category)}" data-id="${id}" data-search="${search}" class="${scene ? 'scene' : 'icon'}">
        <div class="picture"><img src="${base}.png" alt="" ${motion}></div>
        <h2>${label}</h2><p>${html(category)} · <code>${artKey}</code></p>
        <div class="files">${loops}${links}</div>
      </article>`)
  }
  const doc = (await readFile('scripts/catalogue.html', 'utf8'))
    .replace(
      '<!-- OPTIONS -->',
      categories
        .filter(k => k !== 'Scenes')
        .map(k => '<option>' + html(k) + '</option>')
        .join(''),
    )
    .replace('<!-- CARDS -->', cards.join('\n'))
    .replaceAll('@COUNT@', String(art.length))
    .replaceAll('@LOOPS@', String(art.filter(a => a.frames.length > 1).length))
  await save('index.html', doc)
  await save('icon.svg', await readFile('src/icon.svg'))
  await save('dotwave-clipart.art.json', packJson)
  return files
}
