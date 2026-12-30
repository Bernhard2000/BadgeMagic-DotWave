import { useMemo, useRef, type RefObject } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Blend,
  CaseUpper,
  ChevronDown,
  ChevronsDown,
  Film,
  Frame,
  Lightbulb,
  Maximize2,
  Minus,
  MoveHorizontal,
  MoveVertical,
  Scan,
  Zap,
} from 'lucide-react'
import { fonts, icons } from '../art'
import { errorText } from '../core/host'
import { trim } from '../core/matrix'
import { pickDesigns, steady } from '../core/picks'
import { MAX_TEXT, type Clip, type Text } from '../core/project'
import { attachStamp, defaults, fitStill, textPixels, token } from '../core/text'
import { MODES, type Mode } from '../core/protocol'
import { Button, Stepper, Toggle, type Notify } from './common'
import type { ArtLibrary } from './useArt'
import type { Editor } from './useEditor'
import type { QuickPicks } from './usePicks'
import { Matrix } from './Matrix'

export type Caret = RefObject<{ start: number; end: number } | null>
export function insertStamp(content: Text, item: string | Clip, caret: Caret) {
  const { start, end } = caret.current ?? { start: content.text.length, end: content.text.length }
  const { id, stamps } =
    typeof item === 'string'
      ? { id: item, stamps: content.stamps }
      : attachStamp(content.stamps, item.name, item.frames[0])
  const value = token(id)
  const text = content.text.slice(0, start) + value + content.text.slice(end)
  if (text.length > MAX_TEXT) throw new Error('Use Long text for longer messages.')
  caret.current = { start: start + value.length, end: start + value.length }
  return { ...content, text, ...(stamps ? { stamps } : {}) }
}
export const fontExamples = fonts.map(f => ({
  ...f,
  pixels: textPixels('Aa', { ...defaults, font: f.id }).columns,
}))
export function FontPicker({ font, change }: { font: Text['font']; change: (id: Text['font']) => void }) {
  return (
    <div className="font-picker">
      {fontExamples.map(f => (
        <button
          key={f.id}
          type="button"
          aria-pressed={font === f.id}
          onClick={() => change(f.id)}
          aria-label={f.name + ' font'}
        >
          <Matrix
            mini
            pixels={f.pixels}
            color={font === f.id ? '#c1f86a' : '#d0d1d6'}
            name={f.name + ' sample'}
          />
          {f.name}
        </button>
      ))}
    </div>
  )
}
const symbols = ['heart', 'star', 'smile', 'bolt', 'alien']
/** Wider drawings would push the other buttons off a phone screen. */
const WIDEST = 22

