import catalog from '../../firmware/catalog.json' with { type: 'json' }
import type { Device } from './host'

export const release = catalog
export type Image = (typeof catalog.images)[number]
export type BadgeInfo = {
  name: string
  detail: string
  family: 'stock' | 'open' | 'unknown'
  version?: string
  canRequestAccess?: boolean
}
export type Loader = Device & { accessCommand?: string }
export type FirmwareStatus = {
  available: boolean
  reason?: string
  badges: BadgeInfo[]
  loaders: Loader[]
}
export type Probe = { chip: 'CH582'; bootloader: string; marker: 'A' | 'B' | 'unknown' }
export type Receipt = Probe & {
  variant: string
  version: string
  bytes: number
  verified: boolean
  rebooted: boolean
}
export type Progress = (fraction: number, stage?: string) => void

export const layouts = [
  ['micro-usb-gen1', 'Micro-USB', 'Gen 1'],
  ['usb-c-gen2', 'USB-C', 'Gen 2'],
  ['usb-c-gen3', 'USB-C', 'Gen 3'],
] as const

export function selectImage(board: string, keys: string, wiring: string) {
  if (!layouts.some(([id]) => id === board) || !['2', '4'].includes(keys)) return
  const alternate = board === 'usb-c-gen2' && keys === '2'
  if (alternate && !['standard', 'top'].includes(wiring)) return
  const name = board + '-' + keys + 'key' + (alternate && wiring === 'top' ? '-key2-top' : '')
  return release.images.find(image => image.variant === name)
}

export function confirmed(receipt: Receipt, image: Image) {
  return (
    receipt?.verified === true &&
    receipt.chip === 'CH582' &&
    receipt.bootloader === '02.40' &&
    receipt.bytes === image.bytes &&
    receipt.variant === image.variant &&
    receipt.version === release.version &&
    typeof receipt.rebooted === 'boolean'
  )
}
