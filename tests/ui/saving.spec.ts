import type { Page } from '@playwright/test'
import { newProject } from '../../src/core/project'
import { button, clicks, download, draft, expect, open, storedArt, test } from './editor'

const type = (p: Page, text: string) => p.locator('#message').fill(text)
const projects = (p: Page) => p.keyboard.press('Control+p')
const unsaved = (p: Page) => p.locator('.unsaved')
async function saveAs(p: Page, name: string, keys = 'Control+s') {
  await p.keyboard.press(keys)
  await p.getByRole('textbox', { name: 'Name' }).fill(name)
  await p.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(p.locator('.toast')).toContainText('Saved ' + name)
}
const file = (name: string, value: unknown) => ({
  name,
  mimeType: 'application/json',
  buffer: Buffer.from(JSON.stringify(value)),
})
const more = async (p: Page, name: string, action: string) => {
  await clicks(p, 'More for ' + name)
  await p.locator('.popup').getByRole('button', { name: action, exact: true }).click()
}

test('Ctrl S saves in place, undo keeps the link, and earlier versions can be opened', async ({
  editor: p,
}) => {
  await open(p)
  await expect(unsaved(p)).toHaveCount(0)
  await type(p, 'NIGHT SHIFT')
  await expect(unsaved(p)).toBeVisible()
  await saveAs(p, 'Opening night')
  await expect(unsaved(p)).toHaveCount(0)
  await expect(p.locator('.project-title')).toContainText('Opening night')

  await type(p, 'SECOND ACT')
  await expect(unsaved(p)).toBeVisible()
  await p.keyboard.press('Control+s')
  await expect(unsaved(p)).toHaveCount(0)
  // Undo reaches back beyond the first save, but Save still updates the same project.
  await clicks(p, 'Undo')
  await expect(p.locator('#message')).toHaveValue('NIGHT SHIFT')
  await clicks(p, 'Undo')
  await expect(p.locator('#message')).toHaveValue('HELLO ♥')
  await clicks(p, 'Redo')
  await clicks(p, 'Redo')
  await expect(unsaved(p)).toHaveCount(0)
  await type(p, 'THIRD')
  await p.keyboard.press('Control+s')
  await expect(unsaved(p)).toHaveCount(0)

  // The link and the saved state survive a restart.
  await p.reload()
  await expect(p.locator('#message')).toHaveValue('THIRD')
  await expect(unsaved(p)).toHaveCount(0)
  await projects(p)
  await expect(p.locator('.record')).toHaveCount(1)
  await expect(p.locator('.record')).toContainText('Open now')
  await more(p, 'Opening night', 'Earlier versions')
  await expect(p.locator('.record')).toHaveCount(2)
  await p.locator('.record').last().getByRole('button').click()
  await expect(p.locator('#message')).toHaveValue('NIGHT SHIFT')
  await expect(unsaved(p)).toBeVisible()
  await p.keyboard.press('Control+s')
  await expect(unsaved(p)).toHaveCount(0)
  await projects(p)
  await expect(p.locator('.record')).toHaveCount(1)
})

test('opening another project keeps unsaved work, and undo returns to the right document', async ({
  editor: p,
}) => {
  await open(p)
  await type(p, 'ONE')
  await saveAs(p, 'First')
  await saveAs(p, 'Second', 'Control+Shift+S')
  await type(p, 'TWO')
  await p.keyboard.press('Control+s')
  await type(p, 'TWO, NOT SAVED')
  await projects(p)
  await clicks(p, 'Open First')
  await expect(p.locator('#message')).toHaveValue('ONE')
  await clicks(p, 'Undo')
  await expect(p.locator('#message')).toHaveValue('TWO, NOT SAVED')
  await expect(p.locator('.project-title')).toContainText('Second')
  await clicks(p, 'Redo')
  await projects(p)
  await more(p, 'Second', 'Earlier versions')
  await expect(p.getByText('Earlier versions of Second')).toBeVisible()
  await expect(p.locator('.record')).toHaveCount(2)
  await p.locator('.record').first().getByRole('button').click()
  await expect(p.locator('#message')).toHaveValue('TWO, NOT SAVED')
  // Saving updated Second, never First.
  await p.keyboard.press('Control+s')
  await projects(p)
  await clicks(p, 'Open First')
  await expect(p.locator('#message')).toHaveValue('ONE')
})