export function TextTools({
  ed,
  art,
  picks,
  caret,
  showLibrary,
  toReader,
  notify,
}: {
  ed: Editor
  art: ArtLibrary
  picks: QuickPicks
  caret: Caret
  showLibrary: () => void
  toReader: (value: string) => void
  notify: Notify
}) {
  const { message, compiled, active, patch } = ed
  const area = useRef<HTMLTextAreaElement>(null)
  const shown = useRef<string[]>([])
  const row = useMemo(() => {
    const own = art.items.map(item => ({ ...item, pixels: trim(item.frames[0]), own: item }))
    const all = new Map(
      [...icons.map(icon => ({ ...icon, frames: [], own: undefined })), ...own].map(i => [i.id, i]),
    )
    const fits = (id: string) => {
      const item = all.get(id)
      return !!item && item.frames.length < 2 && item.pixels.some(Boolean) && item.pixels.length <= WIDEST
    }
    const { keys, pinned } = pickDesigns(picks.value, fits, symbols, symbols.length)
    shown.current = steady(shown.current, keys, pinned)
    return shown.current.map(id => all.get(id)!)
  }, [picks.value, art.items])
  const content = message.content
  if (content.kind !== 'text') return null
  const c = compiled[active]
  const fit = () => {
    const style = fitStill(content.text, content)
    if (!style) {
      notify('Too wide for one screen. Try scrolling, text pages or a shorter message.', true)
      return
    }
    patch({ content: { ...content, ...style }, mode: 4 })
    notify(
      'Fits one screen · ' +
        fonts.find(f => f.id === style.font)!.name +
        ' · ' +
        textPixels(content.text, style).columns.length +
        ' of 44 columns',
    )
  }
  function remember() {
    const input = area.current
    if (input) caret.current = { start: input.selectionStart, end: input.selectionEnd }
  }
  function update(partial: Partial<Text>, key = '') {
    if (content.kind === 'text') patch({ content: { ...content, ...partial } }, key)
  }
  const quick = (item: (typeof row)[number]) => {
    if (content.kind !== 'text') return
    try {
      patch({ content: insertStamp(content, item.own ?? item.id, caret) })
    } catch (e) {
      notify(errorText(e), true)
      return
    }
    picks.use(item.id)
    requestAnimationFrame(() => {
      area.current?.focus()
      area.current?.setSelectionRange(caret.current!.start, caret.current!.end)
    })
  }
  return (
    <div className="text-panel">
      <div className="field-label">
        <label htmlFor="message">Message</label>
        <span className="count">
          {Array.from(content.text).length.toLocaleString()} characters · {c.width.toLocaleString()} px
        </span>
      </div>
      <div className="message-field">
        <textarea
          id="message"
          rows={2}
          placeholder="Type a message…"
          aria-label="Message"
          value={content.text}
          maxLength={MAX_TEXT}
          ref={area}
          spellCheck={false}
          onBlur={remember}
          onSelect={remember}
          onPaste={e => {
            const el = e.currentTarget
            const next =
              el.value.slice(0, el.selectionStart) +
              e.clipboardData.getData('text/plain') +
              el.value.slice(el.selectionEnd)
            if (next.length > MAX_TEXT) {
              e.preventDefault()
              toReader(next)
            }
          }}
          onChange={e => {
            remember()
            update({ text: e.target.value }, 'type')
          }}
        />
        <div className="message-bar">
          {row.map(item => (
            <Button
              key={item.id}
              disabled={content.text.length > MAX_TEXT - 8}
              label={'Insert ' + item.name}
              onClick={() => quick(item)}
              className="quick-stamp"
            >
              <Matrix pixels={item.pixels} color="#c6c8ce" mini name={item.name} />
            </Button>
          ))}
          <Button className="more-art" onClick={showLibrary}>
            More <ChevronDown size={14} />
          </Button>
          <span className="spacer" />
          <Button
            icon={CaseUpper}
            label="Toggle uppercase"
            onClick={() =>
              update({
                text: (content.text.toUpperCase() === content.text
                  ? content.text.toLowerCase()
                  : content.text.toUpperCase()
                ).slice(0, MAX_TEXT),
              })
            }
          />
        </div>
      </div>
      {!!c.missing.length && <p className="warning">Shown as “?” on the badge · {c.missing.join(' ')}</p>}
      {c.width > 5000 && (
        <Button className="link" onClick={() => toReader(content.text)}>
          Open in Long text
        </Button>
      )}
      <div className="field-label font-label">
        <span>Pixel font</span>
        <span className="count">{fonts.find(f => f.id === content.font)!.height} px high</span>
        <span className="spacer" />
        <Button
          className="small"
          icon={Scan}
          disabled={!content.text.trim()}
          label="Fit as one still frame"
          onClick={fit}
        >
          Fit still
        </Button>
      </div>
      {message.mode >= 2 && c.frames.length > 1 && (
        <p className="page-count">
          This motion uses {c.frames.length} pages. Play the preview to see them all.
        </p>
      )}
      <FontPicker font={content.font} change={font => update({ font })} />
      <div className="text-steps">
        <span>
          <MoveHorizontal size={16} />
          Spacing
        </span>
        <Stepper
          label="spacing"
          value={content.spacing}
          min={0}
          max={4}
          onChange={spacing => update({ spacing })}
        />
        <span>
          <MoveVertical size={16} />
          Baseline
        </span>
        <Stepper
          label="baseline"
          value={content.offset}
          min={-5}
          max={5}
          onChange={offset => update({ offset })}
        />
      </div>
    </div>
  )
}

export const modeIcons = [
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowDown,
  Minus,
  Film,
  ChevronsDown,
  Maximize2,
  Zap,
]
export function Speed({ value, change }: { value: number; change: (v: number) => void }) {
  return (
    <div className="speed">
      <div className="field-label">
        <span>Speed</span>
        <span className="speed-value">
          {value} <span>/ 8</span>
        </span>
      </div>
      <div className="speed-steps">
        {Array.from({ length: 8 }, (_, i) => (
          <button
            type="button"
            key={i}
            title={'Speed ' + (i + 1)}
            aria-label={'Speed ' + (i + 1)}
            onClick={() => change(i + 1)}
            aria-pressed={value === i + 1}
            className={value > i ? 'lit' : ''}
          >
            <i />
          </button>
        ))}
      </div>
      <div className="speed-limits">
        <small>Slow</small>
        <small>Fast</small>
      </div>
    </div>
  )
}
export function MotionTools({ ed }: { ed: Editor }) {
  const { message: m, patch } = ed
  const ModeIcon = modeIcons[m.mode]
  const multi = m.content.kind === 'art' && m.content.frames.length > 1
  return (
    <div className="motion-tools">
      <div className="field-label">
        <span>Motion</span>
      </div>
      <div className="select motion-select">
        <ModeIcon size={18} />
        <select
          aria-label="Motion"
          value={m.mode}
          onChange={e => patch({ mode: Number(e.target.value) as Mode })}
        >
          {MODES.map((name, i) => (
            <option key={i} value={i} disabled={multi && i < 2}>
              {name}
            </option>
          ))}
        </select>
        <ChevronDown size={16} />
      </div>
      <Speed value={m.speed} change={speed => patch({ speed }, 'speed')} />
      <div className="switches">
        <Toggle icon={Lightbulb} label="Blink" active={m.blink} change={() => patch({ blink: !m.blink })} />
        <Toggle
          icon={Frame}
          label="Marquee border"
          active={m.border}
          change={() => patch({ border: !m.border })}
        />
        <Toggle icon={Blend} label="Invert" active={m.invert} change={() => patch({ invert: !m.invert })} />
      </div>
    </div>
  )
}
