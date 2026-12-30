import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { decompressFrames, parseGIF } from 'gifuct-js'
import { catalogue } from '../../scripts/catalogue'
import { designs, quickPicks } from '../../src/core/examples'
import { pack } from '../../src/core/files'
import { parseBadgeArt } from '../../src/core/media'
import { test, expect } from './editor'

test('offline catalogue searches all designs and every artwork download retains its pixels', async ({
  editor: page,
}, info) => {
  const directory = info.outputPath('Offline gallery')
  const art = designs()
  const json = await pack(art).text()
  const files = await catalogue(directory, json)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(pathToFileURL(join(directory, 'index.html')).href)
  const links = await page
    .locator('a[download]')
    .evaluateAll(list => list.map(link => link.getAttribute('href')))
  expect(links.sort()).toEqual(files.filter(f => !['index.html', 'icon.svg'].includes(f)).sort())
  expect(
    await page.locator('article').evaluateAll(cards => cards.slice(0, 8).map(c => c.dataset.id)),
  ).toEqual(quickPicks)
  await expect(page.locator('article:visible')).toHaveCount(art.length)
  for (const width of [320, 390, 900, 1440]) {
    await page.setViewportSize({ width, height: 820 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    expect(
      await page
        .locator('.files a')
        .evaluateAll(links => links.every(a => a.scrollWidth <= a.clientWidth + 1)),
    ).toBe(true)
  }
  await expect(page.locator('img[src$=".gif"]')).toHaveCount(0)
  await page.getByRole('button', { name: 'Play loops' }).click()
  await expect(page.locator('article img[src$=".gif"]')).toHaveCount(
    art.filter(a => a.frames.length > 1).length,
  )
  await page
    .locator('img')
    .evaluateAll(images => Promise.all(images.map(i => (i as HTMLImageElement).decode())))
  await page.getByRole('button', { name: 'Stop loops' }).click()
  const search = page.getByRole('searchbox')
  for (const [term, id] of [
    ['radioactivity', 'radioactive'],
    ['WiFi', 'wifi'],
    ['WLAN', 'wifi'],
    [':bee:', 'bee'],
    ['Kaffee', 'coffee'],
  ]) {
    await search.fill(term)
    await expect(page.locator('article:visible')).toHaveAttribute('data-id', id)
  }
  await page.getByRole('combobox').selectOption('Scenes')
  await expect(page.getByText('No matches.', { exact: false })).toBeVisible()
  await search.clear()
  await expect(page.locator('article:visible')).toHaveCount(art.filter(a => a.frames.length > 1).length)
  await expect(page.locator('.shelf:visible')).toHaveText(['Scenes'])
  await page.getByRole('combobox').selectOption('All clipart')
  await expect(page.locator('article:visible')).toHaveCount(art.filter(a => a.frames.length === 1).length)
  await expect(page.locator('.shelf:visible')).toHaveText(['Clipart'])
  await page.getByRole('combobox').selectOption('')
  await expect(page.locator('.shelf:visible')).toHaveText(['Clipart', 'Scenes'])
  const samples: { name: string; data: string; expected: number[] }[] = []
  for (const { id, frames } of art) {
    const base = (frames.length > 1 ? 'scenes/' : 'icons/') + id
    const read = (suffix: string) => readFile(join(directory, base + suffix))
    const record = async (suffix: string, expected: number[]) => {
      const mime = suffix.endsWith('.svg') ? 'image/svg+xml' : 'image/png'
      const data = 'data:' + mime + ';base64,' + (await read(suffix)).toString('base64')
      samples.push({ name: base + suffix, data, expected })
    }
    await record('.png', frames[0])
    await record('.svg', frames[0])
    expect(parseBadgeArt(JSON.parse((await read('.json')).toString())), id).toEqual(frames[0])
    if (frames.length > 1) {
      await record('-44.png', frames.flat())
      await record(
        '-48.png',
        frames.flatMap(f => [...f, 0, 0, 0, 0]),
      )
      const gif = parseGIF(new Uint8Array(await read('.gif')).buffer)
      const decoded = decompressFrames(gif, true).map(f =>
        Array.from({ length: 44 }, (_, x) => {
          let word = 0
          for (let y = 0; y < 11; y++) if (f.patch[(y * 44 + x) * 4] > 127) word |= 1 << y
          return word
        }),
      )
      expect(decoded, id).toEqual(frames)
    }
  }
  // Rasterize actual PNG and SVG exports in the browser, independent of the writers.
  const issues = await page.evaluate(async samples => {
    const canvas = document.createElement('canvas')
    canvas.height = 11
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    const invalid: string[] = []
    for (const { name, data, expected } of samples) {
      const image = new Image()
      image.src = data
      await image.decode()
      canvas.width = expected.length
      context.drawImage(image, 0, 0)
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
      if (
        image.naturalWidth !== expected.length ||
        image.naturalHeight !== 11 ||
        expected.some((column, x) => {
          for (let y = 0; y < 11; y++) {
            const i = 4 * (y * expected.length + x)
            if (pixels[i] !== ((column >> y) & 1) * 255 || pixels[i + 3] !== 255) return true
          }
          return false
        })
      )
        invalid.push(name)
    }
    return invalid
  }, samples)
  expect(issues).toEqual([])
})
