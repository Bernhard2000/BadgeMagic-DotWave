import { useEffect, useRef, useState } from 'react'
import {
  AlignHorizontalJustifyCenter,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Blend,
  BookmarkPlus,
  BringToFront,
  ChevronLeft,
  ChevronRight,
  Circle,
  Copy,
  Download,
  Eraser,
  Film,
  FlipHorizontal,
  FlipVertical,
  Grid2X2,
  ImagePlus,
  Layers,
  Minus,
  Move,
  PaintBucket,
  Pencil,
  Plus,
  Replace,
  Scan,
  Sparkles,
  Square,
  Stamp,
  Trash2,
  Type,
  type LucideIcon,
} from 'lucide-react'
import { fonts, type FontId } from '../art'
import {
  blank,
  clamp,
  flipY,
  invert,
  translate,
  WIDTH,
  type Brush,
  type Pixels,
  type Tool,
} from '../core/matrix'
import {
  centerInk,
  composite,
  outline,
  pingPong,
  scrollFilm,
  shrinkLoop,
  switchFrame,
  type LayerMode,
} from '../core/compose'
import { animate, animationPresets, type Preset } from '../core/motion'
import { STOCK_COLUMNS } from '../core/reader'
import type { Shelf } from './Library'
import { compile, textMessage, MAX_FRAMES, type Message } from '../core/project'
import { MAX_COLUMNS, PROGRAM_LIMIT, blocks } from '../core/protocol'
import { defaults, textPixels } from '../core/text'
import { Button, Select, Stepper, Toggle, type Notify } from './common'
import { Matrix } from './Matrix'
import type { Editor } from './useEditor'
import './art.css'

export const tools: [Tool, string, LucideIcon, string][] = [
  ['pen', 'Pen', Pencil, 'B'],
  ['erase', 'Eraser', Eraser, 'E'],
  ['line', 'Line', Minus, 'L'],
  ['rect', 'Rectangle', Square, 'R'],
  ['ellipse', 'Ellipse', Circle, 'O'],
  ['fill', 'Fill', PaintBucket, 'F'],
  ['move', 'Move', Move, 'V'],
  ['stamp', 'Stamp', Stamp, 'S'],
]
type ToolsProps = {
  ed: Editor
  color: string
  saveClip: () => void
  exportClip: () => void
  showLibrary: (shelf?: Shelf) => void
  frames: Pixels[]
  update: (frames: Pixels[], index: number) => void
  notify: Notify
  onion: boolean
  toggleOnion: () => void
  pick: (index: number) => void
}

function FrameRail({ ed, frames, color, update, pick, onion, toggleOnion }: ToolsProps) {
  const container = useRef<HTMLDivElement>(null)
  const i = ed.frame
  const multi = frames.length > 1,
    maxed = frames.length >= MAX_FRAMES
  const insert = (p: Pixels) => update([...frames.slice(0, i + 1), p, ...frames.slice(i + 1)], i + 1)
  useEffect(() => {
    const rail = container.current
    if (!rail) return
    const active = rail.children[i] as HTMLElement
    if (!active) return
    const { left, right } = active.getBoundingClientRect(),
      box = rail.getBoundingClientRect()
    if (right > box.right) rail.scrollLeft += right - box.right + 8
    if (left < box.left) rail.scrollLeft -= box.left - left + 8
  }, [i])
  return (
    <div className="frame-tools">
      <div className="row frame-actions">
        <b>
          Frame {i + 1} <span className="count">/ {frames.length}</span>
        </b>
        <span className="spacer" />
        <Button
          icon={ChevronLeft}
          label="Move frame earlier"
          disabled={!i}
          onClick={() => update(switchFrame(frames, i, -1), i - 1)}
        />
        <Button
          icon={ChevronRight}
          label="Move frame later"
          disabled={i === frames.length - 1}
          onClick={() => update(switchFrame(frames, i, 1), i + 1)}
        />
        <Button icon={Copy} label="Duplicate frame" disabled={maxed} onClick={() => insert([...frames[i]])} />
        <Button icon={Plus} label="Blank frame" disabled={maxed} onClick={() => insert(blank())} />
        <Button
          icon={Trash2}
          label="Delete frame"
          disabled={!multi}
          onClick={() =>
            update(
              frames.filter((_, k) => k !== i),
              Math.min(i, frames.length - 2),
            )
          }
        />
        <Button
          icon={Layers}
          label="Onion skin"
          aria-pressed={onion}
          disabled={!multi}
          onClick={toggleOnion}
        />
      </div>
      <div className="rail" ref={container}>
        {frames.map((p, j) => (
          <button
            type="button"
            className="film-frame"
            key={j}
            aria-label={'Frame ' + (j + 1)}
            draggable
            onDragStart={e => e.dataTransfer.setData('text/x-dotwave-frame', String(j))}
            onDragOver={e => {
              if (e.dataTransfer.types.includes('text/x-dotwave-frame')) e.preventDefault()
            }}
            onDrop={e => {
              const raw = e.dataTransfer.getData('text/x-dotwave-frame')
              if (/^\d+$/.test(raw) && Number(raw) < frames.length) {
                e.preventDefault()
                update(switchFrame(frames, Number(raw), j - Number(raw)), j)
              }
            }}
            aria-pressed={i === j}
            onClick={() => pick(j)}
          >
            <Matrix mini pixels={p} name={'Frame ' + (j + 1)} color={color} />
            <small>{String(j + 1).padStart(2, '0')}</small>
          </button>
        ))}
      </div>
    </div>
  )
}
function SaveRow({ saveClip, exportClip, showLibrary, shelf }: ToolsProps & { shelf: Shelf }) {
  return (
    <div className="row art-saves">
      <Button icon={shelf === 'Scenes' ? Film : ImagePlus} onClick={() => showLibrary(shelf)}>
        {shelf}
      </Button>
      <span className="spacer" />
      <Button icon={BookmarkPlus} onClick={saveClip}>
        Save to library
      </Button>
      <Button icon={Download} className="outline" onClick={exportClip}>
        Export
      </Button>
    </div>
  )
}

