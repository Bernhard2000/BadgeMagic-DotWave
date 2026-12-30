import { test as base, expect, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { iconTour } from '../../src/core/examples'
import { defaults, paginate } from '../../src/core/text'
import type { Project } from '../../src/core/project'

type Call = {
  op: string
  id: string
  data: string
  pin?: string
  deviceId?: string
  kind?: string
  enabled?: boolean
  requestId?: string
  from?: number
  to?: number
  times?: number[]
  replace?: boolean
  title?: string
  tag?: string
  frames?: string
  scroll?: boolean
  paced?: boolean
  paused?: boolean
}
declare global {
  interface Window {
    testCalls: Call[]
    testPlan: 'success' | 'hold' | 'fail' | 'locked'
    testShow: {
      state: string
      title: string
      tag: string
      until: number
      at: number
      paused: boolean
      error: string
    }
  }
}
export const test = base.extend<{ editor: Page }>({
  editor: async ({ page }, use) => {
    const errors: string[] = []
    page.on('pageerror', err => errors.push(err.message))
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text())
    })
    await page.route(/^https?:/, route => {
      errors.push('External request ' + route.request().url())
      return route.abort()
    })
    await use(page)
    expect(errors).toEqual([])
  },
})
export { expect }
export async function open(page: Page, native = false) {
  if (native)
    await page.addInitScript(() => {
      window.testCalls = []
      window.testPlan = 'success'
      window.testShow = { state: 'idle', title: '', tag: '', until: 0, at: 0, paused: false, error: '' }
      window.Dotwave = {
        postMessage(json) {
          const call: Call = JSON.parse(json)
          const { id, op, kind } = call
          window.testCalls.push(call)
          const reply = (result: unknown) => window.dotwaveReceive!({ id, result })
          setTimeout(() => {
            switch (op) {
              case 'info':
                return reply({ platform: 'linux', version: '1.0' })
              case 'scan':
                return reply([
                  {
                    id: kind + '-fixture',
                    name: kind === 'usb' ? 'Test HID' : 'Test BLE',
                    detail: kind === 'usb' ? '/dev/hidraw700 · 0416:5020' : 'Test radio',
                    writable: window.testPlan !== 'locked',
                  },
                ])
              case 'write': {
                if (window.testPlan === 'fail')
                  return window.dotwaveReceive!({ id, error: 'Lost connection to test badge.' })
                window.dotwaveReceive!({ id, progress: 0.25 })
                if (window.testPlan === 'hold') return
                const size = kind === 'usb' ? 64 : 16
                return reply({ bytes: Math.ceil(atob(call.data).length / size) * size })
              }
              case 'cancel':
                window.dotwaveReceive!({ id: call.requestId!, error: 'Transfer cancelled.' })
                return reply(true)
              case 'showStatus':
                return reply(window.testShow)
              case 'showStop':
                window.testShow.state = 'ended'
                return reply(true)
              case 'showPause':
                window.testShow.paused = call.paused!
                return reply(true)
              case 'showQueue':
                if (call.scroll && !window.testShow.until) window.testShow.at = call.from!
                window.testShow.until = call.to!
                return reply(true)
              case 'battery':
                return reply(true)
              case 'showStart':
                if (window.testPlan === 'fail')
                  return window.dotwaveReceive!({ id, error: 'F055 service not present.' })
                Object.assign(window.testShow, {
                  ...call,
                  state: 'playing',
                  until: 0,
                  at: 0,
                  paused: false,
                  error: '',
                })
                return reply(true)
              case 'liveStart':
                if (window.testPlan === 'fail')
                  return window.dotwaveReceive!({ id, error: 'F055 service not present.' })
            }
            reply(true)
          }, 5)
        },
      }
    })
  await page.goto(pathToFileURL(resolve('dist/index.html')).href)
  await expect(page.locator('.brand')).toBeVisible()
  if (native) await expect(page.locator('.connection')).toContainText('Test HID')
}
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
export const clicks = (page: Page, name: string) => button(page, name).click()
export const calls = (page: Page, op: string) =>
  page.evaluate(name => window.testCalls.filter(c => c.op === name), op)
export async function download(page: Page, action: () => Promise<unknown>) {
  const [file] = await Promise.all([page.waitForEvent('download', { timeout: 6000 }), action()])
  return { name: file.suggestedFilename(), data: await readFile(await file.path()) }
}
export async function draft(page: Page): Promise<Project> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('dotwave.v1')!))
}
export async function exportProject(page: Page): Promise<Project> {
  const { data } = await download(page, () => page.keyboard.press('Control+Shift+E'))
  return JSON.parse(data.toString('utf8'))
}
/** Read the device-wide art library directly from storage. */
export async function storedArt(page: Page): Promise<{ name: string; frames: number[][]; group: string }[]> {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open('dotwave-projects')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const all = request.result.transaction('art').objectStore('art').getAll()
          all.onsuccess = () => {
            request.result.close()
            resolve(all.result.filter(a => !a.trashed).sort((a, b) => b.date - a.date))
          }
        }
      }),
  )
}
/** The sample text lists every icon, so it grows with the collection. */
export const sampleSections = paginate(iconTour(), defaults).pages.length
