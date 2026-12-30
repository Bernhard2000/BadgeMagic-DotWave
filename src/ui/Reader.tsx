import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Bluetooth,
  Download,
  FileText,
  Pause,
  Play,
  Plus,
  RotateCcw,
  ScrollText,
  Send,
  Square,
  Undo2,
  Usb,
} from 'lucide-react'
import { fonts, type FontId } from '../art'
import { errorText } from '../core/host'
import { iconTour } from '../core/examples'
import { centered, clamp, WIDTH } from '../core/matrix'
import { MAX_TEXT, textMessage } from '../core/project'
import {
  lastPosition,
  liveWindow,
  playReading,
  sectionMap,
  STOCK_COLUMNS,
  textKey,
  textProgram,
  type Progress,
  type ReaderMode,
} from '../core/reader'
import { session } from '../core/session'
import {
  defaults,
  duration,
  excerptAt,
  MAX_STORY,
  paginate,
  scrollMs,
  stepMs,
  textPixels,
} from '../core/text'
import { BatteryHint } from './Battery'
import { Button, Dialog, FileButton, save, Select, type Notify } from './common'
import { DevicePicker, target, type Badges } from './Devices'
import { Matrix } from './Matrix'
import { Speed } from './TextTools'
import { writeSetting, type Editor } from './useEditor'
import { beginning, playingText, readDraft, sectionSizes, settingsKey, type ReadingState } from './useReading'
import './reader.css'

const modeOptions = [
  ['preview', 'Preview', Play],
  ['single', 'One section', Send],
  ['relay', 'USB queue', Usb],
  ['live', 'Live BLE', Bluetooth],
] as const

