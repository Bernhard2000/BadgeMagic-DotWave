import { icons, scenes as allScenes } from '../../src/art'
import { button, clicks, download, expect, open, test } from './editor'

test('quick picks learn from use, can be pinned and ordered, and also fill the symbol row', async ({
  editor: p,
}) => {
  await open(p)
  const row = p.locator('.quick-stamp')
  await expect(row).toHaveCount(5)
  await expect(row.first()).toHaveAccessibleName('Insert Heart')
  const picks = p.locator('.art-grid').first().getByRole('button')

  // One use from the library appears in both places after the pins, here still none.
  await p.locator('.tab-art').click()
  await p.getByRole('searchbox', { name: 'Search library' }).fill(':owl:')
  await p.locator('.art-tile').click()
  await clicks(p, 'Insert in text')
  await expect(p.getByRole('button', { name: 'Insert Owl' })).toBeVisible()
  // The buttons that were there before stay where they are.
  await expect(row.first()).toHaveAccessibleName('Insert Heart')
  await p.locator('.tab-art').click()
  await expect(picks).toHaveCount(8)
  await expect(picks.first()).toHaveAccessibleName('Owl')

  await clicks(p, 'Customize')
  await expect(p.getByText('0 of 8 pinned')).toBeVisible()
  await p.locator('.art-grid').first().getByRole('button', { name: 'Bee', exact: true }).click()
  const search = p.getByRole('searchbox', { name: 'Search library' })
  await search.fill(':pretzel:')
  await p.locator('.art-grid').nth(1).getByRole('button').click()
  await expect(p.getByText('2 of 8 pinned')).toBeVisible()
  await expect(picks.nth(0)).toHaveAccessibleName('Bee')
  await expect(picks.nth(1)).toHaveAccessibleName('Pretzel')
  await clicks(p, 'Move pin left')
  await expect(picks.nth(0)).toHaveAccessibleName('Pretzel')
  await expect(button(p, 'Move pin left')).toBeDisabled()
  await search.clear()
  for (let i = 2; i < 8; i++) await picks.nth(i).click()
  await expect(p.getByText('8 of 8 pinned')).toBeVisible()
  await p.locator('.art-grid').nth(1).getByRole('button', { name: 'Cowbell' }).click()
  await expect(p.getByText('All 8 places are pinned.', { exact: false })).toBeVisible()
  await picks.nth(7).click()
  await clicks(p, 'Unpin this design')
  await expect(p.getByText('7 of 8 pinned')).toBeVisible()
  await clicks(p, 'Done')

  await p.reload()
  await expect(row.nth(0)).toHaveAccessibleName('Insert Pretzel')
  await expect(row.nth(1)).toHaveAccessibleName('Insert Bee')
  await row.nth(0).click()
  await expect(p.locator('#message')).toHaveValue(/🥨/)
  await p.locator('.tab-art').click()
  await expect(picks.nth(1)).toHaveAccessibleName('Bee')
  // Unpinning from the menu of a single design works without the customizing view.
  await picks.nth(1).click()
  await clicks(p, 'More for this design')
  await clicks(p, 'Unpin from quick picks')
  await expect(picks.nth(1)).not.toHaveAccessibleName('Bee')
})

test('the customizing view fits a phone', async ({ editor: p }) => {
  await p.setViewportSize({ width: 340, height: 740 })
  await open(p)
  await p.locator('.tab-art').click()
  await clicks(p, 'Customize')
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(340)
  const footer = p.locator('.picks-footer')
  expect(await footer.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
  await expect(button(p, 'Done')).toBeInViewport()
})

test('a backup carries pins of own drawings to another device', async ({ editor: p, browser }) => {
  await open(p)
  await p.locator('.tab-art').click()
  await p.locator('.art-tile').first().click()
  await clicks(p, 'More for this design')
  await clicks(p, 'Duplicate')
  await clicks(p, 'More for this design')
  await clicks(p, 'Pin to quick picks')
  await p.keyboard.press('Escape')
  await clicks(p, 'Project menu')
  await p.getByRole('button', { name: /^Saved projects/ }).click()
  const file = await download(p, () => clicks(p, 'Back up all'))
  const context = await browser.newContext()
  const other = await context.newPage()
  await open(other)
  await clicks(other, 'Project menu')
  await other.getByRole('button', { name: /^Saved projects/ }).click()
  await other
    .getByLabel('Restore backup file')
    .setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: file.data })
  await expect(other.getByText(/Restored .*1 design/)).toBeVisible()
  await other.keyboard.press('Escape')
  await expect(other.locator('.quick-stamp').first()).toHaveAccessibleName('Insert Coffee · copy')
  await context.close()
})

test('clipart and scenes have separate shelves and searches point to the other one', async ({
  editor: p,
}) => {
  await open(p)
  await p.locator('.tab-art').click()
  const tabs = p.locator('.art-tabs')
  const tiles = p.locator('.art-results .art-tile')
  const scenes = p.locator('.art-results .art-tile.scene')
  const search = p.getByRole('searchbox', { name: 'Search library' })
  const category = p.getByRole('combobox', { name: 'Clipart category' })
  await expect(tabs.getByRole('button', { name: 'Clipart', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(tiles).toHaveCount(icons.length)
  await expect(scenes).toHaveCount(0)
  await expect(search).toHaveAttribute('placeholder', 'Search ' + icons.length + ' icons')
  await expect(category.locator('option', { hasText: 'Scenes' })).toHaveCount(0)
  await category.selectOption('Animals')
  await expect(tabs.getByRole('button', { name: 'Clipart', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  await tabs.getByRole('button', { name: 'Scenes' }).click()
  await expect(tiles).toHaveCount(allScenes.length)
  await expect(scenes).toHaveCount(allScenes.length)
  await expect(category).toHaveCount(0)
  await expect(p.getByRole('heading', { name: 'Quick picks' })).toHaveCount(0)

  // The search stays on its shelf and offers matches from the other one.
  await search.fill('skyline')
  await expect(tiles).toHaveCount(1)
  await tabs.getByRole('button', { name: 'Clipart', exact: true }).click()
  await search.fill('Midnight skyline')
  await expect(tiles).toHaveCount(0)
  await clicks(p, '1 in Scenes')
  await expect(tiles).toHaveCount(1)
  await expect(tiles.first()).toHaveAccessibleName('Midnight skyline')

  // Own drawings and animations are kept apart too.
  await clicks(p, 'More for this design')
  await clicks(p, 'Duplicate')
  await expect(p.getByRole('heading', { name: 'My animations' })).toBeVisible()
  await p.keyboard.press('Escape')
  await p.locator('.slot-main').nth(1).click()
  await p.getByRole('navigation').getByRole('button', { name: 'Animate' }).click()
  await p.locator('.art-saves').getByRole('button', { name: 'Scenes' }).click()
  await expect(tabs.getByRole('button', { name: 'Scenes' })).toHaveAttribute('aria-pressed', 'true')
})
