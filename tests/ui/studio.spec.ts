import { button, clicks, draft, expect, exportProject, open, test } from './editor'

test('the first editor paint already contains its LED preview', async ({ editor: p }) => {
  await p.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const board = document.querySelector<HTMLCanvasElement>('.board canvas')
      if (!board) return
      observer.disconnect()
      // The top-left LED, on or off, should have an opaque center.
      const alpha = board.getContext('2d')!.getImageData(20, 20, 1, 1).data[3]
      document.documentElement.dataset.ledAlpha = String(alpha)
    })
    observer.observe(document, { childList: true, subtree: true })
  })
  await open(p)
  await expect(p.locator('html')).toHaveAttribute('data-led-alpha', '255', { timeout: 500 })
})

test('a native close can flush both drafts and veto a close when storage is full', async ({ editor: p }) => {
  await open(p)
  await p.locator('#message').fill('NEW MESSAGE')
  await clicks(p, 'Long text')
  await p.locator('#story').fill('last sentence')
  const flush = () => p.evaluate(() => window.dispatchEvent(new Event('dotwave-save', { cancelable: true })))
  expect(await flush()).toBe(true)
  expect((await draft(p)).messages[0].content).toMatchObject({ text: 'NEW MESSAGE' })
  expect(await p.evaluate(() => JSON.parse(localStorage.getItem('dw.reader')!).text)).toBe('last sentence')
  await p.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Full', 'QuotaExceededError')
    }
  })
  await p.locator('#story').fill('unsaved sentence')
  expect(await flush()).toBe(false)
  await expect(p.getByText('Draft too large', { exact: false })).toBeVisible()
  await expect(p.getByText('Export to save')).toBeAttached()
  expect(await p.evaluate(() => JSON.parse(localStorage.getItem('dw.reader')!).text)).toBe('last sentence')
})

test('typing, inline art and playback settings survive reload and project import', async ({ editor: p }) => {
  await open(p)
  const field = p.getByRole('textbox', { name: 'Message', exact: true })
  await field.fill('Öl + Milch')
  await field.focus()
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(5, 10))
  await clicks(p, 'Clipart')
  await clicks(p, 'Coffee')
  await clicks(p, 'Insert in text')
  await expect(field).toHaveValue('Öl + ☕')
  await clicks(p, 'Bold font')
  await clicks(p, 'Increase baseline')
  await p.getByRole('combobox', { name: 'Motion', exact: true }).selectOption('2')
  await clicks(p, 'Speed 3')
  await p.getByRole('switch', { name: 'Blink' }).click()
  await p.getByLabel('Badge brightness').selectOption('50')
  await expect.poll(async () => (await draft(p))?.brightness).toBe(50)
  const project = await exportProject(p)
  expect(project.messages[0]).toMatchObject({
    blink: true,
    mode: 2,
    speed: 3,
    content: { text: 'Öl + ☕', font: 'bold', offset: 1 },
  })
  await p.reload()
  await expect(field).toHaveValue('Öl + ☕')
  await field.fill('changed')
  await p
    .getByLabel('Project file')
    .setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await expect(p.locator('.toast')).toContainText('Choose a Dotwave project')
  await expect(field).toHaveValue('changed')
  await p.getByLabel('Project file').setInputFiles({
    name: 'badge.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(project)),
  })
  await expect(field).toHaveValue('Öl + ☕')
  await clicks(p, 'Undo')
  await expect(field).toHaveValue('changed')
  await clicks(p, 'Redo')
  await expect(field).toHaveValue('Öl + ☕')
})

test('drawing makes a pixel copy, supports mirrored strokes and history, and retains editable text', async ({
  editor: p,
}) => {
  await open(p)
  await clicks(p, 'Draw')
  await clicks(p, 'Mirror stroke left to right')
  const board = p.locator('.matrix.editable')
  await board.click({ position: { x: 4, y: 3 } })
  await expect(p.locator('.slot')).toHaveCount(4)
  const { messages } = await exportProject(p)
  expect(messages[0].content).toMatchObject({ kind: 'text', text: 'HELLO ♥' })
  const copy = messages[3].content
  if (copy.kind !== 'art') throw new Error('Expected pixel copy')
  expect(copy.frames[0][0] & 1).toBe(1)
  expect(copy.frames[0][43] & 1).toBe(1)
  await clicks(p, 'Undo')
  await expect(p.locator('.slot')).toHaveCount(3)
  await clicks(p, 'Redo')
  await expect(board).toBeVisible()
  await clicks(p, 'Clear canvas')
  await board.focus()
  await p.keyboard.press('ArrowDown')
  await p.keyboard.press('Space')
  await p.keyboard.press('r')
  await expect(button(p, 'Rectangle')).toHaveAttribute('aria-pressed', 'true')
  await clicks(p, 'Solid')
  const box = (await board.boundingBox())!
  await p.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.2)
  await p.mouse.down()
  await p.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.8, { steps: 5 })
  await p.mouse.up()
  const changed = (await exportProject(p)).messages[3].content
  if (changed.kind !== 'art') throw new Error('Lost artwork')
  expect(changed.frames[0][0]).toBe(2)
  expect(changed.frames[0][22]).toBe(0b111111100)
  await clicks(p, 'Text')
  await p.getByLabel('Caption', { exact: true }).fill('Hi')
  await p.getByLabel('Blend mode').selectOption('cut')
  await clicks(p, 'Apply caption')
  await clicks(p, 'Save to library')
  await p.getByLabel('Name', { exact: true }).fill('Homemade')
  await clicks(p, 'Save')
  await p.locator('.tab-art').click()
  await expect(button(p, 'Homemade')).toBeVisible()
})

