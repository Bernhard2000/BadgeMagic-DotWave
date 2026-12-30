import { designs } from '../../src/core/examples'
import { button, clicks, download, expect, exportProject, open, storedArt, test } from './editor'

test('requested picks, offline favorites, pack export and Badge Magic grid import', async ({ editor: p }) => {
  await open(p)
  await p.locator('.tab-art').click()
  const labels = ['Coffee', 'Beer mug', 'Radiation', 'Wi-Fi', 'Fish', 'Chicken', 'Bee', 'Pepe']
  await expect(p.locator('.art-grid').first().getByRole('button')).toHaveText(labels)
  const [still, moving] = [designs().filter(d => d.inline), designs().filter(d => !d.inline)]
  await expect(p.locator('.art-tile')).toHaveCount(still.length)
  const search = p.getByRole('searchbox', { name: 'Search library' })
  for (const [term, result] of [
    ['radioactivity', 'Radiation'],
    ['WLAN', 'Wi-Fi'],
    ['Kaffee', 'Coffee'],
    [':bee:', 'Bee'],
  ]) {
    await search.fill(term)
    await expect(p.locator('.art-tile')).toHaveText([result])
  }
  await search.clear()
  await clicks(p, 'Bee')
  await clicks(p, 'Add favorite')
  const savePack = async () => {
    const file = await download(p, () => clicks(p, 'Export visible designs as a clipart pack'))
    return JSON.parse(file.data.toString('utf8'))
  }
  const pack = await savePack()
  const ids = (clips: { id: string }[]) => clips.map(c => c.id).sort()
  expect(ids(pack.clips)).toEqual(ids(still))
  await clicks(p, 'Scenes')
  const scenes = await savePack()
  expect(ids(scenes.clips)).toEqual(ids(moving))
  expect(scenes.clips.every((c: { frames: number[][] }) => c.frames.length > 1)).toBe(true)
  await p.reload()
  await p.locator('.tab-art').click()
  await clicks(p, 'Favorites')
  await expect(p.locator('.art-tile')).toHaveCount(1)
  await expect(button(p, 'Bee')).toBeVisible()
  await clicks(p, 'Export selected design')
  await p.getByRole('radio', { name: 'Badge Magic' }).check()
  const grid = await download(p, () =>
    p.locator('.media-dialog').getByRole('button', { name: 'Export', exact: true }).click(),
  )
  expect(JSON.parse(grid.data.toString('utf8'))).toHaveLength(11)
  const input = p.getByLabel('Import clipart file')
  await input.setInputFiles({
    name: 'invalid.json',
    mimeType: 'application/json',
    buffer: Buffer.from('[[0,2,1]]'),
  })
  await expect(p.locator('.library .warning')).toContainText('rectangular grid')
  await input.setInputFiles({ name: 'My bee.json', mimeType: 'application/json', buffer: grid.data })
  await expect(button(p, 'My bee')).toBeVisible()
  await clicks(p, 'New message')
  expect((await storedArt(p))[0].frames).toEqual(
    pack.clips.find((c: { id: string }) => c.id === 'bee').frames,
  )
})

test('animated GIF export and import preserve every pixel across frames', async ({ editor: p }) => {
  await open(p)
  await p.locator('.slot-main').nth(1).click()
  const source = (await exportProject(p)).messages[1].content
  if (source.kind !== 'art') throw new Error('Expected the animated skyline')
  await p.keyboard.press('Control+e')
  await expect(p.getByRole('radio', { name: 'GIF' })).toBeChecked()
  const file = await download(p, () =>
    p.locator('dialog').getByRole('button', { name: 'Export', exact: true }).click(),
  )
  expect(file.data.subarray(0, 3).toString('ascii')).toEqual('GIF')
  await p.locator('.tab-art').click()
  await p
    .getByLabel('Import clipart file')
    .setInputFiles({ name: 'City night.gif', mimeType: 'image/gif', buffer: file.data })
  await expect(p.getByRole('dialog', { name: 'Import image' })).toBeVisible()
  await p.locator('.media-dialog').getByRole('button', { name: 'Save to library' }).click()
  await expect(button(p, 'City night')).toBeVisible()
  await clicks(p, 'New message')
  expect((await exportProject(p)).messages[3].content).toEqual(source)
})

