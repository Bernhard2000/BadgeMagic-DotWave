import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import {
  Blend,
  Camera,
  CheckCircle2,
  Download,
  ImagePlus,
  Plus,
  QrCode,
  RotateCcw,
  ScanLine,
  ScanQrCode,
  Smartphone,
} from 'lucide-react'
import {
  badgeSymbol,
  codeImage,
  codeNames,
  readPanel,
  symbol,
  type CodeKind,
  type Corners,
  type Photo,
} from '../core/codes'
import { scanGrid, scanPhoto } from '../core/scanner'
import { clamp, type Pixels, type Point } from '../core/matrix'
import { openPhoto } from '../core/media'
import { errorText } from '../core/host'
import { Button, Dialog, FileButton, save, Select, Toggle, type Notify } from './common'
import { Matrix } from './Matrix'
import './codes.css'

type Props = {
  camera: boolean
  close: () => void
  add: (name: string, frame: number[]) => void
  notify: Notify
  color: string
  full: boolean
}
type Result = Awaited<ReturnType<typeof scanPhoto>>
type Source = Photo | Pixels

// Decoding can outlive a keystroke or handle movement. Never render a result
// beside an image from a newer edit, even before its debounce timer starts.
function useScan(source?: Source) {
  const [last, setLast] = useState<{ source: Source; result?: Result; error?: string }>()
  useEffect(() => {
    if (!source) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const result = Array.isArray(source) ? await scanGrid(source) : await scanPhoto(source)
        if (!cancelled) setLast({ source, result })
      } catch (e) {
        if (!cancelled) setLast({ source, error: errorText(e) })
      }
    }, 140)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [source])
  return source && last?.source === source ? last : undefined
}

function paint(canvas: HTMLCanvasElement, photo: Photo) {
  canvas.width = photo.width
  canvas.height = photo.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Cannot display images on this device.')
  const image = ctx.createImageData(photo.width, photo.height)
  image.data.set(photo.data)
  ctx.putImageData(image, 0, 0)
}

function Raster({ photo, name }: { photo: Photo; name: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    paint(ref.current!, photo)
  }, [photo])
  return <canvas ref={ref} role="img" aria-label={name} />
}

async function download(photo: Photo, kind: CodeKind, notify: Notify) {
  try {
    const canvas = document.createElement('canvas')
    paint(canvas, photo)
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('Could not create the PNG.')
    await save('dotwave-' + kind + '.png', blob, notify)
  } catch (e) {
    notify(errorText(e), true)
  }
}

const options = Object.entries(codeNames) as [CodeKind, string][]
const formats: Record<string, CodeKind> = {
  RMQRCode: 'rect',
  QRCode: 'qr',
  MicroQRCode: 'micro',
  DataMatrix: 'matrix',
}
const hints: Record<CodeKind, string> = {
  rect: 'Short text or a compact URL. Capacity depends on the characters.',
  micro: 'Enter 1 to 5 digits. Leading zeros are preserved.',
  matrix: 'Short IDs or text in an 18 × 8 or 32 × 8 symbol.',
  qr: 'For a phone screen or PNG. Even the smallest standard QR needs 21 rows.',
}

function make(kind: CodeKind, text: string) {
  try {
    const grid = symbol(kind, text)
    return { grid, photo: codeImage(grid) }
  } catch (e) {
    return { error: errorText(e) }
  }
}

