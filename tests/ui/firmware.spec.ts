import { type Page } from '@playwright/test'
import { button, calls, clicks, expect, open, test } from './editor'
import { releases, selectImage, type FirmwareStatus } from '../../src/core/firmware'

declare global {
  interface Window {
    testUsb: FirmwareStatus
    testBoard?: number
  }
}

const loader = { id: 'isp-attached', name: 'WCH bootloader', detail: '4348:55e0', writable: true }
const boot: FirmwareStatus = { available: true, badges: [], loaders: [loader] }
const normal: FirmwareStatus = {
  available: true,
  badges: [{ name: 'wch.cn CH583', detail: '0416:5020', family: 'stock' }],
  loaders: [],
}

async function setup(p: Page, initial = normal, platform: 'linux' | 'android' = 'linux') {
  await p.addInitScript(
    ({ status, platform }) => {
      window.testUsb = status
      window.testCalls = []
      window.Dotwave = {
        postMessage(json) {
          const msg = JSON.parse(json)
          window.testCalls.push(msg)
          const { id, op } = msg
          const send = (result: unknown) => window.dotwaveReceive!({ id, result })
          setTimeout(() => {
            switch (op) {
              case 'info':
                return send({ platform, version: '1.0' })
              case 'scan':
                return send(
                  msg.kind === 'usb'
                    ? []
                    : [{ id: 'wireless', name: 'LED Badge Magic', detail: 'Test radio', writable: true }],
                )
              case 'firmwareStatus':
                return send(window.testUsb)
              case 'firmwareBle':
                return send({ version: 'v0.2-0-g8e11ff4' })
              case 'firmwareProbe':
                return send({ chip: 'CH582', bootloader: '02.40', marker: 'B', board: window.testBoard ?? 1 })
              case 'firmwareFlash':
                return window.dotwaveReceive!({ id, progress: 0.63, stage: 'Verifying firmware' })
              default:
                return window.dotwaveReceive!({ id, error: 'Unexpected operation' })
            }
          }, 10)
        },
      }
    },
    { status: initial, platform },
  )
  await open(p)
  await clicks(p, 'Connect badge')
  await clicks(p, 'Firmware')
  await expect(p.getByRole('dialog', { name: 'Badge firmware' })).toBeVisible()
  await expect(button(p, 'Scan USB')).toBeEnabled()
}

async function choose(p: Page) {
  await clicks(p, 'Prepare install')
  await expect(button(p, 'Review')).toBeDisabled()
  await p.getByRole('button', { name: /USB-C.*Gen 2/ }).click()
  await clicks(p, '2 buttons')
  await expect(p.getByRole('checkbox')).toBeDisabled()
  await clicks(p, 'KEY2 at top')
  const [newest, stable] = releases.map(r => r.version)
  await expect(p.getByText('badgemagic-' + newest + '-usb-c-gen2-2key-key2-top.bin')).toBeVisible()
  await p.getByRole('checkbox').check()
  await p.getByRole('button', { name: /Official release/ }).click()
  await expect(p.getByText('badgemagic-' + stable + '-usb-c-gen2-2key-key2-top.bin')).toBeVisible()
  await expect(p.getByRole('checkbox')).not.toBeChecked()
  await p.getByRole('button', { name: /Steadier display/ }).click()
  await p.getByRole('checkbox').check()
  await clicks(p, 'Standard')
  await expect(p.getByRole('checkbox')).not.toBeChecked()
  await p.getByRole('checkbox').check()
  await clicks(p, 'Review')
}

async function ready(p: Page) {
  await choose(p)
  await expect(button(p, 'Install')).toBeDisabled()
  await expect(p.getByLabel('Type FLASH to confirm')).toBeDisabled()
  await p.getByRole('checkbox').check()
  await p.getByLabel('Type FLASH to confirm').fill('FLAS')
  await expect(button(p, 'Install')).toBeDisabled()
  await p.getByLabel('Type FLASH to confirm').fill('FLASH')
  await expect(button(p, 'Install')).toBeEnabled()
  expect(await calls(p, 'firmwareFlash')).toHaveLength(0)
}

test('firmware status is read only, hides the chip UID, and separates wired and wireless version checks', async ({
  editor: p,
}) => {
  await setup(p)
  await expect(p.getByText('Likely stock firmware', { exact: false })).toBeVisible()
  expect(await calls(p, 'firmwareStatus')).toHaveLength(1)
  await p.getByText('Read a Bluetooth version').click()
  await clicks(p, 'Scan Bluetooth')
  await clicks(p, 'Read version')
  await expect(p.getByText('Firmware revision · v0.2-0-g8e11ff4')).toBeVisible()
  expect(await calls(p, 'firmwareBle')).toMatchObject([{ deviceId: 'wireless' }])
  await expect(p.getByText(/no verified USB-only first install/i)).toBeVisible()
  await p.getByRole('button', { name: /Bootloader guide/ }).click()
  await expect(p.getByText('Waiting for the bootloader…')).toBeVisible()
  const guide = p.locator('.fw-instructions')
  await expect(guide).toContainText('No verified USB-only method with the case closed')
  await expect(guide).not.toContainText(
    /FOSSASIA firmware already installed|run empty|full brightness|shorting capacitor/,
  )
  expect(await calls(p, 'firmwareProbe')).toHaveLength(0)
  await p.evaluate(status => (window.testUsb = status), boot)
  await expect(p.getByText('Recorded display · 44 × 11')).toBeVisible()
  await expect(p.getByText('CH582 · Bootloader 02.40 · Stock marker B')).toBeVisible()
  await expect(guide).toHaveCount(0)
  // One check per connection, however long the bootloader stays.
  await p.waitForTimeout(1300)
  await expect(p.getByText('Bootloader found')).toBeVisible()
  expect(await calls(p, 'firmwareProbe')).toMatchObject([{ deviceId: loader.id }])
  expect(await calls(p, 'firmwareFlash')).toHaveLength(0)
  expect(await calls(p, 'write')).toHaveLength(0)
})