test('editing a full badge requires confirmation and is reversible', async ({ editor: p }) => {
  await open(p)
  for (let i = 3; i < 8; i++) await clicks(p, 'Add message')
  await p.locator('#message').fill('Do not lose')
  await clicks(p, 'Draw')
  await clicks(p, 'Invert pixels')
  await clicks(p, 'Cancel')
  await expect(p.locator('.slot')).toHaveCount(8)
  await clicks(p, 'Invert pixels')
  await clicks(p, 'Convert')
  await expect(p.locator('.slot')).toHaveCount(8)
  await clicks(p, 'Undo')
  await expect(p.locator('#message')).toHaveValue('Do not lose')
  await expect(button(p, 'Add message')).toBeDisabled()
})

test('animation generation, non-destructive frame operations, caption and timeline', async ({
  editor: p,
}) => {
  await open(p)
  await clicks(p, 'Animate')
  await p.getByLabel('Animation preset').selectOption('Bounce')
  await clicks(p, 'Create copy')
  await expect(p.locator('.film-frame')).toHaveCount(12)
  await clicks(p, 'Frame 4')
  await clicks(p, 'Duplicate frame')
  await expect(button(p, 'Frame 5')).toHaveAttribute('aria-pressed', 'true')
  await clicks(p, 'Move frame earlier')
  await expect(button(p, 'Frame 4')).toHaveAttribute('aria-pressed', 'true')
  await clicks(p, 'Delete frame')
  await clicks(p, 'Blank frame')
  await clicks(p, 'Ping-pong')
  await expect(p.locator('.film-frame')).toHaveCount(24)
  await clicks(p, 'Edit frame')
  await clicks(p, 'Onion skin')
  await p.keyboard.press(']')
  await expect(button(p, 'Frame 2')).toHaveAttribute('aria-pressed', 'true')
  const playhead = p.getByLabel('Playback position')
  const frameTime = (Number(await playhead.getAttribute('max')) + 1) / 24
  await expect(playhead).toHaveValue(String(frameTime))
  await clicks(p, 'Play preview')
  await expect(button(p, 'Pause preview')).toBeVisible()
  await clicks(p, 'Pause preview')
  const pausedTime = Number(await playhead.inputValue())
  expect(pausedTime).toBeGreaterThanOrEqual(frameTime)
  // Wall time can advance more than one frame between Playwright actions.
  const pausedFrame = button(p, 'Frame ' + (1 + Math.floor(pausedTime / frameTime)))
  await clicks(p, 'Edit frame')
  await expect(p.locator('.matrix.editable')).toBeVisible()
  await expect(pausedFrame).toHaveAttribute('aria-pressed', 'true')
  await clicks(p, 'Options for message 4')
  await clicks(p, 'Move up')
  await expect(p.locator('.slot.active .slot-num')).toHaveText('03')
  await clicks(p, 'Options for message 3')
  await clicks(p, 'Remove')
  await expect(p.locator('.slot')).toHaveCount(3)
  await clicks(p, 'Undo')
  await expect(pausedFrame).toHaveAttribute('aria-pressed', 'true')
  await clicks(p, 'Options for message 1')
  await clicks(p, 'Remove')
  await expect(pausedFrame).toHaveAttribute('aria-pressed', 'true')
})