export function DrawTools(
  props: ToolsProps & { brush: Brush; setBrush: (b: Brush) => void; newDrawing: () => void },
) {
  const { ed, frames, brush, setBrush, update, showLibrary, newDrawing } = props
  const frame = frames[ed.frame]
  const [all, applyAll] = useState(false)
  const patch = (part: Partial<Brush>) => setBrush({ ...brush, ...part })
  const transform = (op: (p: Pixels) => Pixels) =>
    update(
      frames.map((p, i) => (i === ed.frame || all ? op(p) : p)),
      ed.frame,
    )
  const shift = (dx: number, dy: number) => transform(p => translate(p, dx, dy, true))
  const shape = brush.tool === 'rect' || brush.tool === 'ellipse'
  const text = ed.message.content.kind === 'text'
  return (
    <div className="tool-panel">
      <div className="row brush-title">
        <b>Drawing tools</b>
        <span className="spacer" />
        <Button className="small" icon={Plus} onClick={newDrawing} disabled={ed.project.messages.length >= 8}>
          Blank drawing
        </Button>
      </div>
      <div className="brushes">
        {tools.map(([tool, name, I, key]) => (
          <button
            type="button"
            key={tool}
            aria-label={name}
            title={name + ' (' + key + ')'}
            aria-pressed={tool === brush.tool}
            onClick={() => (tool === 'stamp' ? showLibrary() : patch({ tool }))}
          >
            <I size={18} />
            <span>{name}</span>
          </button>
        ))}
      </div>
      <div className="row brush-options">
        {!['move', 'stamp', 'fill'].includes(brush.tool) && (
          <>
            <span>Size</span>
            <Stepper
              label="brush size"
              min={1}
              max={5}
              value={brush.size}
              onChange={size => patch({ size })}
            />
          </>
        )}
        {shape && (
          <Button
            className="small outline"
            aria-pressed={brush.solid}
            onClick={() => patch({ solid: !brush.solid })}
          >
            Solid
          </Button>
        )}
        <span className="spacer" />
        {brush.tool !== 'move' && (
          <>
            <span>Mirror</span>
            <Button
              label="Mirror stroke left to right"
              icon={FlipHorizontal}
              aria-pressed={brush.mirrorX}
              onClick={() => patch({ mirrorX: !brush.mirrorX })}
            />
            <Button
              label="Mirror stroke top to bottom"
              icon={FlipVertical}
              aria-pressed={brush.mirrorY}
              onClick={() => patch({ mirrorY: !brush.mirrorY })}
            />
          </>
        )}
      </div>
      <div className="row transform">
        <Button label="Shift left" icon={ArrowLeft} onClick={() => shift(-1, 0)} />
        <Button label="Shift right" icon={ArrowRight} onClick={() => shift(1, 0)} />
        <Button label="Shift up" icon={ArrowUp} onClick={() => shift(0, -1)} />
        <Button label="Shift down" icon={ArrowDown} onClick={() => shift(0, 1)} />
        <i />
        <Button
          label="Center artwork"
          icon={AlignHorizontalJustifyCenter}
          onClick={() => transform(centerInk)}
        />
        <Button
          label="Flip horizontally"
          icon={FlipHorizontal}
          onClick={() => transform(p => [...p].reverse())}
        />
        <Button label="Flip vertically" icon={FlipVertical} onClick={() => transform(flipY)} />
        <Button label="Outline pixels" icon={Scan} onClick={() => transform(outline)} />
        <Button label="Invert pixels" icon={Blend} onClick={() => transform(invert)} />
        <Button
          label="Clear canvas"
          icon={Trash2}
          disabled={!frame.some(Boolean) && !all}
          onClick={() => transform(() => blank())}
        />
      </div>
      {text ? (
        <p className="hint">
          {ed.project.messages.length === 8
            ? 'All eight slots are full. Drawing will ask before converting your text.'
            : 'Draw on the preview to make a pixel copy. The original text stays editable.'}
        </p>
      ) : (
        frames.length > 1 && (
          <>
            <Toggle label="Apply transforms to every frame" active={all} change={() => applyAll(!all)} />
            <FrameRail {...props} />
          </>
        )
      )}
      <SaveRow {...props} shelf="Clipart" />
    </div>
  )
}
function framePreset(m: Message, current: Pixels, preset: Preset | 'Scroll' | 'Pages') {
  if (preset === 'Pages') return compile({ ...m, mode: 5 }, 44).frames
  if (preset === 'Scroll')
    return scrollFilm(m.content.kind === 'art' ? current : compile({ ...m, mode: 0 }, 44).slot.columns)
  return animate(current, preset)
}
export function FrameTools(props: ToolsProps & { startDrawing: () => void }) {
  const { ed, frames, update, startDrawing, notify } = props
  const [preset, choose] = useState<Preset | 'Scroll' | 'Pages'>('Wave')
  const text = ed.message.content.kind === 'text'
  const exceeds = !text && frames.length > 1 && ed.size > PROGRAM_LIMIT
  const available =
    MAX_COLUMNS - ed.compiled.reduce((n, c, i) => n + (i === ed.active ? 0 : 8 * blocks(c.slot.columns)), 0)
  const reduced = exceeds ? shrinkLoop(frames, ed.message.speed, ed.project.stride, available) : null
  const tooLong = !text && frames.length > 1 && ed.compiled[ed.active].slot.columns.length > STOCK_COLUMNS
  const limit = Math.min(available, STOCK_COLUMNS)
  // Packed loops repeat an odd sequence to end on a byte boundary. If the
  // original fits, hold the last frame once instead of deleting a pose.
  const pad = ed.project.stride === 44 && frames.length % 2 === 1 && (frames.length + 1) * 44 <= limit
  const stock =
    !tooLong || (available <= STOCK_COLUMNS && exceeds)
      ? null
      : pad
        ? { frames: [...frames, frames[frames.length - 1]], speed: ed.message.speed }
        : shrinkLoop(frames, ed.message.speed, ed.project.stride, limit)
  function applyFit(fit: NonNullable<typeof reduced>) {
    ed.patch(
      {
        content: { kind: 'art', frames: fit.frames },
        speed: ed.message.mode === 5 ? fit.speed : ed.message.speed,
      },
      '',
      0,
    )
    notify('Fitted to ' + fit.frames.length + ' frames · Undo restores the original')
  }
  function generate() {
    const next = framePreset(ed.message, frames[ed.frame], preset)
    if (next.length > MAX_FRAMES) {
      notify('Too many frames. Try a shorter message or use Long text.', true)
      return
    }
    update(next, 0)
  }
  return (
    <div className="tool-panel animation">
      <FrameRail {...props} />
      {exceeds && (
        <div className="fit-loop">
          {reduced ? (
            <>
              <span>
                The badge has room for {reduced.frames.length} frames here. Keep an evenly spaced selection or
                send fewer messages.
              </span>
              <Button className="outline small" onClick={() => applyFit(reduced)}>
                Fit to memory
              </Button>
            </>
          ) : (
            <span>Send fewer messages to make room for this loop.</span>
          )}
        </div>
      )}
      {stock && (
        <div className="fit-loop">
          <span>
            Stock build B may cut off this loop.{' '}
            {pad
              ? 'Hold the final frame once to avoid repeating the loop.'
              : 'Keep ' + stock.frames.length + ' evenly spaced frames to fit.'}
          </span>
          <Button className="outline small" onClick={() => applyFit(stock)}>
            Fit for stock
          </Button>
        </div>
      )}
      <div className="row anim-ops">
        <Button icon={Pencil} className="outline small" onClick={startDrawing}>
          Edit frame
        </Button>
        <Button
          icon={Replace}
          disabled={frames.length < 2}
          onClick={() => update([...frames].reverse(), frames.length - 1 - ed.frame)}
        >
          Reverse
        </Button>
        <Button
          icon={ArrowLeftRight}
          disabled={frames.length < 3 || frames.length * 2 - 2 > MAX_FRAMES}
          onClick={() => update(pingPong(frames), 0)}
        >
          Ping-pong
        </Button>
      </div>
      <div className="row preset">
        <Sparkles size={19} />
        <b>Generate</b>
        <Select<Preset | 'Scroll' | 'Pages'>
          value={preset}
          label="Animation preset"
          options={[
            ...animationPresets.map(p => [p, p] as const),
            ['Scroll', 'Full scroll'],
            ...(text ? [['Pages', 'Text pages'] as const] : []),
          ]}
          change={choose}
        />
        <Button className="primary" onClick={generate}>
          {text ? 'Create copy' : 'Apply'}
        </Button>
      </div>
      <p className="hint">
        {text
          ? ed.project.messages.length === 8
            ? 'The badge is full. You’ll be asked before replacing this message.'
            : 'Create an animation in a new slot. The original text stays editable.'
          : 'Generate a new loop from the selected frame. Undo restores the previous loop.'}
      </p>
      <SaveRow {...props} shelf="Scenes" />
    </div>
  )
}

