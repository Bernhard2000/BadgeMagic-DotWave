import { HEIGHT, MASK, WIDTH, type Pixels } from './matrix'

export const PROGRAM_LIMIT = 8192
export const HEADER = 64
export const BLOCKS = Math.floor((PROGRAM_LIMIT - HEADER) / HEIGHT)
export const MAX_COLUMNS = BLOCKS * 8
export const MODES = [
  'Scroll left',
  'Scroll right',
  'Scroll up',
  'Scroll down',
  'Still',
  'Animation',
  'Drop',
  'Curtain',
  'Laser',
] as const
export type Brightness = 25 | 50 | 75 | 100
export type Mode = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
export type Motion = { speed: number; mode: Mode; blink: boolean; border: boolean }
export type Slot = Motion & { columns: Pixels }

const light = { 25: 0x40, 50: 0x20, 75: 0x10, 100: 0x00 }
export const blocks = (columns: ArrayLike<number>) => Math.ceil(columns.length / 8)
export const usedBytes = (slots: Slot[]) =>
  HEADER + slots.reduce((n, slot) => n + HEIGHT * blocks(slot.columns), 0)

function checkColumns(columns: Pixels) {
  if (!columns.length || columns.some(c => !Number.isInteger(c) || c < 0 || c > MASK))
    throw new Error('Each message needs valid 11-pixel columns.')
}

/** Native transports add only their own final packet padding. */
export function encode(slots: Slot[], brightness: Brightness, now = new Date()): Uint8Array {
  if (slots.length < 1 || slots.length > 8) throw new Error('Choose one to eight messages.')
  if (!Object.hasOwn(light, brightness)) throw new Error('Invalid brightness.')
  const size = usedBytes(slots)
  if (size > PROGRAM_LIMIT) throw new Error('Badge memory exceeded. Send fewer messages or use Long text.')
  const bytes = new Uint8Array(size)
  const view = new DataView(bytes.buffer)
  bytes.set([0x77, 0x61, 0x6e, 0x67, 0, light[brightness]])
  bytes.set(
    [
      now.getFullYear() % 100,
      now.getMonth() + 1,
      now.getDate(),
      now.getHours(),
      now.getMinutes(),
      now.getSeconds(),
    ],
    38,
  )
  let cursor = HEADER
  slots.forEach(({ columns, blink, border, speed, mode }, index) => {
    checkColumns(columns)
    if (!Number.isInteger(speed) || speed < 1 || speed > 8 || !Number.isInteger(mode) || !MODES[mode])
      throw new Error('Choose a supported motion and speed.')
    if (blink) bytes[6] |= 1 << index
    if (border) bytes[7] |= 1 << index
    bytes[8 + index] = (speed - 1) * 16 + mode
    view.setUint16(16 + 2 * index, blocks(columns), false)
    for (let x = 0; x < columns.length; x += 8) {
      for (let y = 0; y < HEIGHT; y++) {
        let row = 0
        for (let i = 0; i < 8; i++) row |= (((columns[x + i] || 0) >> y) & 1) << (7 - i)
        bytes[cursor++] = row
      }
    }
  })
  return bytes
}

export function livePacket(columns: Pixels) {
  checkColumns(columns)
  if (columns.length !== WIDTH) throw new Error('Live frames must be 44 × 11.')
  const data = new Uint8Array(1 + WIDTH * 2)
  const view = new DataView(data.buffer)
  data[0] = 3
  columns.forEach((n, x) => view.setUint16(1 + x * 2, n, true))
  return data
}

// Some OEMs advance animation frames by 48 bits. Others consume exactly
// 44 bits, requiring an even frame count to end on a whole byte boundary.
export function filmstrip(frames: Pixels[], stride: 44 | 48): Pixels {
  if (!frames.length || frames.some(f => f.length !== WIDTH))
    throw new Error('An animation needs 44 × 11 frames.')
  if (stride === 48) return frames.flatMap(frame => frame.concat(0, 0, 0, 0))
  const strip = frames.flat()
  if (frames.length % 2 === 0) return strip
  return strip.concat(strip.length * 2 <= MAX_COLUMNS ? strip : frames[frames.length - 1])
}