test('named copies survive a restart and can be reopened, undone and explicitly deleted', async ({
  editor: p,
}) => {
  await open(p)
  await p.locator('#message').fill('NIGHT SHIFT')
  await clicks(p, 'Project menu')
  await clicks(p, 'Saved projects')
  await p.getByLabel('Saved project name').fill('Opening night')
  await clicks(p, 'Save a copy')
  await expect(button(p, 'Open Opening night')).toBeVisible()
  await p.keyboard.press('Escape')
  await p.locator('#message').fill('GOOD MORNING')
  await expect.poll(async () => (await draft(p))?.messages[0].content).toMatchObject({ text: 'GOOD MORNING' })
  await p.reload()
  await expect(p.locator('#message')).toHaveValue('GOOD MORNING')
  await p.keyboard.press('Control+Shift+s')
  await clicks(p, 'Open Opening night')
  await expect(p.locator('#message')).toHaveValue('NIGHT SHIFT')
  await clicks(p, 'Undo')
  await expect(p.locator('#message')).toHaveValue('GOOD MORNING')
  await p.keyboard.press('Control+Shift+s')
  await clicks(p, 'Delete Opening night')
  await clicks(p, 'Cancel')
  await clicks(p, 'Delete Opening night')
  await clicks(p, 'Delete copy')
  await expect(p.getByText('No saved copies yet.')).toBeVisible()
})

test('fit still finds a legible font and leaves overlong text intact', async ({ editor: p }) => {
  await open(p)
  await p.locator('#message').fill('123456789')
  await clicks(p, 'Fit as one still frame')
  await expect(button(p, 'Mini font')).toHaveAttribute('aria-pressed', 'true')
  await expect(p.getByRole('combobox', { name: 'Motion', exact: true })).toHaveValue('4')
  const long = 'Too much for a single screen!'
  await p.locator('#message').fill(long)
  await clicks(p, 'Fit as one still frame')
  await expect(p.locator('.toast')).toContainText('Too wide')
  await expect(p.locator('#message')).toHaveValue(long)
  await expect(p.locator('.page-count')).toContainText('pages')
})

test('scrubbing selects the frame to edit and an oversized loop can fit in one undoable step', async ({
  editor: p,
}) => {
  await open(p)
  await p.locator('.slot-main').nth(1).click()
  await p.getByLabel('Playback position').press('End')
  await expect(button(p, 'Frame 8')).toHaveAttribute('aria-pressed', 'true')
  await clicks(p, 'Edit frame')
  await expect(button(p, 'Frame 8')).toHaveAttribute('aria-pressed', 'true')
  const doc = await exportProject(p)
  const frameSet = doc.messages[1].content
  if (frameSet.kind !== 'art') throw new Error('Expected animation')
  frameSet.frames = Array.from({ length: 134 }, (_, i) => frameSet.frames[i % 8])
  await p.getByLabel('Project file').setInputFiles({
    name: 'large.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  })
  await p.locator('.slot-main').nth(1).click()
  await expect(p.locator('.memory.over')).toHaveCount(1)
  await clicks(p, 'Fit to memory')
  await expect(p.locator('.memory.over')).toHaveCount(0)
  expect(await p.locator('.film-frame').count()).toBeLessThan(123)
  await clicks(p, 'Undo')
  await expect(p.locator('.film-frame')).toHaveCount(134)
})

test('keyboard guide and bundled credits work offline', async ({ editor: p }) => {
  await open(p)
  await p.keyboard.press('?')
  await expect(p.getByRole('dialog', { name: 'Guide & shortcuts' })).toBeVisible()
  await p.getByText('About Dotwave', { exact: false }).click()
  await expect(p.locator('.guide pre')).toContainText('zxing-wasm')
  await p.keyboard.press('Escape')
  await p.locator('#message').fill('?')
  await expect(p.getByRole('dialog')).toHaveCount(0)
})

test('stock fit preserves a packed odd sequence and caps padded animations at 42 frames', async ({
  editor: p,
}) => {
  await open(p)
  const doc = await exportProject(p)
  const source = doc.messages[1].content
  if (source.kind !== 'art') throw new Error('Expected animation')
  const base = source.frames
  for (const [stride, count, fitted] of [
    [48, 43, 42],
    [44, 25, 26],
    [44, 48, 46],
  ] as const) {
    doc.stride = stride
    source.frames = Array.from({ length: count }, (_, i) => base[i % base.length])
    await p.getByLabel('Project file').setInputFiles({
      name: 'stock.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(doc)),
    })
    await p.locator('.slot-main').nth(1).click()
    await p.locator('.send').click()
    await expect(p.getByText('Stock build B can cut off', { exact: false })).toBeVisible()
    await p.keyboard.press('Escape')
    await clicks(p, 'Fit for stock')
    await expect(p.locator('.film-frame')).toHaveCount(fitted)
    await expect(button(p, 'Fit for stock')).toHaveCount(0)
    if (count === 25)
      expect((await exportProject(p)).messages[1].content).toEqual({
        kind: 'art',
        frames: [...source.frames, source.frames.at(-1)],
      })
    await clicks(p, 'Undo')
    await expect(p.locator('.film-frame')).toHaveCount(count)
  }
})
