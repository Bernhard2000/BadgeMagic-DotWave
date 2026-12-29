import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test, expect } from './editor'

test('the offline screenshot gallery opens every capture on desktop and phone', async ({ editor: p }) => {
  await p.goto(pathToFileURL(resolve('docs/gallery.html')).href)
  const thumbnails = p.locator('figure img')
  const count = await thumbnails.count()
  expect(count).toBeGreaterThanOrEqual(10)
  await thumbnails.evaluateAll(images => Promise.all(images.map(i => (i as HTMLImageElement).decode())))
  for (const [width, height] of [
    [1280, 900],
    [360, 760],
  ]) {
    await p.setViewportSize({ width, height })
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    await thumbnails.first().click()
    const viewer = p.getByRole('dialog')
    for (let i = 0; i < count; i++) {
      await expect(viewer.locator('strong')).toContainText(i + 1 + ' / ' + count)
      const current = viewer.locator('img')
      await current.evaluate(i => (i as HTMLImageElement).decode())
      await expect(current).toBeInViewport({ ratio: 0.99 })
      await expect(current).toHaveAttribute('alt', (await thumbnails.nth(i).getAttribute('alt'))!)
      await p.keyboard.press('ArrowRight')
    }
    await p.keyboard.press('Escape')
    await expect(viewer).toBeHidden()
  }
})