test('normal Android USB status only requests permission on explicit action and handles an absent installer', async ({
  editor: p,
}) => {
  const status: FirmwareStatus = {
    available: false,
    reason: 'Installer is missing',
    loaders: [],
    badges: [{ ...normal.badges[0], canRequestAccess: true }],
  }
  await setup(p, status, 'android')
  await expect(button(p, 'Prepare install')).toBeDisabled()
  await expect(p.getByText('Installer is missing')).toBeVisible()
  expect((await calls(p, 'firmwareStatus'))[0]).not.toHaveProperty('requestAccess')
  await p.evaluate(() => {
    window.testUsb.badges = [
      { name: 'LED Badge Magic', detail: '0416:5020', family: 'open', version: 'v0.2-0-g8' },
    ]
  })
  await clicks(p, 'Read USB version')
  await expect(p.getByText('FOSSASIA firmware · v0.2-0-g8')).toBeVisible()
  expect((await calls(p, 'firmwareStatus'))[1]).toHaveProperty('requestAccess', true)
  await p.getByRole('button', { name: /Bootloader guide/ }).click()
  await expect(p.locator('.fw-instructions')).toContainText('Hold KEY2 (PB22)')
  await expect(p.locator('.fw-instructions')).not.toContainText('First install')
  await expect(p.getByText('Linux bootloader access')).toHaveCount(0)
  expect(await calls(p, 'firmwareFlash')).toHaveLength(0)
})

