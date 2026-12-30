import type { Chunk } from './session'
import type { FirmwareStatus, Image, Probe, Progress, Receipt } from './firmware'
export type Kind = 'usb' | 'ble'
export type Device = { id: string; name: string; detail: string; writable: boolean }
export type Target = { kind: Kind; deviceId: string; pin?: string }
export type HostInfo = { platform: 'linux' | 'android' | 'web'; version: string }
export type ShowStatus =
  | { state: 'idle'; error?: string }
  | { state: 'ended'; tag?: string; at?: number; error?: string }
  | {
      state: 'connecting' | 'playing' | 'reconnecting'
      title: string
      tag: string
      until: number
      /** Only for a text: its position in time, and whether it waits. */
      at?: number
      paused?: boolean
      error?: string
    }
type Bridge = { postMessage: (json: string) => void }
type Channel = { objects: { Dotwave: Bridge } }
type Reply = { id: string; error?: string; progress?: number; stage?: string; result?: unknown }
declare global {
  interface Window {
    qt?: { webChannelTransport: unknown }
    Dotwave?: Bridge
    QWebChannel?: new (transport: unknown, ready: (c: Channel) => void) => unknown
    dotwaveReceive?: (response: Reply) => void
    dotwaveBack?: () => boolean
  }
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
export function bytes64(data: Uint8Array) {
  let s = ''
  for (let start = 0; start < data.length; start += 16384)
    s += String.fromCharCode(...data.subarray(start, start + 16384))
  return btoa(s)
}
export function abortError() {
  return new DOMException('Stopped.', 'AbortError')
}

let nextId = 0
const waiting = new Map<string, (r: Reply) => void>()
let ready: Promise<Bridge | undefined> | undefined
function bridge() {
  if (ready) return ready
  window.dotwaveReceive = r => waiting.get(r.id)?.(r)
  ready = new Promise((resolve, reject) => {
    if (window.Dotwave) return resolve(window.Dotwave)
    if (!window.qt?.webChannelTransport) return resolve(undefined)
    const timeout = setTimeout(() => reject(new Error('Could not open the desktop device bridge.')), 8000)
    const script = document.createElement('script')
    script.src = 'qrc:///qtwebchannel/qwebchannel.js'
    script.onload = () => {
      if (!window.QWebChannel) return reject(new Error('Qt WebChannel is missing.'))
      new window.QWebChannel(window.qt!.webChannelTransport, channel => {
        clearTimeout(timeout)
        resolve(channel.objects.Dotwave)
      })
    }
    script.onerror = () => reject(new Error('Could not load Qt WebChannel.'))
    document.head.appendChild(script)
  })
  return ready
}

type Request = { op: string; [key: string]: unknown }
async function request<T>(params: Request, signal?: AbortSignal, progress?: Progress): Promise<T> {
  const host = await bridge()
  if (!host) throw new Error('Open the Dotwave Linux or Android app to use a badge.')
  if (signal?.aborted) throw abortError()
  const id = 'dw-' + ++nextId
  return new Promise<T>((resolve, reject) => {
    const cancel = () => {
      // Keep listening until the native worker releases its handle.
      void request({ op: 'cancel', requestId: id }).catch(() => {})
    }
    const finish = () => {
      signal?.removeEventListener('abort', cancel)
      waiting.delete(id)
      clearTimeout(timer)
    }
    const timer =
      // Only the native worker knows when USB is released. Never unlock the
      // installer on a renderer timer while the device is being programmed.
      params.op === 'save' || params.op === 'firmwareFlash'
        ? undefined
        : setTimeout(
            () => {
              if (params.op === 'write') cancel()
              finish()
              reject(new Error('No response from the device. Reconnect and try again.'))
            },
            params.op === 'write' ? 240000 : params.op === 'liveFrame' ? 8000 : 125000,
          )
    signal?.addEventListener('abort', cancel, { once: true })
    waiting.set(id, response => {
      if (response.progress !== undefined) return progress?.(response.progress, response.stage)
      finish()
      if (signal?.aborted) reject(abortError())
      else if (response.error) reject(new Error(response.error))
      else resolve(response.result as T)
    })
    try {
      host.postMessage(JSON.stringify({ ...params, id }))
    } catch (e) {
      finish()
      reject(e)
    }
  })
}

export const host = {
  delay(ms: number, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
      if (signal.aborted) return reject(abortError())
      const onCancel = () => {
        clearTimeout(timer)
        reject(abortError())
      }
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onCancel)
        resolve()
      }, ms)
      signal.addEventListener('abort', onCancel, { once: true })
    })
  },
  async info(): Promise<HostInfo> {
    return (await bridge()) ? request({ op: 'info' }) : { platform: 'web', version: '1.1.0' }
  },
  firmwareStatus: (requestAccess = false) =>
    request<FirmwareStatus>({ op: 'firmwareStatus', ...(requestAccess ? { requestAccess: true } : {}) }),
  firmwareBle: (deviceId: string) => request<{ version: string }>({ op: 'firmwareBle', deviceId }),
  probe: (deviceId: string, progress: Progress) =>
    request<Probe>({ op: 'firmwareProbe', deviceId }, undefined, progress),
  install: (deviceId: string, { variant, sha256 }: Image, confirm: string, progress: Progress) =>
    request<Receipt>({ op: 'firmwareFlash', deviceId, variant, sha256, confirm }, undefined, progress),
  scan: (kind: Kind) => request<Device[]>({ op: 'scan', kind }),
  write: (target: Target, bytes: Uint8Array, signal: AbortSignal, progress: (p: number) => void) =>
    request<{ bytes: number }>({ op: 'write', ...target, data: bytes64(bytes) }, signal, progress),
  awake: (enabled: boolean) => request<boolean>({ op: 'awake', enabled }),
  liveStart: (target: Target) => request<boolean>({ op: 'liveStart', ...target }),
  liveFrame: (data: Uint8Array) => request<boolean>({ op: 'liveFrame', data: bytes64(data) }),
  liveStop: () => request<boolean>({ op: 'liveStop' }),
  showStart: (target: Target, title: string, tag: string, paced = false) =>
    request<boolean>({ op: 'showStart', ...target, title, tag, ...(paced ? { paced } : {}) }),
  /** Only a paced show can wait. */
  showPause: (paused: boolean) => request<boolean>({ op: 'showPause', paused }),
  showQueue: (chunk: Chunk & { replace: boolean }) => request<boolean>({ op: 'showQueue', ...chunk }),
  async showStatus(): Promise<ShowStatus> {
    return (await bridge()) ? request({ op: 'showStatus' }) : { state: 'idle' }
  },
  /** Android only. Ask the system to leave a running show alone. */
  battery: (ask: boolean) => request<boolean>({ op: 'battery', ask }),
  showStop: () => request<boolean>({ op: 'showStop' }),
}

export async function saveFile(name: string, file: Blob): Promise<boolean> {
  if (file.size > 16 * 1024 * 1024) throw new Error('This export exceeds 16 MiB. Choose a smaller selection.')
  if (await bridge()) {
    const data = bytes64(new Uint8Array(await file.arrayBuffer()))
    return request({ op: 'save', name, mime: file.type.split(';')[0] || 'application/octet-stream', data })
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.download = name
  link.href = url
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return true
}