test('all four code formats verify offline, block oversized content and round-trip PNG', async ({
  editor: p,
}) => {
  await open(p)
  await clicks(p, 'QR codes')
  const code = p.locator('.codes')
  const format = code.getByLabel('Code format')
  const content = p.locator('#code-text')
  const add = code.getByRole('button', { name: 'Add message' })
  for (const [kind, text] of [
    ['rect', 'https://ex.org/a'],
    ['matrix', 'TEST'],
    ['qr', 'https://example.org/longer/link'],
    ['micro', '00128'],
  ]) {
    await format.selectOption(kind)
    await content.fill(text)
    await expect(code.getByText('Digital scan matches')).toBeVisible()
    if (kind === 'qr') await expect(add).toHaveCount(0)
    else await expect(add).toBeEnabled()
  }
  await content.fill('001283')
  await expect(add).toBeDisabled()
  await expect(code.locator('.warning')).toContainText('one to five digits')
  await content.fill('00128')
  await code.getByRole('switch', { name: 'Light background' }).click()
  await expect(add).toBeEnabled()
  const png = await download(p, () => clicks(p, 'Save PNG'))
  await clicks(p, 'Read photo')
  await p
    .getByLabel('Choose photo file')
    .setInputFiles({ name: png.name, buffer: png.data, mimeType: 'image/png' })
  await expect(code.getByLabel('Decoded text')).toHaveValue('00128')
  await code.getByLabel('Change photo file').dispatchEvent('cancel', { bubbles: true })
  await expect(code.getByLabel('Decoded text')).toHaveValue('00128')
  await clicks(p, 'Use text')
  await expect(format).toHaveValue('micro')
  await add.click()
  const entry = (await exportProject(p)).messages[3]
  expect(entry).toMatchObject({
    name: 'Micro QR',
    mode: 4,
    blink: false,
    border: false,
    invert: false,
    content: { kind: 'art' },
  })
})

test('custom library stamps remain inline and self-contained after deletion', async ({ editor: p }) => {
  await open(p)
  await p.locator('#message').fill('MY ')
  await p.locator('.tab-art').click()
  await p.getByLabel('Import clipart file').setInputFiles({
    name: 'Mini logo.json',
    mimeType: 'application/json',
    buffer: Buffer.from('[[1,0,1],[0,1,0]]'),
  })
  await clicks(p, 'Insert in text')
  await expect(p.locator('#message')).toHaveValue('MY :my-mini-logo:')
  await p.locator('.tab-art').click()
  await clicks(p, 'Mini logo')
  await clicks(p, 'More for this design')
  await clicks(p, 'Delete')
  await expect.poll(async () => (await storedArt(p)).length).toBe(0)
  await p.keyboard.press('Escape')
  const doc = await exportProject(p)
  expect(doc.library).toHaveLength(0)
  expect(doc.messages[0].content).toMatchObject({ stamps: { 'my-mini-logo': [16, 32, 16] } })
  await p.getByLabel('Project file').setInputFiles({
    name: 'custom.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  })
  const restored = await exportProject(p)
  expect(restored.messages[0].content).toEqual(doc.messages[0].content)
})

test('calibrate and decode a screenshot of the rendered LED dots, including halo and gaps', async ({
  editor: p,
}) => {
  await open(p)
  await clicks(p, 'QR codes')
  for (const [format, text] of [
    ['rect', 'HELLO'],
    ['rect', 'https://ex.org/a'],
    ['micro', '00128'],
    ['matrix', 'BADGE'],
  ]) {
    await p.getByLabel('Code format').selectOption(format)
    await p.locator('#code-text').fill(text)
    await expect(p.getByText('Digital scan matches')).toBeVisible()
    const buffer = await p.locator('.code-board canvas').screenshot()
    await clicks(p, 'Read photo')
    await p.getByLabel('Choose photo file').setInputFiles({ name: 'leds.png', mimeType: 'image/png', buffer })
    await p.getByRole('switch', { name: 'Calibrate LED badge' }).click()
    await clicks(p, 'Full image')
    await expect(p.getByLabel('Decoded text')).toHaveValue(text)
    await clicks(p, 'Use text')
  }
})
