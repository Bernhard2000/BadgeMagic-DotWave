import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react'
import { Check, Maximize, Minimize, Pause, Play, RotateCcw, Sun, ZoomIn, ZoomOut } from 'lucide-react'
import { blank, clamp, draw, HEIGHT, type Brush, type Pixels, type Point } from '../core/matrix'
import { playback, period } from '../core/motion'
import { duration } from '../core/text'
import { label, type Compiled, type Project } from '../core/project'
import { Button, Select, useBack } from './common'
import type { Editor } from './useEditor'

export const colors = {
  Amber: '#ff8138',
  Red: '#ff4741',
  Green: '#baff67',
  Aqua: '#42e7ec',
  Blue: '#669dff',
  Pink: '#ff64ac',
  White: '#fff4e5',
}
export type Hue = keyof typeof colors

function dot(c: CanvasRenderingContext2D, x: number, y: number, r: number) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fill()
}
export function Matrix({
  pixels,
  color = colors.Amber,
  name,
  mini = false,
  ghost,
  brush,
  onEdit,
  brightness = 100,
}: {
  pixels: Pixels
  color?: string
  name: string
  mini?: boolean
  ghost?: Pixels
  brush?: Brush
  onEdit?: (f: Pixels) => void
  brightness?: number
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [cursor, setCursor] = useState<Point | null>(null)
  const [draft, setDraft] = useState<Pixels | null>(null)
  const stroke = useRef<{
    id: number
    start: Point
    last: Point
    original: Pixels
    live: Pixels
    brush: Brush
  } | null>(null)
  const columns = draft ?? pixels
  const w = columns.length,
    scale = mini ? 8 : 40
  const editable = !!(brush && onEdit)
  // The Android WebView can display the editor before passive effects run.
  // Commit the pixels with the canvas to avoid a blank first paint.
  useLayoutEffect(() => {
    const c = ref.current!.getContext('2d')!
    c.setTransform(scale, 0, 0, scale, 0, 0)
    c.clearRect(0, 0, w, HEIGHT)
    c.fillStyle = mini ? '#232529' : '#27282a'
    for (let x = 0; x < w; x++)
      for (let y = 0; y < HEIGHT; y++) {
        if (!(columns[x] & (1 << y))) dot(c, x + 0.5, y + 0.5, mini ? 0.33 : 0.354)
      }
    if (!mini) {
      // Paint the aura separately so adjacent LEDs can illuminate the gaps.
      c.globalCompositeOperation = 'lighter'
      c.globalAlpha = 0.47 + brightness / 200
      const spread = c.createRadialGradient(0, 0, 0, 0, 0, 1.35)
      spread.addColorStop(0, color + 'c0')
      spread.addColorStop(0.28, color + '56')
      spread.addColorStop(0.56, color + '1c')
      spread.addColorStop(1, color + '00')
      c.fillStyle = spread
      for (let x = 0; x < w; x++)
        for (let y = 0; y < HEIGHT; y++)
          if (columns[x] & (1 << y)) {
            c.setTransform(scale, 0, 0, scale, (x + 0.5) * scale, (y + 0.5) * scale)
            c.fillRect(-1.35, -1.35, 2.7, 2.7)
          }
      c.globalCompositeOperation = 'source-over'
      c.setTransform(scale, 0, 0, scale, 0, 0)
      c.globalAlpha = 0.55 + 0.0045 * brightness
    }
    c.fillStyle = color
    for (let x = 0; x < w; x++)
      for (let y = 0; y < HEIGHT; y++)
        if (columns[x] & (1 << y)) {
          dot(c, x + 0.5, y + 0.5, mini ? 0.405 : 0.383)
        }
    c.globalAlpha = 1
    if (!mini) {
      c.fillStyle = '#ffefcf31'
      for (let x = 0; x < w; x++)
        for (let y = 0; y < HEIGHT; y++) if (columns[x] & (1 << y)) dot(c, x + 0.5, y + 0.48, 0.294)
      if (ghost) {
        c.fillStyle = '#809aff55'
        for (let x = 0; x < w; x++)
          for (let y = 0; y < HEIGHT; y++)
            if (ghost[x] & (1 << y) && !(columns[x] & (1 << y))) dot(c, x + 0.5, y + 0.5, 0.33)
      }
      if (editable && cursor) {
        c.lineWidth = 0.09
        c.strokeStyle = '#e2ffbc'
        c.strokeRect(cursor.x + 0.04, cursor.y + 0.04, 0.92, 0.92)
        if (brush?.tool === 'stamp' && brush.stamp) {
          const preview = draw(blank(), cursor, cursor, brush)
          c.fillStyle = '#c1f86a88'
          for (let x = 0; x < w; x++)
            for (let y = 0; y < HEIGHT; y++) if (preview[x] & (1 << y)) dot(c, x + 0.5, y + 0.5, 0.34)
        }
      }
    }
  }, [columns, ghost, color, w, scale, editable, cursor, brush, mini, brightness])

  function locate(e: PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    return {
      x: clamp(Math.floor(((e.clientX - rect.left) * w) / rect.width), 0, w - 1),
      y: clamp(Math.floor(((e.clientY - rect.top) * HEIGHT) / rect.height), 0, HEIGHT - 1),
    }
  }
  function change(e: PointerEvent<HTMLCanvasElement>) {
    if (!editable) return
    const to = locate(e)
    setCursor(to)
    const s = stroke.current
    if (!s || s.id !== e.pointerId) return
    const free = ['pen', 'erase'].includes(s.brush.tool)
    s.live = draw(free ? s.live : s.original, free ? s.last : s.start, to, s.brush)
    s.last = to
    setDraft(s.live)
  }
  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (!brush || !editable || stroke.current || !e.isPrimary || (e.button !== 0 && e.button !== 2)) return
    e.preventDefault()
    const p = locate(e)
    e.currentTarget.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    stroke.current = {
      id: e.pointerId,
      start: p,
      last: p,
      original: pixels,
      live: pixels,
      brush: { ...brush, erase: e.button === 2 },
    }
    change(e)
  }
  function end(e: PointerEvent<HTMLCanvasElement>) {
    if (stroke.current?.id !== e.pointerId) return
    if (e.type === 'pointerup') {
      change(e)
      if (stroke.current.live.some((p, x) => p !== pixels[x])) onEdit?.(stroke.current.live)
    }
    setDraft(null)
    stroke.current = null
    if (e.pointerType !== 'mouse') setCursor(null)
  }
  function key(e: KeyboardEvent) {
    if (!editable) return
    const p = cursor ?? { x: 0, y: 0 }
    const dir: Record<string, number[]> = {
      ArrowDown: [0, 1],
      ArrowLeft: [-1, 0],
      ArrowUp: [0, -1],
      ArrowRight: [1, 0],
    }
    const delta = dir[e.key]
    if (delta) setCursor({ x: clamp(p.x + delta[0], 0, w - 1), y: clamp(p.y + delta[1], 0, HEIGHT - 1) })
    else if (e.key === ' ' || e.key === 'Enter') {
      const out = [...pixels]
      out[p.x] ^= 1 << p.y
      onEdit?.(out)
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <canvas
      className={'matrix' + (editable ? ' editable' : '')}
      width={w * scale}
      height={HEIGHT * scale}
      role={editable ? 'application' : 'img'}
      aria-label={name + (editable ? '. Arrow keys move, Space toggles a pixel.' : '')}
      ref={ref}
      tabIndex={editable ? 0 : undefined}
      onPointerDown={start}
      onPointerMove={change}
      onPointerUp={end}
      onLostPointerCapture={end}
      onPointerCancel={end}
      onPointerLeave={() => setCursor(null)}
      onContextMenu={e => e.preventDefault()}
      onBlur={() => setCursor(null)}
      onKeyDown={key}
      onFocus={() => editable && setCursor({ x: 0, y: 0 })}
    />
  )
}

export function usePlayback(c: Compiled, selectedFrame: number) {
  const [ms, setMs] = useState<number | null>(null)
  const [running, setRunning] = useState(false)
  const total = period(c)
  // Keep the timeline on the selected frame when leaving the player to draw.
  // A null playhead still distinguishes the editable canvas from a paused effect.
  const position = ms ?? Math.floor((total * selectedFrame) / c.frames.length)
  const time = useRef(0)
  const seek = (t: number | null) => {
    time.current = t ?? 0
    setMs(t)
  }
  const play = (enabled: boolean, restart = false) => {
    if (enabled && (restart || ms === null)) seek(restart ? 0 : position)
    setRunning(enabled)
  }
  useEffect(() => {
    setRunning(false)
    seek(null)
  }, [c])
  useEffect(() => {
    if (!running) return
    let token: number,
      last = performance.now()
    const tick = (now: number) => {
      if (now - last > 24) {
        time.current = (time.current + now - last) % total
        setMs(time.current)
        last = now
      }
      token = requestAnimationFrame(tick)
    }
    token = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(token)
  }, [running, total])
  return { ms, position, running, play, seek, total }
}
export function Timeline({ player }: { player: ReturnType<typeof usePlayback> }) {
  const { position, running, play, seek, total } = player
  return (
    <div className="timeline">
      <Button label="Restart preview" icon={RotateCcw} onClick={() => play(true, true)} />
      <Button
        className="play"
        label={running ? 'Pause preview' : 'Play preview'}
        icon={running ? Pause : Play}
        onClick={() => play(!running)}
      />
      <input
        type="range"
        min={0}
        max={Math.max(1, total - 1)}
        value={position}
        aria-label="Playback position"
        style={{ '--progress': (100 * position) / total + '%' } as React.CSSProperties}
        onChange={e => {
          play(false)
          seek(Number(e.target.value))
        }}
      />
      <span className="clock">
        {duration(position, true)}
        <span> / {duration(total, true)}</span>
      </span>
    </div>
  )
}

export function Preview({
  ed,
  hue,
  setHue,
  brush,
  onEdit,
  ghost,
  expanded,
  setExpanded,
  player,
}: {
  ed: Editor
  hue: Hue
  setHue: (h: Hue) => void
  brush?: Brush
  onEdit: (p: Pixels) => void
  ghost?: Pixels
  expanded: boolean
  setExpanded: (show: boolean) => void
  player: ReturnType<typeof usePlayback>
}) {
  const { project, message, frame, compiled, active, edit } = ed
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState(0)
  const scroller = useRef<HTMLDivElement>(null)
  const [palette, setPalette] = useState(false)
  const c = compiled[active]
  const { ms, running, play, seek } = player
  const editing = !!brush && !running && ms === null
  const data =
    ms === null && (editing || (message.content.kind === 'art' && c.frames.length > 1))
      ? editing && message.content.kind === 'art'
        ? message.content.frames[frame]
        : (c.frames[frame] ?? c.frames[0])
      : playback(c, ms)
  const color = colors[hue]
  useEffect(() => {
    if (!brush) {
      setZoom(1)
    }
  }, [brush])
  useBack(palette, () => setPalette(false))
  useEffect(() => {
    if (!palette) return
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setPalette(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [palette])
  function pan(percent: number) {
    const el = scroller.current
    if (el) el.scrollLeft = ((el.scrollWidth - el.clientWidth) * percent) / 100
    setOffset(percent)
  }
  useEffect(() => {
    pan(zoom === 1 ? 0 : 50)
  }, [zoom])
  return (
    <section className={'stage' + (expanded ? ' expanded' : '')} aria-label="Badge preview">
      <div className="stage-head">
        <div className="stage-label">
          <span className="led-pin" />
          {editing ? 'Pixel canvas' : 'Live preview'} <span className="dim">44 × 11</span>
        </div>
        <div className="stage-tools">
          {brush && (
            <Button
              icon={zoom === 1 ? ZoomIn : ZoomOut}
              label={zoom === 1 ? 'Zoom in' : 'Zoom out'}
              onClick={() => setZoom(zoom === 1 ? 2 : 1)}
            />
          )}
          <div className="palette">
            <Button
              className="swatch-btn"
              aria-expanded={palette}
              label="Preview color"
              onClick={() => setPalette(!palette)}
            >
              <i style={{ background: color, boxShadow: '0 0 9px ' + color + '55' }} />
              <span>{hue}</span>
              <span className="tiny-down">⌄</span>
            </Button>
            {palette && (
              <>
                <div className="clickaway" onClick={() => setPalette(false)} />
                <div className="palette-pop">
                  <b>Preview color</b>
                  <div>
                    {(Object.keys(colors) as Hue[]).map(h => (
                      <button
                        aria-label={h}
                        title={h}
                        key={h}
                        onClick={() => {
                          setHue(h)
                          setPalette(false)
                        }}
                        style={{ background: colors[h] }}
                      >
                        {h === hue && <Check size={16} />}
                      </button>
                    ))}
                  </div>
                  <small>The physical LED color stays the same.</small>
                </div>
              </>
            )}
          </div>
          <div className="brightness">
            <Sun size={16} />
            <Select<Project['brightness']>
              label="Badge brightness"
              value={project.brightness}
              options={[
                [25, '25%'],
                [50, '50%'],
                [75, '75%'],
                [100, '100%'],
              ]}
              change={brightness => edit({ ...project, brightness })}
            />
          </div>
          <Button
            label={expanded ? 'Exit full screen' : 'Full screen'}
            icon={expanded ? Minimize : Maximize}
            onClick={() => setExpanded(!expanded)}
          />
        </div>
      </div>
      <div
        ref={scroller}
        className={'board-scroll' + (zoom > 1 ? ' zoomed' : '')}
        onScroll={e => {
          const el = e.currentTarget
          if (zoom > 1)
            setOffset(Math.round((el.scrollLeft * 100) / Math.max(1, el.scrollWidth - el.clientWidth)))
        }}
      >
        <div className="board-anchor" style={{ width: zoom * 100 + '%' }}>
          <div className="board">
            <Matrix
              pixels={data}
              name={'LED preview of ' + label(message)}
              color={color}
              brightness={project.brightness}
              ghost={editing ? ghost : undefined}
              brush={editing ? brush : undefined}
              onEdit={onEdit}
            />
          </div>
        </div>
      </div>
      {zoom > 1 && (
        <label className="board-pan">
          Pan
          <input
            type="range"
            min={0}
            max={100}
            value={offset}
            aria-label="Pan canvas"
            onChange={e => pan(Number(e.target.value))}
          />
        </label>
      )}
      <div className="stage-bottom">
        {brush && (running || ms !== null) && (
          <Button
            className="outline small"
            onClick={() => {
              play(false)
              seek(null)
            }}
          >
            Edit frame
          </Button>
        )}
        <Timeline player={player} />
        {brush && <span className="draw-hint">{editing ? 'Draw on LEDs' : 'Preview'}</span>}
      </div>
    </section>
  )
}