function Maker({
  kind,
  setKind,
  text,
  setText,
  light,
  setLight,
  color,
  full,
  add,
  notify,
}: Omit<Props, 'close' | 'camera'> & {
  kind: CodeKind
  setKind: (value: CodeKind) => void
  text: string
  setText: (value: string) => void
  light: boolean
  setLight: (value: boolean) => void
}) {
  const { grid, photo, error } = useMemo(() => make(kind, text), [kind, text])
  const frame = useMemo(
    () => (grid && kind !== 'qr' ? badgeSymbol(grid, light) : undefined),
    [grid, kind, light],
  )
  const verification = useScan(frame ?? photo)
  const verified = verification?.result?.text === text
  const mismatch = !!verification?.result && !verified
  const companion = kind === 'qr'
  return (
    <>
      <section className="code-maker">
        <div className="code-settings">
          <div>
            <div className="field-label">Format</div>
            <Select label="Code format" options={options} value={kind} change={setKind} />
          </div>
          <div>
            <div className="field-label">
              <label htmlFor="code-text">Content</label>
              <span className="count">
                {Array.from(text).length} {kind === 'micro' ? '/ 5' : 'characters'}
              </span>
            </div>
            <textarea
              id="code-text"
              className="field"
              rows={2}
              placeholder="Text or URL"
              inputMode={kind === 'micro' ? 'numeric' : 'text'}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              aria-invalid={!!error}
              aria-describedby="code-hint"
              value={text}
              onChange={e => setText(e.target.value)}
            />
            <p id="code-hint" className={error ? 'warning' : ''} aria-live="polite">
              {error || hints[kind]}
            </p>
          </div>
          {!companion && (
            <Toggle label="Light background" icon={Blend} active={light} change={() => setLight(!light)} />
          )}
          {companion ? (
            <div className="code-note">
              <Smartphone size={17} />
              Companion screen only
            </div>
          ) : (
            <p>
              Test the physical badge with your reader. LED gaps, glare and limited margins can prevent a
              scan.
            </p>
          )}
          {full && !companion && (
            <p className="warning">All eight message slots are in use. Remove a message to add this code.</p>
          )}
        </div>
        <div className="code-output">
          {grid && photo ? (
            <>
              <div className="code-proof">
                <Raster photo={photo} name={codeNames[kind] + ' with quiet margins'} />
              </div>
              <div className="code-spec">
                {grid.version || codeNames[kind]} · {grid.width} × {grid.height}
              </div>
              {frame && (
                <div className="code-board">
                  <Matrix pixels={frame} color={color} name="LED code preview" />
                </div>
              )}
              <div
                className={'code-status' + (verified ? ' verified' : verification ? ' warning' : '')}
                role="status"
              >
                {verified ? (
                  <>
                    <CheckCircle2 size={16} />
                    Digital scan matches
                  </>
                ) : !verification ? (
                  'Checking digital scan…'
                ) : mismatch ? (
                  'Decoded content differs. Change the text or format.'
                ) : (
                  verification.error || 'Could not verify the digital scan. Try another format.'
                )}
              </div>
            </>
          ) : (
            <div className="code-placeholder">
              <QrCode aria-hidden size={48} />
              Preview unavailable
            </div>
          )}
        </div>
      </section>
      <footer>
        <Button
          icon={Download}
          className={companion ? 'primary' : 'outline'}
          disabled={!photo || !verification || mismatch}
          onClick={() => photo && download(photo, kind, notify)}
        >
          Save PNG
        </Button>
        {!companion && (
          <Button
            icon={Plus}
            className="primary"
            disabled={!frame || full || !verified}
            onClick={() => frame && add(codeNames[kind], frame)}
          >
            Add message
          </Button>
        )}
      </footer>
    </>
  )
}

const corners = ['Top left', 'Top right', 'Bottom right', 'Bottom left']
function initial(photo: Photo, entire = false): Corners {
  const { width, height } = photo
  const span = Math.min(width, 4 * height) * (Math.abs(width / height - 4) < 0.05 ? 1 : 0.86)
  const x = entire ? 0 : (width - span) / 2
  const y = entire ? 0 : (height - span / 4) / 2
  return [
    { x, y },
    { x: width - x, y },
    { x: width - x, y: height - y },
    { x, y: height - y },
  ]
}

function sample(photo: Photo, points: Corners, threshold?: number) {
  try {
    // All four turns must be clockwise in screen coordinates. A folded quad
    // would otherwise produce a singular or mirrored sampling transform.
    for (const [i, a] of points.entries()) {
      const b = points[(i + 1) % 4],
        c = points[(i + 2) % 4]
      if ((b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x) < 1)
        throw new Error('Keep the four corners in clockwise order without crossing edges.')
    }
    return readPanel(photo, points, threshold)
  } catch (e) {
    return { error: errorText(e) }
  }
}

