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
  /** Linux only: lets the desktop user open the bootloader, before it appears for a few seconds. */
  prepareCommand?: string
}
export type Probe = {
  chip: 'CH582'
  bootloader: string
  marker: 'A' | 'B' | 'unknown'
  /** The board number that stock build B stored at its first start. */
  board?: number
}
// Values used by stock build B, listed in the FOSSASIA README.
const displays: Record<number, string> = {
  0x01: '44 × 11',
  0x02: '55 × 11',
  0x03: '66 × 11',
  0x10: '48 × 12',
  0x11: '48 × 12',
  0x12: '48 × 12',
  0x20: '64 × 16',
  0x21: '96 × 16',
  0x22: '128 × 16',
}
/** What a read-only check says about installing the 44 × 11 images. */
export function verdict(probe: Probe): { fits: 'yes' | 'no' | 'open'; title: string; text: string } {
  if (probe.bootloader !== '02.40')
    return {
      fits: 'no',
      title: 'Bootloader ' + probe.bootloader + ' is not supported',
      text: 'The installer only works with bootloader 02.40.',
    }
  const size = probe.board === undefined ? undefined : displays[probe.board]
  if (size && probe.board !== 1)
    return {
      fits: 'no',
      title: 'This badge has a ' + size + ' display',
      text: 'The bundled images are made for 44 × 11. Do not install them on this badge.',
    }
  if (size)
    return {
      fits: 'yes',
      title: 'Display confirmed: 44 × 11',
      text: 'Stock build B recorded this board itself. Connector, generation and buttons still need a look.',
    }
  if (probe.board !== undefined)
    return {
      fits: 'no',
      title: 'Unknown board number ' + probe.board,
      text: 'Nobody has documented this board. Do not install the bundled images.',
    }
  return {
    fits: 'open',
    title:
      probe.marker === 'unknown'
        ? 'No stock settings found'
        : 'Settings resemble stock build ' + probe.marker,
    text:
      probe.marker === 'A'
        ? 'This build only came on one 44 × 11 board so far. It stores no board number, so compare yours.'
        : 'The settings may have been replaced already. Compare your board before installing.',
  }
}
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
