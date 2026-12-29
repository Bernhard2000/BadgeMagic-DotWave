import { useEffect, useId, useMemo, useState, type CSSProperties } from 'react'
import {
  Blend,
  Check,
  ChevronDown,
  Download,
  FileImage,
  FileJson,
  Film,
  GalleryHorizontal,
  Grid2X2,
  Image,
  Layers,
  Library,
  Pause,
  PenTool,
  Play,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react'
import { cleanName, pack } from '../core/files'
import { errorText } from '../core/host'
import { blank, HEIGHT, WIDTH, type Pixels } from '../core/matrix'
import { exportArt, type ImageSettings, type MediaSource } from '../core/media'
import { uid, type Clip } from '../core/project'
import { animationMs } from '../core/motion'
import { Button, Dialog, save, Select, Toggle, type Notify } from './common'
import { Matrix } from './Matrix'
import './media.css'

const progress = (value: number, min: number, max: number) =>
  ({ '--progress': (100 * (value - min)) / (max - min) + '%' }) as CSSProperties

function ArtPreview({
  frames,
  color,
  speed,
  name,
  detail,
  stride,
}: {
  frames: Pixels[]
  color: string
  speed: number
  name: string
  detail: string
  stride: 44 | 48
}) {
  const [index, seek] = useState(0)
  const [playing, play] = useState(false)
  const count = frames.length
  const at = Math.min(index, count - 1)
  useEffect(() => {
    seek(0)
    play(false)
  }, [count])
  useEffect(() => {
    if (!playing || count <= 1) return
    const id = window.setInterval(() => seek(n => (n + 1) % count), animationMs(speed, stride))
    return () => clearInterval(id)
  }, [count, speed, playing, stride])
  return (
    <div className="media-preview">
      <div className="media-preview-meta">
        <span>{detail}</span>
        <span>44 × 11 LEDs</span>
      </div>
      <div className="media-display">
        <Matrix
          pixels={frames[at] ?? blank()}
          color={color}
          name={(name.trim() || 'Image') + (count > 1 ? `, frame ${at + 1} of ${count}` : ' preview')}
        />
      </div>
      {count > 1 && (
        <div className="media-transport">
          <Button
            label={playing ? 'Pause animation' : 'Play animation'}
            icon={playing ? Pause : Play}
            onClick={() => play(!playing)}
          />
          <input
            type="range"
            min={0}
            max={count - 1}
            value={at}
            aria-label="Preview frame"
            aria-valuetext={`Frame ${at + 1} of ${count}`}
            style={progress(at, 0, count - 1)}
            onChange={e => {
              play(false)
              seek(e.currentTarget.valueAsNumber)
            }}
          />
          <span>
            {at + 1} / {count}
          </span>
        </div>
      )}
    </div>
  )
}

function Range({
  label,
  value,
  min,
  max,
  step = 1,
  display = String(value),
  change,
  disabled,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  display?: string
  change: (n: number) => void
  disabled?: boolean
}) {
  return (
    <label className="media-range" data-disabled={disabled}>
      <span className="field-label">
        {label}
        <span>{display}</span>
      </span>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={display}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={e => change(e.currentTarget.valueAsNumber)}
        style={progress(value, min, max)}
      />
    </label>
  )
}

const fitOptions = [
  ['contain', 'Contain'],
  ['cover', 'Cover'],
  ['stretch', 'Stretch'],
] as const

export function ImageImport({
  source,
  name,
  close,
  add,
  color,
  stride,
}: {
  source: MediaSource
  name: string
  close: () => void
  add: (clip: Clip, speed: number) => void
  color: string
  stride: 44 | 48
}) {
  const [title, rename] = useState(name.slice(0, 80) || 'Imported image')
  const [settings, set] = useState(source.suggested)
  const update = (patch: Partial<ImageSettings>) => set(prev => ({ ...prev, ...patch }))
  const { fit, layout, threshold, zoom, panX, panY } = settings
  const { frames, error } = useMemo(() => {
    try {
      return { frames: source.render(settings), error: '' }
    } catch (e) {
      return { frames: [], error: errorText(e) }
    }
  }, [source, settings])
  const strip = (stride: number) => source.height === HEIGHT && source.width % stride === 0
  const aspect = layout === 'single' ? source.width / source.height : WIDTH / HEIGHT
  const scale = fit === 'cover' ? Math.max(WIDTH / aspect, HEIGHT) : Math.min(WIDTH / aspect, HEIGHT)
  const pan = (n: number) => Math.round(n * 100) + '%'
  const valid = title.trim().length > 0 && frames.length > 0
  const formId = useId()
  return (
    <Dialog wide title="Import image" icon={FileImage} close={close} className="media-dialog">
      <section>
        <div className="media-summary">
          <ArtPreview
            frames={frames}
            color={color}
            speed={source.speed}
            name={title}
            stride={stride}
            detail={`Source · ${source.width} × ${source.height} px`}
          />
          <label className="media-name">
            <span className="field-label">Name</span>
            <input
              className="field"
              form={formId}
              required
              maxLength={80}
              value={title}
              onChange={e => rename(e.target.value)}
            />
          </label>
        </div>
        <form
          className="media-controls"
          id={formId}
          onSubmit={e => {
            e.preventDefault()
            if (valid) add({ id: uid(), name: title.trim(), frames }, source.speed)
          }}
        >
          <div>
            <span className="field-label">Frame layout</span>
            <div className="select">
              <select
                aria-label="Frame layout"
                value={layout}
                onChange={e => update({ layout: e.target.value as ImageSettings['layout'] })}
              >
                <option value="single">Full image</option>
                <option value="strip44" disabled={!strip(44)}>
                  44 px strip
                </option>
                <option value="strip48" disabled={!strip(48)}>
                  48 px strip
                </option>
              </select>
              <ChevronDown size={16} aria-hidden="true" />
            </div>
          </div>
          <div>
            <span className="field-label">Fit</span>
            <Select label="Fit" value={fit} options={fitOptions} change={fit => update({ fit })} />
          </div>
          <Range
            label="Threshold"
            min={1}
            max={254}
            value={threshold}
            change={threshold => update({ threshold })}
          />
          <Range
            label="Zoom"
            min={1}
            max={4}
            step={0.05}
            value={zoom}
            display={zoom.toFixed(2) + '×'}
            change={zoom => update({ zoom })}
          />
          <Range
            label="Pan X"
            min={-1}
            max={1}
            step={0.01}
            value={panX}
            display={pan(panX)}
            disabled={Math.abs((fit === 'stretch' ? WIDTH : scale * aspect) * zoom - WIDTH) < 0.001}
            change={panX => update({ panX })}
          />
          <Range
            label="Pan Y"
            min={-1}
            max={1}
            step={0.01}
            value={panY}
            display={pan(panY)}
            disabled={Math.abs((fit === 'stretch' ? HEIGHT : scale) * zoom - HEIGHT) < 0.001}
            change={panY => update({ panY })}
          />
          <Toggle
            label="Invert"
            icon={Blend}
            active={settings.invert}
            change={() => update({ invert: !settings.invert })}
          />
          <Toggle
            label="Dither"
            icon={Grid2X2}
            active={settings.dither}
            change={() => update({ dither: !settings.dither })}
          />
        </form>
        {error ? (
          <p className="warning" role="alert">
            {error}
          </p>
        ) : (
          !frames.some(frame => frame.some(Boolean)) && (
            <p className="warning" role="status">
              No LEDs are lit. Lower the threshold or try Invert.
            </p>
          )
        )}
      </section>
      <footer>
        <Button icon={RotateCcw} label="Reset image settings" onClick={() => set(source.suggested)} />
        <span className="spacer" />
        <Button onClick={close}>Cancel</Button>
        <Button icon={Library} className="primary" type="submit" form={formId} disabled={!valid}>
          Save to library
        </Button>
      </footer>
    </Dialog>
  )
}

type Kind = Parameters<typeof exportArt>[1] | 'pack'
const formats: {
  id: Kind
  title: string
  suffix: string
  icon: LucideIcon
  hint: string
  first?: boolean
}[] = [
  {
    id: 'pack',
    title: 'Dotwave clip',
    suffix: '.dotwave-art.json',
    icon: Layers,
    hint: 'Keep the name and every frame for editing.',
  },
  { id: 'png', title: 'PNG image', suffix: '.png', icon: Image, hint: '44 × 11 px', first: true },
  { id: 'gif', title: 'GIF', suffix: '.gif', icon: Film, hint: 'At badge speed' },
  {
    id: 'strip44',
    title: '44 px strip',
    suffix: '-44.png',
    icon: GalleryHorizontal,
    hint: 'PNG without gaps',
  },
  {
    id: 'strip48',
    title: '48 px strip',
    suffix: '-48.png',
    icon: GalleryHorizontal,
    hint: 'PNG with 4 px gaps',
  },
  { id: 'svg', title: 'SVG', suffix: '.svg', icon: PenTool, hint: 'Scalable artwork', first: true },
  { id: 'json', title: 'Badge Magic', suffix: '.json', icon: FileJson, hint: 'JSON pixel grid', first: true },
]

export function ArtExport({
  clip,
  speed,
  close,
  notify,
  color,
  stride,
}: {
  clip: Clip
  speed: number
  close: () => void
  notify: Notify
  color: string
  stride: 44 | 48
}) {
  const [kind, select] = useState<Kind>(clip.frames.length > 1 ? 'gif' : 'png')
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const current = formats.find(option => option.id === kind)!
  const filename = cleanName(clip.name) + current.suffix
  const count = clip.frames.length
  const detail =
    count > 1 && current.first ? 'First frame only' : count > 1 ? `All ${count} frames` : '1 frame'
  async function download() {
    setBusy(true)
    fail('')
    try {
      const { id, name, frames } = clip
      const file =
        kind === 'pack' ? pack([{ id, name, frames, speed }]) : exportArt(frames, kind, speed, stride)
      await save(filename, file, (message, isError) => {
        if (isError) fail(message)
        else {
          close()
          notify(message)
        }
      })
    } catch (e) {
      fail(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog wide title="Export artwork" icon={Download} close={close} className="media-dialog" locked={busy}>
      <section>
        <div className="media-summary">
          <ArtPreview
            frames={current.first ? clip.frames.slice(0, 1) : clip.frames}
            color={color}
            stride={stride}
            speed={speed}
            name={clip.name}
            detail={detail}
          />
          <div className="media-filename" title={filename}>
            {filename}
          </div>
        </div>
        <fieldset className="media-formats" disabled={busy}>
          <legend className="field-label">File format</legend>
          {formats.map(({ id, title, icon: Icon, hint }) => (
            <label key={id} className={'media-format' + (kind === id ? ' selected' : '')}>
              <input
                type="radio"
                name="format"
                value={id}
                checked={kind === id}
                onChange={() => {
                  select(id)
                  fail('')
                }}
                aria-label={title}
              />
              <Icon size={20} aria-hidden="true" />
              <span>
                <b>{title}</b>
                <small>{hint}</small>
              </span>
              {kind === id && <Check size={16} aria-hidden="true" />}
            </label>
          ))}
        </fieldset>
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
      </section>
      <footer>
        <Button onClick={close} disabled={busy}>
          Cancel
        </Button>
        <Button className="primary" icon={Download} disabled={busy} onClick={download}>
          {busy ? 'Saving…' : 'Export'}
        </Button>
      </footer>
    </Dialog>
  )
}