test('unknown firmware keeps first install and later updates separate on a phone', async ({ editor: p }) => {
  await p.setViewportSize({ width: 320, height: 620 })
  await setup(p, { ...normal, badges: [{ ...normal.badges[0], family: 'unknown' }] }, 'android')
  await p.getByRole('button', { name: /Bootloader guide/ }).click()
  const guide = p.locator('.fw-instructions')
  await expect(guide).toContainText('Stock firmware · First install')
  await expect(guide).toContainText('FOSSASIA firmware already installed · Case closed')
  await expect(guide).toContainText('4348:55e0')
  expect(await p.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await choose(p)
  await p.getByText('How to enter the USB bootloader').click()
  await expect(guide).toContainText('No verified USB-only method')
  await expect(guide).toContainText('until one dot lights up')
  await expect(button(p, 'Install')).toBeDisabled()
  expect(await calls(p, 'firmwareProbe')).toHaveLength(0)
  expect(await calls(p, 'firmwareFlash')).toHaveLength(0)
  expect(await calls(p, 'write')).toHaveLength(0)
})

test('only an exact image and a fresh scan can start an install, with no exit or retries in flight', async ({
  editor: p,
}) => {
  await setup(p, boot)
  await ready(p)
  await p.getByLabel('Type FLASH to confirm').fill('FlasH')
  await expect(button(p, 'Install')).toBeDisabled()
  await p.getByLabel('Type FLASH to confirm').fill('FLASH')
  await clicks(p, 'Install')
  await expect(p.getByText(/Verifying firmware/)).toBeVisible()
  await expect(p.getByRole('progressbar')).toHaveAttribute('value', '0.63')
  await expect(button(p, 'Close')).toBeDisabled()
  await p.keyboard.press('Escape')
  expect(await p.evaluate(() => window.dotwaveBack!())).toBe(true)
  await expect(p.getByRole('dialog')).toBeVisible()
  const image = selectImage('usb-c-gen2', '2', 'standard', releases[0].version)!
  const req = await calls(p, 'firmwareFlash')
  expect(req).toHaveLength(1)
  const { id } = req[0]
  expect(req[0]).toEqual({
    id,
    op: 'firmwareFlash',
    confirm: 'FLASH',
    deviceId: loader.id,
    variant: image.variant,
    sha256: image.sha256,
  })
  await p.evaluate(
    ({ id, image }) =>
      window.dotwaveReceive!({
        id,
        result: {
          ...image,
          verified: true,
          chip: 'CH582',
          bootloader: '02.40',
          rebooted: false,
        },
      }),
    { id, image },
  )
  await expect(p.getByText('Firmware verified')).toBeVisible()
  await expect(p.getByText(/restart was not confirmed/)).toBeVisible()
  await clicks(p, 'Check version')
  await expect(button(p, 'Scan USB')).toBeEnabled()
  expect(await calls(p, 'firmwareFlash')).toHaveLength(1)
  expect(await calls(p, 'cancel')).toHaveLength(0)
})

test('multiple, inaccessible and absent loaders all fail closed at phone width', async ({ editor: p }) => {
  await p.setViewportSize({ width: 320, height: 620 })
  await setup(p, normal)
  const fits = async () =>
    expect(await p.locator('dialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await fits()
  await choose(p)
  await p.getByRole('checkbox').check()
  await p.getByLabel('Type FLASH to confirm').fill('FLASH')
  for (const loaders of [
    [],
    [loader, { ...loader, id: 'other' }],
    [{ ...loader, writable: false, accessCommand: 'guarded-' + 'a'.repeat(268) }],
  ]) {
    await p.evaluate(loaders => (window.testUsb = { ...window.testUsb, badges: [], loaders }), loaders)
    await clicks(p, 'Scan USB')
    await expect(p.locator('.fw-connect')).toContainText(
      /No bootloader found|Multiple bootloaders|Bootloader access needed/,
    )
    await expect(button(p, 'Install')).toBeDisabled()
    await fits()
  }
  await clicks(p, 'Back to board')
  await expect(p.getByRole('checkbox')).not.toBeChecked()
  await fits()
  expect(await calls(p, 'firmwareFlash')).toHaveLength(0)
})

test('a normal badge and a separate WCH bootloader never trigger an automatic check or install', async ({
  editor: p,
}) => {
  const mixed = { ...normal, loaders: [loader] }
  await setup(p, mixed)
  await p.getByRole('button', { name: /Bootloader guide/ }).click()
  await expect(p.getByText(/a separate bootloader/i)).toBeVisible()
  await expect.poll(async () => (await calls(p, 'firmwareStatus')).length).toBeGreaterThan(2)
  expect(await calls(p, 'firmwareProbe')).toHaveLength(0)
  await choose(p)
  await p.getByRole('checkbox').check()
  await p.getByLabel('Type FLASH to confirm').fill('FLASH')
  await expect(p.getByText(/a separate bootloader/i)).toBeVisible()
  await expect(button(p, 'Install')).toBeDisabled()
  expect(await calls(p, 'firmwareFlash')).toHaveLength(0)
})

test('a verification mismatch leaves installation locked until fresh confirmation and scan', async ({
  editor: p,
}) => {
  await setup(p, boot)
  await ready(p)
  await clicks(p, 'Install')
  const [{ id }] = await calls(p, 'firmwareFlash')
  await p.evaluate(
    ({ id, wrong }) =>
      window.dotwaveReceive!({
        id,
        result: {
          ...wrong,
          chip: 'CH582',
          verified: true,
          rebooted: true,
          bootloader: '02.40',
        },
      }),
    { id, wrong: selectImage('usb-c-gen2', '2', 'standard', 'v0.2') },
  )
  await expect(p.getByRole('alert')).toContainText('Could not confirm verification')
  await expect(button(p, 'Install')).toBeDisabled()
  await expect(p.getByRole('checkbox')).not.toBeChecked()
  await expect(p.getByLabel('Type FLASH to confirm')).toHaveValue('')
  await clicks(p, 'Scan USB')
  await expect(button(p, 'Install')).toBeDisabled()
  expect(await calls(p, 'firmwareFlash')).toHaveLength(1)
})

test('a badge with another display size cannot reach the installer', async ({ editor: p }) => {
  await p.addInitScript(() => (window.testBoard = 0x10))
  await setup(p, { ...normal, prepareCommand: 'echo rule | sudo tee file' })
  await p.getByRole('button', { name: /Bootloader guide/ }).click()
  await expect(button(p, 'Copy command')).not.toBeVisible()
  await p.getByText('Linux bootloader access').click()
  await expect(button(p, 'Copy command')).toBeVisible()
  await p.evaluate(status => (window.testUsb = status), boot)
  await expect(p.getByText('Recorded display · 48 × 12')).toBeVisible()
  await expect(button(p, 'Prepare install')).toBeDisabled()
  await clicks(p, 'Back')
  await expect(button(p, 'Prepare install')).toBeDisabled()
  expect(await calls(p, 'firmwareFlash')).toHaveLength(0)
})

test('install unlocks only while the bootloader is there', async ({ editor: p }) => {
  await setup(p)
  await choose(p)
  await p.getByRole('checkbox').check()
  await p.getByLabel('Type FLASH to confirm').fill('FLASH')
  await expect(p.getByText(/Dotwave is waiting for it/)).toBeVisible()
  await expect(button(p, 'Install')).toBeDisabled()
  await p.evaluate(status => (window.testUsb = status), boot)
  await expect(button(p, 'Install')).toBeEnabled()
  await p.evaluate(status => (window.testUsb = status), normal)
  await expect(button(p, 'Install')).toBeDisabled()
  expect(await calls(p, 'firmwareFlash')).toHaveLength(0)
})