function Outline({
  photo,
  points,
  change,
}: {
  photo: Photo
  points?: Corners
  change: (value: Corners) => void
}) {
  const plane = useRef<HTMLDivElement>(null)
  const offset = useRef({ x: 0, y: 0 })
  const { width, height } = photo
  function move(i: number, x: number, y: number) {
    if (!points) return
    const next: Corners = [...points]
    next[i] = { x: clamp(x, 0, width), y: clamp(y, 0, height) }
    change(next)
  }
  function drag(e: PointerEvent<HTMLButtonElement>, i: number) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const r = plane.current!.getBoundingClientRect()
    move(
      i,
      ((e.clientX - r.left - offset.current.x) * width) / r.width,
      ((e.clientY - r.top - offset.current.y) * height) / r.height,
    )
  }
  function nudge(e: KeyboardEvent, i: number, p: Point) {
    const dirs: Record<string, number[]> = {
      ArrowLeft: [-1, 0],
      ArrowUp: [0, -1],
      ArrowRight: [1, 0],
      ArrowDown: [0, 1],
    }
    const d = dirs[e.key]
    if (!d) return
    e.preventDefault()
    e.stopPropagation()
    const step = e.shiftKey ? 10 : 1
    move(i, p.x + d[0] * step, p.y + d[1] * step)
  }
  return (
    <div className="code-photo">
      <div ref={plane} style={{ maxWidth: (42 * width) / height + 'vh' }}>
        <Raster photo={photo} name="Photo to scan" />
        {points && (
          <>
            <svg viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
              <polygon
                points={points.map(p => p.x + ',' + p.y).join(' ')}
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {points.map((p, i) => (
              <button
                key={i}
                type="button"
                className="code-handle"
                aria-describedby="code-drag"
                aria-label={`${corners[i]} corner, ${Math.round(p.x)}, ${Math.round(p.y)}`}
                style={{ left: (p.x / width) * 100 + '%', top: (p.y / height) * 100 + '%' }}
                onPointerDown={e => {
                  if (!e.isPrimary || e.button !== 0) return
                  const r = e.currentTarget.getBoundingClientRect()
                  offset.current = {
                    x: e.clientX - r.left - r.width / 2,
                    y: e.clientY - r.top - r.height / 2,
                  }
                  e.currentTarget.setPointerCapture(e.pointerId)
                }}
                onPointerMove={e => drag(e, i)}
                onKeyDown={e => nudge(e, i, p)}
              />
            ))}
          </>
        )}
      </div>
    </div>
  )
}