export function TextLayer({ ed, color, done }: { ed: Editor; color: string; done: () => void }) {
  const [word, type] = useState('')
  const [font, choose] = useState<FontId>('mini')
  const [x, setX] = useState(0),
    [y, setY] = useState(0)
  const [mode, setMode] = useState<LayerMode>('add')
  const [all, setAll] = useState(false)
  if (ed.message.content.kind !== 'art') return null
  const frames = ed.message.content.frames
  const { columns, missing } = textPixels(word, { ...defaults, font })
  const compose = (p: Pixels) => composite(p, columns, Math.floor((WIDTH - columns.length) / 2) + x, y, mode)
  const apply = () => {
    ed.patch({
      content: { kind: 'art', frames: frames.map((p, i) => (i === ed.frame || all ? compose(p) : p)) },
    })
    done()
  }
  return (
    <div className="tool-panel overlay-text">
      <div className="field-label">
        <span>Text overlay</span>
        <span className="count">{columns.length} / 44 px</span>
      </div>
      <div className="row">
        <input
          className="field"
          placeholder="Add a caption…"
          aria-label="Caption"
          value={word}
          maxLength={44}
          onChange={e => type(e.target.value)}
        />
        <Select<FontId>
          label="Overlay font"
          value={font}
          change={choose}
          options={fonts.map(f => [f.id, f.name])}
        />
        <Select<LayerMode>
          label="Blend mode"
          value={mode}
          change={setMode}
          options={[
            ['add', 'Light'],
            ['cut', 'Erase'],
            ['toggle', 'XOR'],
            ['replace', 'Replace'],
          ]}
        />
      </div>
      <div className="overlay-preview">
        <Matrix mini pixels={compose(frames[ed.frame])} color={color} name="Caption preview" />
      </div>
      <div className="row placement">
        <span>X</span>
        <Stepper
          label="horizontal position"
          value={x}
          min={-43}
          max={43}
          onChange={n => setX(clamp(n, -43, 43))}
        />
        <span>Y</span>
        <Stepper label="vertical position" value={y} min={-10} max={10} onChange={setY} />
        <Button
          label="Center caption"
          icon={Grid2X2}
          onClick={() => {
            setX(0)
            setY(0)
          }}
        />
      </div>
      {frames.length > 1 && <Toggle label="Apply to every frame" active={all} change={() => setAll(!all)} />}
      {columns.length > WIDTH && <p className="warning">Text outside the preview will be cropped.</p>}
      {!!missing.length && <p className="warning">Replaced by “?” · {missing.join(' ')}</p>}
      <div className="row art-saves">
        <Button
          icon={Type}
          disabled={ed.project.messages.length >= 8}
          onClick={() => ed.add({ ...textMessageForLayer(word, font) })}
        >
          New text slot
        </Button>
        <span className="spacer" />
        <Button icon={BringToFront} className="primary" disabled={!word.trim()} onClick={apply}>
          Apply caption
        </Button>
      </div>
    </div>
  )
}
function textMessageForLayer(word: string, font: FontId) {
  const message = textMessage(word)
  if (message.content.kind === 'text') message.content.font = font
  return message
}