test('rename, duplicate, sort, take messages, trash and restore', async ({ editor: p }) => {
  await open(p)
  await type(p, 'BRAVO')
  await saveAs(p, 'Zulu')
  await projects(p)
  await more(p, 'Zulu', 'Duplicate')
  await expect(p.locator('.record')).toHaveCount(2)
  await more(p, 'Zulu · copy', 'Rename')
  await p.getByRole('textbox', { name: 'Name' }).fill('Alpha')
  await p.getByRole('button', { name: 'Rename', exact: true }).click()
  await p.getByLabel('Sort projects').selectOption('name')
  await expect(p.locator('.record-name b')).toHaveText(['Alpha', 'Zulu'])
  await more(p, 'Alpha', 'Take messages')
  await clicks(p, 'Add BRAVO')
  await expect(p.locator('.slot')).toHaveCount(4)
  await clicks(p, 'All projects')
  await more(p, 'Alpha', 'Move to trash')
  await expect(p.locator('.record')).toHaveCount(1)
  await button(p, 'Trash · 1').click()
  await clicks(p, 'Restore Alpha')
  await expect(p.getByText('The trash is empty.')).toBeVisible()
  await clicks(p, 'All projects')
  await more(p, 'Alpha', 'Move to trash')
  await button(p, 'Trash · 1').click()
  await clicks(p, 'Delete Alpha for good')
  await p.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(p.getByText('The trash is empty.')).toBeVisible()
})

test('art from version 1.0 moves into one library without duplicates or losses', async ({ editor: p }) => {
  const clip = (name: string, n: number) => ({ id: name, name, frames: [Array(44).fill(n)] })
  const old = (name: string, library: unknown[]) => ({ ...newProject(true), name, library })
  // Recreate the storage layout of 1.0 before the editor starts.
  await p.goto('file://' + process.cwd() + '/dist/icon.svg')
  await p.evaluate(
    ([draft, copy]) =>
      new Promise<void>((resolve, reject) => {
        localStorage.setItem('dotwave.v1', draft)
        const request = indexedDB.open('dotwave-projects', 1)
        request.onerror = () => reject(request.error)
        request.onupgradeneeded = () => {
          request.result.createObjectStore('cards', { keyPath: 'id' })
          request.result.createObjectStore('documents')
        }
        request.onsuccess = () => {
          const tx = request.result.transaction(['cards', 'documents'], 'readwrite')
          const card = { id: 'old', name: 'Old copy', date: 5, count: 3, art: 2, preview: Array(44).fill(1) }
          tx.objectStore('cards').add(card)
          tx.objectStore('documents').add(copy, 'old')
          tx.oncomplete = () => {
            request.result.close()
            resolve()
          }
        }
      }),
    [
      JSON.stringify(old('Draft', [clip('Shared', 3), clip('Only in draft', 5)])),
      JSON.stringify(old('Old copy', [clip('Shared', 3), clip('Only in copy', 9)])),
    ],
  )
  await open(p)
  await expect
    .poll(async () => (await storedArt(p)).map(a => a.name).sort())
    .toEqual(['Only in copy', 'Only in draft', 'Shared'])
  await expect.poll(async () => (await draft(p)).library).toEqual([])
  await projects(p)
  await clicks(p, 'Open Old copy')
  await expect(p.locator('.project-title')).toContainText('Old copy')
  await p.waitForTimeout(200)
  expect(await storedArt(p)).toHaveLength(3)
  await expect(unsaved(p)).toHaveCount(0)
})