export function Reader({
  ed,
  b,
  reading,
  color,
  close,
  seed,
  notify,
}: {
  ed: Editor
  b: Badges
  reading: ReadingState
  color: string
  close: () => void
  seed?: string
  notify: Notify
}) {
  const [initial] = useState(readDraft)
  const [draft, setDraft] = useState(() => {
    const source = ed.message.content
    return seed !== undefined && source.kind === 'text'
      ? {
          ...initial,
          text: seed,
          bookmark: beginning,
          speed: ed.message.speed,
          font: source.font,
          spacing: source.spacing,
          offset: source.offset,
          stamps: source.stamps,
        }
      : initial
  })
  const [previous, setPrevious] = useState<typeof initial | undefined>(
    seed !== undefined && initial.text && seed !== initial.text ? initial : undefined,
  )
  const { text, font, speed, timing, spacing, offset, stamps } = draft
  const [mode, setMode] = useState<ReaderMode>(reading.active ? 'live' : 'preview')
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [saved, isSaved] = useState(true)
  const [status, setStatus] = useState<Progress>()
  const [running, setRunning] = useState(false)
  const [pin, setPin] = useState('')
  const [stop, setStop] = useState(false)
  const [paused, setPaused] = useState(false)
  const held = useRef(false)
  const pause = (on: boolean) => {
    held.current = on
    setPaused(on)
  }
  const job = useRef<AbortController | null>(null)
  const style = useMemo(() => ({ font, spacing, offset, stamps }), [font, spacing, offset, stamps])
  const continuous = mode === 'preview' || mode === 'live'
  const limit = continuous ? draft.limit : draft.storedLimit
  const plan = useMemo(() => paginate(text, style, limit), [text, style, limit])
  const pages = plan.pages
  const locations = useMemo(() => sectionMap(pages, style), [pages, style])
  const location = useMemo(() => locations.locate(draft.bookmark), [locations, draft.bookmark])
  const pageIndex = location.page
  const page = pages[pageIndex]
  const end = page ? lastPosition(pages, pageIndex, style) : 0
  const position = continuous ? location.position : 0
  const current = useMemo(() => {
    if (position) return liveWindow(pages, pageIndex, style, position).advance()!.pixels
    return centered(textPixels(page?.text ?? '', style).columns)
  }, [pages, page, pageIndex, style, position])
  const excerpt = useMemo(
    () => page && excerptAt(page.text, style, Math.max(0, position - WIDTH + 1)),
    [page, style, position],
  )
  const { state: badge, active, stopped } = reading
  const destination = target(b, pin)
  const enabled =
    !!page &&
    !!text.trim() &&
    (mode === 'preview' ||
      (!!destination &&
        (mode === 'single' ||
          (mode === 'relay' && b.kind === 'usb') ||
          (mode === 'live' && b.kind === 'ble' && badge.phase === 'idle'))))
  const approx = useMemo(() => pages.reduce((ms, p) => ms + scrollMs(p.columns, speed), 0), [pages, speed])
  const chars = useMemo(() => Array.from(text).length, [text])
  const total =
    mode === 'relay'
      ? (approx * timing) / 100
      : (plan.width + Math.max(0, pages.length - 1) * style.spacing + 44) * stepMs(speed)
  const heading =
    mode === 'preview'
      ? 'Play preview'
      : mode === 'relay'
        ? 'Start USB queue'
        : mode === 'single'
          ? 'Send section'
          : 'Start live display'

  function change(values: Partial<typeof draft> & { page?: number; position?: number }, clear = true) {
    const { page, position, ...settings } = values
    if (page !== undefined || position !== undefined)
      settings.bookmark = locations.bookmark(page ?? pageIndex, position ?? 0)
    setDraft(old => ({ ...old, ...settings }))
    if (clear) {
      setError('')
      setNote('')
      setStatus(undefined)
    }
  }
  // The badge plays a text by itself. This window only follows it.
  const playing = useMemo(() => (active ? playingText(reading.tag) : undefined), [active, reading.tag])
  const [, redraw] = useState(0)
  useEffect(() => {
    if (!active) return
    const timer = setInterval(() => redraw(n => n + 1), 50)
    return () => clearInterval(timer)
  }, [active])
  const time = active ? session.position() : 0
  const place = playing?.locate(time)
  const key = useMemo(() => textKey(text, style, speed), [text, style, speed])
  const ours = active && reading.tag.split('-')[1] === key
  useEffect(() => {
    if (!stopped || stopped.tag.split('-')[1] !== key) return
    reading.seen()
    if (stopped.bookmark) change({ bookmark: stopped.bookmark }, false)
    setMode('live')
    setError(stopped.error)
    setNote(
      stopped.done ? 'Finished the text.' : stopped.error ? '' : 'Stopped. Start again to continue here.',
    )
  }, [stopped])
  const latest = useRef({ ...draft, ...location })
  latest.current = ours
    ? { ...draft, ...location, bookmark: playing!.bookmark(time) }
    : running && status?.position !== undefined
      ? {
          ...draft,
          page: status.index,
          position: status.position,
          bookmark: locations.bookmark(status.index, status.position),
        }
      : { ...draft, ...location }
  useEffect(() => {
    const persist = () => isSaved(writeSetting(settingsKey, JSON.stringify(latest.current)))
    const t = setTimeout(persist, 400)
    return () => {
      clearTimeout(t)
    }
  }, [draft])
  useLayoutEffect(() => {
    const background = (event: Event) => {
      if (document.hidden && job.current) job.current.abort()
      const ok = writeSetting(settingsKey, JSON.stringify(latest.current))
      if (!ok) event.preventDefault()
      isSaved(ok)
    }
    window.addEventListener('dotwave-save', background)
    window.addEventListener('pagehide', background)
    document.addEventListener('visibilitychange', background)
    return () => {
      window.removeEventListener('dotwave-save', background)
      window.removeEventListener('pagehide', background)
      document.removeEventListener('visibilitychange', background)
      job.current?.abort()
      writeSetting(settingsKey, JSON.stringify(latest.current))
    }
  }, [])
  async function load(file: File) {
    try {
      if (file.size > 4 * MAX_STORY) throw new Error('Choose a smaller UTF-8 text file.')
      const content = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (content.length > MAX_STORY) throw new Error('Limit this draft to 1,000,000 UTF-16 units.')
      if (text && content !== text) setPrevious(draft)
      change({ text: content, page: 0 })
    } catch (e) {
      setError(errorText(e))
    }
  }
  function select(m: ReaderMode) {
    setMode(m)
    setError('')
    setNote('')
    setStatus(undefined)
    setPin('')
    if (m === 'relay' || (m === 'single' && b.kind === 'usb')) void b.scan('usb')
    if (m === 'live' && b.kind !== 'ble') void b.scan('ble')
  }
  async function start() {
    if (!enabled || job.current) return
    if (mode === 'live') {
      const tag = 'text-' + key + '-' + Date.now().toString(36)
      const from = locations.bookmark(pageIndex, position)
      setPin('')
      setError('')
      setNote('')
      const name = b.device?.name ?? 'Badge'
      if (!(await session.start(destination!, name, textProgram(pages, style, speed, from, tag))))
        setError(session.state.error)
      return
    }
    const controller = new AbortController()
    job.current = controller
    setRunning(true)
    setStop(false)
    setError('')
    setStatus(undefined)
    pause(false)
    let last = pageIndex
    let cursor = position
    let checkpoint = performance.now()
    try {
      await playReading(
        {
          pages,
          start: pageIndex,
          position,
          style,
          speed,
          timing: timing / 100,
          brightness: ed.project.brightness,
          mode,
          target: destination,
          paused: () => held.current,
        },
        controller.signal,
        progress => {
          setStatus(progress)
          if (progress.position !== undefined) cursor = progress.position
          // Keep the full text out of per-frame storage writes. Checkpoint
          // while playing and flush the exact current position on close.
          const now = performance.now()
          if (last !== progress.index || (continuous && now - checkpoint >= 30000)) {
            last = progress.index
            checkpoint = now
            change({ page: last, position: cursor }, false)
          }
        },
      )
      if (continuous) change({ page: last }, false)
      if (mode === 'single') setPin('')
    } catch (e) {
      if (continuous) change({ page: last, position: cursor }, false)
      setError(
        controller.signal.aborted
          ? 'Stopped at section ' +
              (last + 1) +
              (continuous ? '. Play again to resume here.' : '. Restart to replay this section.')
          : errorText(e),
      )
      setStatus(undefined)
    } finally {
      setRunning(false)
      job.current = null
      setStop(false)
      pause(false)
    }
  }
  const done = status?.stage === 'complete'
  return (
    <Dialog wide title="Long text" icon={ScrollText} close={close} locked={running} className="reader">
      <section>
        <div className="reader-display">
          <Matrix
            pixels={playing ? playing.at(time) : status && running ? status.pixels : current}
            color={color}
            name="Long text preview"
          />
        </div>
        <div className="reader-stats">
          <span>{chars.toLocaleString()} characters</span>
          <span>{pages.length.toLocaleString()} sections</span>
          <span>{pages.length ? '≈ ' + duration(total) : '00:00'} total</span>
        </div>
        {continuous && page && !running && !active && (
          <div className="reader-scrub">
            <Button
              icon={RotateCcw}
              label="Restart section"
              disabled={!position}
              onClick={() => change({ position: 0 })}
            />
            <input
              type="range"
              min={0}
              max={end}
              value={position}
              aria-label="Position in section"
              onChange={e => change({ position: Number(e.target.value) })}
            />
            <span>
              {duration(position * stepMs(speed))} / {duration((end + 1) * stepMs(speed))}
            </span>
          </div>
        )}
        <div className="reader-modes">
          {modeOptions.map(([id, text, I]) => (
            <Button
              key={id}
              icon={I}
              disabled={running || active || b.busy}
              aria-pressed={active ? id === 'live' : mode === id}
              onClick={() => select(id)}
            >
              {text}
            </Button>
          ))}
        </div>
        {active ? (
          <div className="reader-running">
            <span>{place ? 'Section ' + (place.page + 1) + ' of ' + playing!.sections : 'Long text'}</span>
            <b>
              {badge.phase === 'connecting'
                ? 'Connecting to the badge…'
                : badge.phase === 'reconnecting'
                  ? 'Looking for the badge…'
                  : badge.phase === 'stopping'
                    ? 'Stopping…'
                    : badge.paused
                      ? 'Paused'
                      : 'Playing on the badge'}
            </b>
            <progress value={place?.fraction ?? 0} max={1} />
            <p>
              {badge.phase === 'reconnecting'
                ? 'The text waits and continues at the same place once the badge is back.'
                : 'The text keeps playing when you close this window, use other apps or lock the screen.'}
              {playing && ' ≈ ' + duration(playing.end - time) + ' left.'}
            </p>
            <BatteryHint android={b.info?.platform === 'android'} />
          </div>
        ) : running ? (
          <div className="reader-running">
            <span>
              Section {pageIndex + 1} of {pages.length}
            </span>
            <b>
              {paused
                ? 'Paused'
                : status?.stage === 'writing'
                  ? 'Sending section…'
                  : mode === 'relay'
                    ? 'Estimated time on badge'
                    : 'Playing'}{' '}
              {status && Math.floor(status.fraction * 100) + '%'}
            </b>
            <progress value={status?.fraction ?? 0} max={1} />
            <p>
              {paused && mode === 'relay'
                ? 'The queue timer is paused. The badge can still repeat the current section.'
                : 'Keep this window open. The reader stops if the app moves to the background.'}
            </p>
          </div>
        ) : (
          <div className="reader-settings">
            <div>
              <div className="field-label">
                <label htmlFor="story">Source text</label>
                <span className="spacer" />
                {text ? (
                  <Button
                    icon={Download}
                    label="Save source as text"
                    onClick={() =>
                      void save('dotwave.txt', new Blob([text], { type: 'text/plain;charset=utf-8' }), notify)
                    }
                  />
                ) : (
                  <Button className="link small" onClick={() => change({ text: iconTour(), page: 0 })}>
                    Try a sample
                  </Button>
                )}
                <FileButton
                  label="Open text file"
                  icon={FileText}
                  className="outline small"
                  accept="text/plain,.txt,.md"
                  open={load}
                >
                  Open .txt
                </FileButton>
              </div>
              <textarea
                id="story"
                className="field"
                placeholder="Paste a long text or open a UTF-8 file…"
                maxLength={MAX_STORY}
                spellCheck={false}
                value={text}
                onPaste={e => {
                  const el = e.currentTarget
                  if (
                    text.length -
                      (el.selectionEnd - el.selectionStart) +
                      e.clipboardData.getData('text/plain').length >
                    MAX_STORY
                  ) {
                    e.preventDefault()
                    setError('Paste up to one million characters at a time. Your draft is unchanged.')
                  }
                }}
                onChange={e => change({ text: e.target.value, page: 0 })}
              />
              {previous && (
                <Button
                  className="small link"
                  icon={Undo2}
                  onClick={() => {
                    setPrevious(draft)
                    change(previous)
                  }}
                >
                  Restore previous draft
                </Button>
              )}
              {stamps && (
                <p>Text files keep stamp names. Export the original project to keep the artwork too.</p>
              )}
              <div className="section-pick">
                <Button
                  label="Previous section"
                  icon={ArrowLeft}
                  disabled={!pageIndex}
                  onClick={() => change({ page: pageIndex - 1 })}
                />
                <label>
                  Section{' '}
                  <input
                    type="number"
                    min={1}
                    max={pages.length || 1}
                    aria-label="Section number"
                    disabled={!pages.length}
                    value={pageIndex + 1}
                    onChange={e =>
                      change({
                        page: clamp(Math.trunc(Number(e.target.value)) - 1, 0, Math.max(0, pages.length - 1)),
                      })
                    }
                  />{' '}
                  / {pages.length || 1}
                </label>
                <Button
                  label="Next section"
                  icon={ArrowRight}
                  disabled={pageIndex >= pages.length - 1}
                  onClick={() => change({ page: pageIndex + 1 })}
                />
              </div>
              {page && (
                <div className="section-excerpt">
                  <b>{page.columns.toLocaleString()} columns</b> · {excerpt}
                </div>
              )}
              {!!plan.missing.length && <p className="warning">Replaced by “?” · {plan.missing.join(' ')}</p>}
              {!saved && (
                <p className="warning">Draft too large for local storage. Keep your original text file.</p>
              )}
            </div>
            <div>
              <div className="reader-inputs">
                <label>
                  Pixel font
                  <Select<FontId>
                    label="Reader font"
                    value={font}
                    options={fonts.map(f => [f.id, f.name])}
                    change={font => change({ font, page: 0 })}
                  />
                </label>
                <label>
                  Section size
                  <Select
                    label="Section size"
                    value={limit}
                    options={sectionSizes}
                    change={limit => change(continuous ? { limit } : { storedLimit: limit })}
                  />
                </label>
              </div>
              <p className="reader-limit" aria-live="polite">
                {continuous ? 'Preview and live' : 'Stored sections'} · up to {limit.toLocaleString()} columns
              </p>
              {!continuous && location.position > 0 && (
                <p className="reader-limit">Sending starts at the beginning of this section.</p>
              )}
              {!continuous && limit > STOCK_COLUMNS && (
                <p className="warning" role="status">
                  Some stock badges cut off messages over {STOCK_COLUMNS.toLocaleString()} columns. Choose
                  Stock safe if unsure.
                </p>
              )}
              <Speed value={speed} change={speed => change({ speed })} />
              {offset || spacing !== defaults.spacing ? (
                <Button
                  className="link small"
                  icon={Undo2}
                  onClick={() => change({ spacing: defaults.spacing, offset: 0, page: 0 })}
                >
                  Reset spacing and baseline
                </Button>
              ) : null}
              {mode === 'preview' ? (
                <p>
                  Drag the timeline to start anywhere in this section. Stop to bookmark the current position.
                </p>
              ) : (
                <>
                  <DevicePicker
                    b={b}
                    pin={pin}
                    setPin={setPin}
                    only={mode === 'relay' ? 'usb' : mode === 'live' ? 'ble' : undefined}
                  />
                  {mode === 'live' ? (
                    <p>
                      Needs FOSSASIA firmware with live mode. The text plays in the background, also with the
                      screen off, and your stored messages stay intact. With a slow connection it scrolls
                      slower, but no part is skipped.
                    </p>
                  ) : (
                    <>
                      <p className="warning">
                        {mode === 'single'
                          ? 'This section will replace all stored messages.'
                          : 'Each section replaces all messages over USB. There may be pauses. Repeated uploads wear storage.'}
                      </p>
                      {mode === 'relay' && (
                        <label className="reader-delay">
                          Time per section · {timing}%
                          {page
                            ? ' (≈ ' + duration((scrollMs(page.columns, speed) * timing) / 100) + ')'
                            : ''}
                          <input
                            aria-label="Section timing"
                            type="range"
                            min="25"
                            max="400"
                            step="5"
                            value={timing}
                            onChange={e => change({ timing: Number(e.target.value) })}
                          />
                          <small>
                            Playback is estimated. Increase if the end is cut off. One pass, starting here.
                          </small>
                        </label>
                      )}
                    </>
                  )}
                  {mode === 'live' && badge.phase !== 'idle' && (
                    <p className="warning">Stop the live display “{badge.title}” first.</p>
                  )}
                  {mode === 'live' && b.kind !== 'ble' && (
                    <p className="warning">Select Bluetooth to stream.</p>
                  )}
                  {mode === 'relay' && b.kind !== 'usb' && (
                    <p className="warning">Select USB for timed uploads.</p>
                  )}
                </>
              )}
            </div>
          </div>
        )}
        {note && !active && <p className="reader-success">{note}</p>}
        {active && badge.error && (
          <p className="warning" role="alert">
            {badge.error}
          </p>
        )}
        {done && (
          <p className="reader-success">
            {mode === 'single'
              ? 'Section sent. Select the next section to continue.'
              : 'Finished through section ' + (pageIndex + 1) + '.'}
          </p>
        )}
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
      </section>
      <footer>
        {active ? (
          <>
            <Button
              icon={badge.paused ? Play : Pause}
              className={badge.paused ? 'primary' : 'outline'}
              disabled={badge.phase !== 'playing'}
              onClick={() => void session.pause(!badge.paused)}
            >
              {badge.paused ? 'Resume' : 'Pause'}
            </Button>
            <Button
              className="outline"
              icon={Square}
              disabled={badge.phase === 'stopping'}
              onClick={() => void session.stop()}
            >
              {badge.phase === 'stopping' ? 'Stopping…' : 'Stop'}
            </Button>
          </>
        ) : running ? (
          <>
            {mode !== 'single' && (
              <Button
                icon={paused ? Play : Pause}
                className={paused ? 'primary' : 'outline'}
                disabled={stop || status?.stage !== 'playing'}
                onClick={() => pause(!paused)}
              >
                {paused ? 'Resume' : 'Pause'}
              </Button>
            )}
            <Button
              className="outline"
              icon={Square}
              disabled={stop}
              onClick={() => {
                setStop(true)
                job.current?.abort()
              }}
            >
              {stop ? 'Stopping…' : 'Stop'}
            </Button>
          </>
        ) : (
          <>
            <Button
              icon={Plus}
              disabled={!page || ed.project.messages.length >= 8 || page.text.length > MAX_TEXT}
              onClick={() => {
                const m = textMessage(page.text)
                if (m.content.kind === 'text') m.content = { ...m.content, ...style }
                if (ed.add({ ...m, name: 'Section ' + (pageIndex + 1), speed })) close()
              }}
            >
              Add section as message
            </Button>
            <span className="spacer" />
            <Button
              className="primary"
              icon={mode === 'single' ? Send : Play}
              disabled={!enabled}
              onClick={() => void start()}
            >
              {heading}
            </Button>
          </>
        )}
      </footer>
    </Dialog>
  )
}
