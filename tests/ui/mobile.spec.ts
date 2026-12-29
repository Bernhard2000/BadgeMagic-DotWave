import { button, clicks, expect, open, test } from './editor'

test('phone editing, panning, slot selection and Android Back support', async ({ editor: p }) => {
  await p.setViewportSize({ width: 384, height: 800 })
  await open(p)
  const back = () => p.evaluate(() => window.dotwaveBack?.())
  await clicks(p, 'Project menu')
  expect(await back()).toBe(true)
  await expect(p.locator('.popup')).toHaveCount(0)
  await clicks(p, 'Add message')
  await expect(p.locator('.slot.active')).toBeInViewport({ ratio: 0.97 })
  await clicks(p, 'Draw')
  await clicks(p, 'Zoom in')
  const range = p.getByRole('slider', { name: 'Pan canvas' })
  await expect(range).toBeVisible()
  await range.press('End')
  await expect.poll(() => p.locator('.board-scroll').evaluate(el => el.scrollLeft)).toBeGreaterThan(200)
  await clicks(p, 'Full screen')
  await clicks(p, 'Preview color')
  expect(await back()).toBe(true)
  await expect(p.locator('.palette-pop')).toHaveCount(0)
  await expect(p.locator('.stage.expanded')).toBeVisible()
  expect(await back()).toBe(true)
  await expect(p.locator('.stage.expanded')).toHaveCount(0)
  await p.locator('.tab-art').click()
  await clicks(p, 'Export selected design')
  await expect(p.getByRole('dialog', { name: 'Export artwork' })).toBeVisible()
  expect(await back()).toBe(true)
  await expect(p.getByRole('dialog', { name: 'Clipart library' })).toBeVisible()
  expect(await back()).toBe(true)
  expect(await back()).toBe(false)
  await clicks(p, 'Motion')
  await clicks(p, 'Speed 8')
  await p.setViewportSize({ width: 1366, height: 850 })
  await expect(button(p, 'Speed 8')).toHaveCount(1)
  await expect(button(p, 'Speed 8')).toHaveAttribute('aria-pressed', 'true')
})

for (const [width, height] of [
  [320, 680],
  [390, 844],
  [610, 740],
  [830, 610],
  [1070, 730],
  [1440, 940],
]) {
  test('no unreachable controls at ' + width + ' × ' + height, async ({ editor: p }) => {
    await p.setViewportSize({ width, height })
    await open(p)
    async function check(what: string) {
      const issues = await p.evaluate(() => {
        const elements = document.querySelectorAll(
          'dialog[open],dialog[open] .modal-wrap,dialog[open] section,dialog[open] footer,.app-header,.editor-body,.stage-head,main,.tool-panel,.tabs,.message-bar,.text-steps,.text-panel',
        )
        return [document.documentElement, ...elements]
          .filter(el => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2)
          .map(el => [el.tagName, el.className, el.scrollWidth - el.clientWidth])
      })
      expect.soft(issues, what).toEqual([])
    }
    await check('editor')
    await clicks(p, 'Draw')
    await clicks(p, 'Rectangle')
    await check('drawing')
    await clicks(p, 'Animate')
    await check('animation')
    await p.locator('.tab-art').click()
    await check('library')
    await clicks(p, 'Export selected design')
    await check('art export')
    await p.keyboard.press('Escape')
    await expect(p.locator('dialog[open]')).toHaveCount(1)
    await p.keyboard.press('Escape')
    await clicks(p, 'QR codes')
    await check('code editor')
    await expect(p.locator('.codes footer')).toBeInViewport({ ratio: 0.99 })
    await p.keyboard.press('Escape')
    await clicks(p, 'Long text')
    await check('long text')
    await p.keyboard.press('Escape')
    await clicks(p, 'Live display')
    for (const mode of ['Clock', 'Countdown', 'Scores', 'Playlist']) {
      await clicks(p, mode)
      await check(mode)
    }
    await p.keyboard.press('Escape')
    await p.locator('.send').click()
    await check('transfer')
  })
}