test('own art can be renamed, edited in place, collected, selected and restored', async ({ editor: p }) => {
  await open(p)
  await p.locator('.tab-art').click()
  for (const [name, grid] of [
    ['Zig', '[[1,0,1],[0,1,0]]'],
    ['Zag', '[[0,1,0],[1,0,1]]'],
  ])
    await p
      .getByLabel('Import clipart file')
      .setInputFiles({ name: name + '.json', mimeType: 'application/json', buffer: Buffer.from(grid) })
  await expect(p.locator('.art-tile')).toHaveCount(2)
  await clicks(p, 'More for this design')
  await clicks(p, 'Rename')
  await p.getByRole('textbox', { name: 'Name' }).fill('Zag 2')
  await p.getByRole('button', { name: 'Rename', exact: true }).click()
  await clicks(p, 'More for this design')
  await clicks(p, 'Edit drawing')
  await expect(p.locator('.slot.active')).toContainText('Zag 2')
  await clicks(p, 'Invert pixels')
  await p.keyboard.press('Control+e')
  await p.keyboard.press('Escape')
  await clicks(p, 'Project menu')
  await p.locator('.popup').getByRole('button', { name: 'Save to library' }).click()
  await clicks(p, 'Update')
  await expect.poll(async () => (await storedArt(p)).find(a => a.name === 'Zag 2')?.frames[0][0]).toBe(2047)
  expect(await storedArt(p)).toHaveLength(2)

  await p.locator('.tab-art').click()
  await p
    .locator('.art-tabs')
    .getByRole('button', { name: /My art/ })
    .click()
  await clicks(p, 'Select')
  await clicks(p, 'Select all')
  await expect(p.getByText('2 selected')).toBeVisible()
  await clicks(p, 'Collection')
  await p.getByRole('textbox', { name: 'Name' }).fill('Patterns')
  await p.locator('form').getByRole('button', { name: 'Move' }).click()
  await expect(p.locator('.art-groups').getByRole('button', { name: 'Patterns' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect((await storedArt(p)).map(a => a.group)).toEqual(['Patterns', 'Patterns'])
  await clicks(p, 'Select')
  await clicks(p, 'Zig')
  await clicks(p, 'Delete selected designs')
  await expect.poll(async () => (await storedArt(p)).length).toBe(1)
  await clicks(p, 'Deleted designs')
  await clicks(p, 'Restore Zig')
  await expect.poll(async () => (await storedArt(p)).length).toBe(2)
})

test('a backup restores projects, art and favorites on an empty device and merges twice', async ({
  editor: p,
  browser,
}) => {
  await open(p)
  await type(p, 'KEEP ME')
  await saveAs(p, 'Precious')
  await p.locator('.tab-art').click()
  await clicks(p, 'Bee')
  await clicks(p, 'Add favorite')
  await p
    .getByLabel('Import clipart file')
    .setInputFiles({ name: 'Dot.json', mimeType: 'application/json', buffer: Buffer.from('[[1,1],[1,0]]') })
  await expect.poll(async () => (await storedArt(p)).length).toBe(1)
  await p.keyboard.press('Escape')
  await projects(p)
  const backup = await download(p, () => clicks(p, 'Back up all'))
  expect(backup.name).toMatch(/^dotwave-backup-\d{4}-\d\d-\d\d\.json$/)

  const other = await (await browser.newContext()).newPage()
  await open(other)
  await projects(other)
  const input = other.getByLabel('Restore backup file')
  await input.setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: backup.data })
  await expect(other.locator('.toast')).toContainText('Restored 1 project, 1 design')
  await input.setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: backup.data })
  await expect(other.locator('.toast')).toContainText('already here')
  await clicks(other, 'Open Precious')
  await expect(other.locator('#message')).toHaveValue('KEEP ME')
  await other.locator('.tab-art').click()
  await other.locator('.art-tabs').getByRole('button', { name: 'Favorites' }).click()
  await expect(button(other, 'Bee')).toBeVisible()
  await other.context().close()
})

test('dropped files open in the right place and unknown ones are refused', async ({ editor: p }) => {
  await open(p)
  const drop = (name: string, type: string, text: string) =>
    p.evaluate(
      ([name, type, text]) => {
        const dataTransfer = new DataTransfer()
        dataTransfer.items.add(new File([text], name, { type }))
        for (const event of ['dragover', 'drop'])
          document
            .querySelector('main')!
            .dispatchEvent(new DragEvent(event, { dataTransfer, bubbles: true, cancelable: true }))
      },
      [name, type, text],
    )
  await drop('badge.dotwave.json', 'application/json', JSON.stringify({ ...newProject(), name: 'Dropped' }))
  await expect(p.locator('.project-title')).toContainText('Dropped')
  await drop('grid.json', 'application/json', '[[1,0],[0,1]]')
  await expect(p.getByRole('dialog', { name: 'Clipart library' })).toBeVisible()
  await expect(button(p, 'grid')).toHaveAttribute('aria-pressed', 'true')
  await p.keyboard.press('Escape')
  await drop('program.exe', 'application/x-msdownload', 'MZ')
  await expect(p.locator('.toast')).toContainText('Drop a Dotwave file')
  await drop('story.txt', 'text/plain', 'Once upon a time')
  await expect(p.locator('#story')).toHaveValue('Once upon a time')
  // The demo was replaced, not lost: it was unchanged, so no draft was kept either.
  await p.keyboard.press('Escape')
  await projects(p)
  await expect(p.getByText('Unsaved drafts', { exact: false })).toHaveCount(0)
})

test('a damaged file changes nothing', async ({ editor: p }) => {
  await open(p)
  await type(p, 'STILL HERE')
  await p
    .getByLabel('Project file')
    .setInputFiles(file('broken.json', { format: 'dotwave-backup', version: 1, projects: 3, art: [] }))
  await expect(p.locator('.toast.error')).toContainText('damaged')
  await expect(p.locator('#message')).toHaveValue('STILL HERE')
})
