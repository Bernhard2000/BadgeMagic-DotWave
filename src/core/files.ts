import { fonts } from '../art'
import { MASK, WIDTH, type Pixels } from './matrix'
import { type Clip, type Message, type Project, MAX_CLIPS, MAX_TEXT, MAX_FRAMES, uid } from './project'
import { type Brightness, type Mode } from './protocol'
import { MAX_STAMPS, type Stamps } from './text'

export function record(value: unknown): Record<string, unknown> {
  if (!value || Array.isArray(value) || typeof value !== 'object')
    throw new Error('Invalid Dotwave document.')
  return value as Record<string, unknown>
}
function str(value: unknown, length = 80) {
  if (typeof value !== 'string' || value.length > length) throw new Error('Invalid or overlong text in file.')
  return value
}
function flag(value: unknown) {
  if (typeof value !== 'boolean') throw new Error('Invalid effect setting.')
  return value
}
function int(value: unknown, min: number, max: number) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max)
    throw new Error('A number in this file is out of range.')
  return value
}
function list<T>(values: unknown, max: number, convert: (v: unknown) => T, min = 1): T[] {
  if (!Array.isArray(values) || values.length < min || values.length > max)
    throw new Error('Expected between ' + min + ' and ' + max + ' entries.')
  return values.map(convert)
}
function frames(v: unknown): Pixels[] {
  return list(v, MAX_FRAMES, frame => list(frame, WIDTH, n => int(n, 0, MASK), WIDTH))
}
export function readStamps(value: unknown): Stamps | undefined {
  if (value === undefined) return
  const pairs = Object.entries(record(value))
  if (pairs.length > MAX_STAMPS) throw new Error('Too many custom stamps in a message.')
  const stamps: Stamps = {}
  for (const [name, columns] of pairs) {
    if (!/^my-[a-z0-9-]{1,45}$/.test(name)) throw new Error('Invalid custom stamp name.')
    stamps[name] = list(columns, WIDTH, n => int(n, 0, MASK))
  }
  return stamps
}
function message(v: unknown): Message {
  const m = record(v),
    content = record(m.content)
  const base = {
    id: uid(),
    name: str(m.name),
    mode: int(m.mode, 0, 8) as Mode,
    speed: int(m.speed, 1, 8),
    blink: flag(m.blink),
    border: flag(m.border),
    invert: flag(m.invert),
  }
  if (content.kind === 'art') {
    const animation = frames(content.frames)
    if (animation.length > 1 && base.mode <= 1) throw new Error('Select a frame-based motion for animations.')
    return { ...base, content: { kind: 'art', frames: animation } }
  }
  const font = fonts.find(f => f.id === content.font)
  if (content.kind !== 'text' || !font) throw new Error('Unknown font or message type.')
  const stamps = readStamps(content.stamps)
  return {
    ...base,
    content: {
      kind: 'text',
      text: str(content.text, MAX_TEXT),
      font: font.id,
      ...(stamps ? { stamps } : {}),
      spacing: int(content.spacing, 0, 4),
      offset: int(content.offset, -5, 5),
    },
  }
}
function clip(v: unknown): Clip {
  const c = record(v)
  return {
    id: uid(),
    name: str(c.name),
    frames: frames(c.frames),
    speed: c.speed === undefined ? undefined : int(c.speed, 1, 8),
  }
}
export function parseLibrary(input: unknown) {
  const data = record(input)
  if (data.format !== 'dotwave-art' || data.version !== 1)
    throw new Error('Choose a Dotwave clipart pack or a Badge Magic grid.')
  return parseClips(data.clips)
}
export const parseClips = (value: unknown, max = MAX_CLIPS, min = 1) => list(value, max, clip, min)
export function parseProject(input: unknown): Project {
  const data = record(input)
  if (data.format !== 'dotwave' || data.version !== 1)
    throw new Error('Choose a Dotwave project. Import single images under Clipart.')
  const brightness = int(data.brightness, 25, 100)
  if (brightness % 25 || (data.stride !== 44 && data.stride !== 48))
    throw new Error('Unsupported badge settings.')
  return {
    format: 'dotwave',
    version: 1,
    name: str(data.name),
    brightness: brightness as Brightness,
    stride: data.stride,
    messages: list(data.messages, 8, message),
    library: list(data.library, MAX_CLIPS, clip, 0),
  }
}
export const jsonBlob = (value: unknown) => new Blob([JSON.stringify(value)], { type: 'application/json' })
export const pack = (clips: Clip[]) => jsonBlob({ format: 'dotwave-art', version: 1, clips })
export const cleanName = (s: string) =>
  s
    .trim()
    .replace(/[^\p{L}\p{N}._ -]+/gu, '-')
    .replace(/^[. -]+|[. -]+$/g, '')
    .slice(0, 72) || 'dotwave'

export async function readJson(file: File): Promise<unknown> {
  if (file.size > 16 * 1024 * 1024) throw new Error('This file is larger than 16 MiB.')
  try {
    return JSON.parse(await file.text())
  } catch {
    throw new Error('This file does not contain valid JSON.')
  }
}
