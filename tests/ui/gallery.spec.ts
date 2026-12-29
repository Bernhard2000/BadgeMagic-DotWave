import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test, expect } from './editor'

test('the offline screenshot gallery opens every capture on desktop and phone', async ({ editor: p }) => {
  await p.goto(pathToFileURL(resolve('docs/gallery.html')).href)
  const thumbnails = p.locator('figure img')
  const count = await thumbnails.count()
  expect(count).toBeGreaterThanOrEqual(21)
  await expect(p.locator('figure img[src="screenshots/usb-ready.png"]')).toHaveCount(1)
  for (const name of [
    'firmware',
    'firmware-board',
    'android-firmware',
    'android-board',
    'stock-reader',
    'android-stock',
  ]) {
    await expect(p.locator('figure img[src="screenshots/' + name + '.png"]')).toHaveCount(1)
  }
  await thumbnails.evaluateAll(images => Promise.all(images.map(i => (i as HTMLImageElement).decode())))
  // A phone can paint the WebView shell before it draws the LED canvas.
  await expect(p.locator('figure img[src="screenshots/android.png"]')).toHaveCount(1)
  const phone = await readFile('docs/screenshots/android.png', 'base64')
  const lit = await p.evaluate(async bytes => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + bytes
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 180
    canvas.height = 400
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0, 180, 400)
    const { data } = context.getImageData(10, 112, 160, 40)
    let count = 0
    for (let i = 0; i < data.length; i += 4)
      if (data[i] > 170 && data[i] > 1.4 * data[i + 1] && data[i + 2] < 130) count++
    return count
  }, phone)
  expect(lit).toBeGreaterThan(100)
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