function Reader({
  color,
  reuse,
  camera,
}: {
  color: string
  reuse: (result: Result) => void
  camera: boolean
}) {
  const [photo, setPhoto] = useState<ImageData>()
  const [points, setPoints] = useState<Corners>()
  const [threshold, setThreshold] = useState<number>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const serial = useRef(0)
  async function load(file: File) {
    const request = ++serial.current
    setLoading(true)
    setPhoto(undefined)
    setPoints(undefined)
    setError('')
    setThreshold(undefined)
    try {
      const image = await openPhoto(file)
      if (request === serial.current) setPhoto(image)
    } catch (e) {
      if (request === serial.current) setError(errorText(e))
    } finally {
      if (request === serial.current) setLoading(false)
    }
  }
  const sampled = useMemo(
    () => (photo && points ? sample(photo, points, threshold) : undefined),
    [photo, points, threshold],
  )
  const panel = sampled && 'pixels' in sampled ? sampled : undefined
  const scan = useScan(points ? panel?.pixels : photo)
  const value = threshold ?? panel?.threshold ?? 128
  const result = scan?.result
  return (
    <>
      <section className="code-reader">
        {!photo ? (
          <div className="code-welcome">
            <ScanQrCode size={44} strokeWidth={1.4} aria-hidden />
            <strong>{loading ? 'Opening photo…' : 'Read a code from a photo'}</strong>
            <p>Choose an image of a badge or a code. The photo stays on this device.</p>
            {camera && (
              <FileButton
                label="Take photo"
                icon={Camera}
                accept="image/*"
                open={load}
                camera
                className="primary"
              >
                Take photo
              </FileButton>
            )}
            <FileButton
              label="Choose photo"
              icon={ImagePlus}
              accept="image/*"
              open={load}
              className={camera ? 'outline' : 'primary'}
            >
              Choose photo
            </FileButton>
            {error && (
              <p role="alert" className="warning">
                {error}
              </p>
            )}
          </div>
        ) : (
          <>
            <Outline photo={photo} points={points} change={setPoints} />
            <div className="code-row">
              <Toggle
                label="Calibrate LED badge"
                icon={ScanLine}
                active={!!points}
                change={() => setPoints(points ? undefined : initial(photo))}
              />
              {points && (
                <>
                  <Button
                    icon={RotateCcw}
                    className="outline small"
                    onClick={() => {
                      setPoints(initial(photo))
                      setThreshold(undefined)
                    }}
                  >
                    Reset
                  </Button>
                  <Button className="outline small" onClick={() => setPoints(initial(photo, true))}>
                    Full image
                  </Button>
                </>
              )}
            </div>
            {points && (
              <>
                <p id="code-drag">
                  Drag the handles to the outer edges of the entire 44 × 11 LED panel. Arrow keys move one
                  pixel, Shift moves ten.
                </p>
                <div className="code-adjust">
                  {panel && (
                    <div className="code-board">
                      <Matrix pixels={panel.pixels} color={color} name="Sampled LEDs" mini />
                    </div>
                  )}
                  <div className="code-exposure">
                    <label htmlFor="exposure">
                      Light threshold <span>{value}</span>
                    </label>
                    <Button
                      className="small"
                      aria-pressed={threshold === undefined}
                      onClick={() => setThreshold(undefined)}
                    >
                      Auto
                    </Button>
                    <input
                      id="exposure"
                      type="range"
                      min={1}
                      max={254}
                      value={value}
                      onChange={e => setThreshold(Number(e.target.value))}
                    />
                  </div>
                </div>
              </>
            )}
            <div role="status" className="code-response">
              {result ? (
                <>
                  <div className="code-status verified">
                    <CheckCircle2 size={16} />
                    Decoded · {codeNames[formats[result.format] || 'qr']}
                  </div>
                  <textarea
                    className="field"
                    aria-label="Decoded text"
                    readOnly
                    rows={2}
                    value={result.text}
                    onFocus={e => e.currentTarget.select()}
                  />
                </>
              ) : (
                (sampled && 'error' in sampled && sampled.error) ||
                scan?.error ||
                (!scan
                  ? 'Reading code…'
                  : points
                    ? 'No code found. Check the corners and adjust the threshold.'
                    : 'No code found. For a photo of a badge, try LED calibration.')
              )}
            </div>
          </>
        )}
      </section>
      <footer>
        {photo && camera && (
          <FileButton
            label="Retake photo"
            icon={Camera}
            accept="image/*"
            open={load}
            camera
            className="outline"
          />
        )}
        {photo && (
          <FileButton label="Change photo" icon={ImagePlus} accept="image/*" open={load} className="outline">
            Change photo
          </FileButton>
        )}
        {result && (
          <Button className="primary" icon={QrCode} onClick={() => reuse(result)}>
            Use text
          </Button>
        )}
      </footer>
    </>
  )
}

export function Codes({ close, camera, ...props }: Props) {
  const [reader, setReader] = useState(false)
  const [kind, setKind] = useState<CodeKind>('rect')
  const [text, setText] = useState('HELLO')
  const [light, setLight] = useState(false)
  function reuse(result: Result) {
    setText(result.text)
    setKind(formats[result.format] || 'qr')
    setReader(false)
  }
  const tabs = (
    <div role="group" aria-label="Code tools" className="code-tabs">
      <Button icon={QrCode} aria-pressed={!reader} onClick={() => setReader(false)}>
        Create
      </Button>
      <Button icon={ScanLine} aria-pressed={reader} onClick={() => setReader(true)}>
        Read photo
      </Button>
    </div>
  )
  return (
    <Dialog wide close={close} title="QR codes" icon={QrCode} className="codes">
      {tabs}
      {reader ? (
        <Reader color={props.color} reuse={reuse} camera={camera} />
      ) : (
        <Maker
          {...props}
          kind={kind}
          text={text}
          setKind={setKind}
          setText={setText}
          light={light}
          setLight={setLight}
        />
      )}
    </Dialog>
  )
}
