import { scenes } from '../art'
import { blank, centered, invert, WIDTH, type Pixels } from './matrix'
import { filmstrip, type Brightness, type Motion, type Slot } from './protocol'
import { defaults, paginate, textPixels, type Typesetting } from './text'

export type Text = Typesetting & { kind: 'text'; text: string }
export type Art = { kind: 'art'; frames: Pixels[] }
export type Message = Motion & { id: string; name: string; invert: boolean; content: Text | Art }
export type Clip = { id: string; name: string; frames: Pixels[]; speed?: number }
export type Project = {
  format: 'dotwave'
  version: 1
  name: string
  brightness: Brightness
  stride: 44 | 48
  messages: Message[]
  library: Clip[]
}
export type Compiled = { slot: Slot; frames: Pixels[]; width: number; missing: string[]; stride: 44 | 48 }
export const MAX_FRAMES = 134
export const MAX_TEXT = 12000
export const MAX_CLIPS = 2000
let serial = 0
export const uid = () =>
  Date.now().toString(36) + '-' + ++serial + '-' + Math.random().toString(36).slice(2, 8)
export const label = (m: Message) =>
  m.name.trim() ||
  (m.content.kind === 'text'
    ? m.content.text.trim().slice(0, 60)
    : m.content.frames.length > 1
      ? 'Animation'
      : 'Drawing') ||
  'Untitled'

export function textMessage(text = ''): Message {
  return {
    id: uid(),
    name: '',
    mode: 0,
    speed: 6,
    blink: false,
    border: false,
    invert: false,
    content: { kind: 'text', text, ...defaults },
  }
}
export function artMessage(frames: Pixels[] = [blank()], name = ''): Message {
  return {
    ...textMessage(),
    name,
    mode: frames.length === 1 ? 4 : 5,
    speed: 7,
    content: { kind: 'art', frames },
  }
}
export function newProject(demo = false): Project {
  const skyline = scenes.find(x => x.id === 'skyline')!
  const hello = textMessage('HELLO ♥')
  const second = artMessage(skyline.frames, skyline.name)
  const third = textMessage('STAY CURIOUS ✦')
  third.mode = 1
  return {
    format: 'dotwave',
    version: 1,
    name: demo ? 'My first badge' : 'Untitled badge',
    brightness: 100,
    stride: 48,
    messages: demo ? [hello, second, third] : [textMessage()],
    library: [],
  }
}

export function compile(message: Message, stride: 44 | 48): Compiled {
  const { mode, speed, blink, border, content } = message
  const motion = { mode, speed, blink, border }
  const { columns: strip, missing } =
    content.kind === 'text' ? textPixels(content.text, content) : { columns: content.frames[0], missing: [] }
  const width = strip.length
  const apply = (pixels: Pixels) => (message.invert ? invert(pixels) : pixels)
  if (mode === 0 || mode === 1) {
    const columns = apply(strip.length ? strip : blank(8))
    return { slot: { ...motion, columns }, frames: [centered(columns)], width, missing, stride }
  }
  const screens =
    content.kind === 'art'
      ? content.frames
      : width <= WIDTH
        ? [centered(strip)]
        : paginate(content.text, content, WIDTH).pages.map(page =>
            centered(textPixels(page.text.trimEnd(), content).columns),
          )
  const frames = screens.map(apply)
  return { slot: { ...motion, columns: filmstrip(frames, stride) }, frames, width, missing, stride }
}
