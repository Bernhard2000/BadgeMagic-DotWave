import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { fonts } from '../art'
import { readStamps } from '../core/files'
import type { ShowStatus } from '../core/host'
import { WIDTH } from '../core/matrix'
import { MAX_COLUMNS } from '../core/protocol'
import {
  sectionMap,
  STOCK_COLUMNS,
  textKey,
  textProgram,
  type Bookmark,
  type TextProgram,
} from '../core/reader'
import { isText, session } from '../core/session'
import { defaults, MAX_STORY, paginate } from '../core/text'
import { readSetting, writeSetting } from './useEditor'

export const settingsKey = 'reader'
export const sectionSizes: [number, string][] = [
  [1024, 'Short'],
  [STOCK_COLUMNS, 'Stock safe'],
  [3072, 'Medium'],
  [MAX_COLUMNS, 'Maximum'],
]
export const beginning = { column: 0, entrance: 0 }
function sectionLimit(value: unknown, fallback: number) {
  return sectionSizes.find(([limit]) => value === limit)?.[0] ?? fallback
}
export function readDraft() {
  try {
    const d = JSON.parse(readSetting(settingsKey, '{}'))
    const settings = {
      text: typeof d.text === 'string' ? d.text.slice(0, MAX_STORY) : '',
      speed: Number.isInteger(d.speed) && d.speed >= 1 && d.speed <= 8 ? Number(d.speed) : 6,
      font: fonts.find(f => f.id === d.font)?.id ?? defaults.font,
      spacing:
        Number.isInteger(d.spacing) && d.spacing >= 0 && d.spacing <= 4
          ? Number(d.spacing)
          : defaults.spacing,
      offset:
        Number.isInteger(d.offset) && d.offset >= -5 && d.offset <= 5 ? Number(d.offset) : defaults.offset,
      stamps: readStamps(d.stamps),
      limit: sectionLimit(d.limit, MAX_COLUMNS),
      storedLimit: sectionLimit(d.storedLimit, STOCK_COLUMNS),
      timing: Number.isInteger(d.timing) && d.timing >= 25 && d.timing <= 400 ? Number(d.timing) : 110,
    }
    let bookmark = beginning
    if (
      Number.isSafeInteger(d.bookmark?.column) &&
      d.bookmark.column >= 0 &&
      Number.isInteger(d.bookmark.entrance) &&
      d.bookmark.entrance >= 0 &&
      d.bookmark.entrance < WIDTH
    ) {
      bookmark = { column: Number(d.bookmark.column), entrance: Number(d.bookmark.entrance) }
    } else if (d.page || d.position) {
      // Drafts written before separate stored and continuous limits used
      // page-relative coordinates under a single (usually Maximum) limit.
      const pages = paginate(settings.text, settings, settings.limit).pages
      bookmark = sectionMap(pages, settings).bookmark(
        Number.isInteger(d.page) ? d.page : 0,
        Number.isInteger(d.position) ? d.position : 0,
      )
    }
    return { ...settings, bookmark }
  } catch {
    return {
      text: '',
      speed: 6,
      ...defaults,
      bookmark: beginning,
      limit: MAX_COLUMNS,
      storedLimit: STOCK_COLUMNS,
      timing: 110,
    }
  }
}

/** What is playing now, also after a reload. Without the same draft its columns are unknown. */
export function playingText(tag: string): TextProgram | undefined {
  const known = session.program
  if (known?.tag === tag && known.text) return known as TextProgram
  const draft = readDraft()
  if (!draft.text || tag.split('-')[1] !== textKey(draft.text, draft, draft.speed)) return
  const { pages } = paginate(draft.text, draft, draft.limit)
  return textProgram(pages, draft, draft.speed, beginning, tag)
}

/** A finished text starts over at its last section. A stopped one continues at the same column. */
function placeAt(program: TextProgram, at: number): Bookmark {
  if (at < program.end - program.grid) return program.bookmark(at)
  const { column } = program.bookmark(at)
  return { column: column - program.locate(at).position + WIDTH - 1, entrance: 0 }
}

/** The text plays without its dialog, so keep the bookmark of the stored draft up to date. */
function keepPlace(tag: string, at: number) {
  const program = playingText(tag)
  if (!program) return
  const bookmark = placeAt(program, at)
  const draft = readDraft()
  if (tag.split('-')[1] === textKey(draft.text, draft, draft.speed))
    writeSetting(settingsKey, JSON.stringify({ ...draft, bookmark }))
  return bookmark
}

/** Where and why a text ended. An open reader moves there once. */
type Stopped = { tag: string; bookmark?: Bookmark; done: boolean; error: string }
function endOf(tag: string, at: number, error: string): Stopped {
  const program = playingText(tag)
  const done = !!program && at >= program.end - program.grid
  const bookmark = keepPlace(tag, at)
  writeSetting('reading', '')
  return { tag, bookmark, done, error }
}

/** A long text on the badge. It belongs to the native player and outlives its dialog. */
export function useReading() {
  const state = useSyncExternalStore(session.subscribe, session.snapshot)
  const tag = state.phase !== 'idle' && isText(state.tag) ? state.tag : ''
  const [stopped, setStopped] = useState<Stopped>()
  useEffect(() => {
    if (!tag) return
    setStopped(undefined)
    writeSetting('reading', tag)
    const keep = () => void keepPlace(tag, session.position())
    const timer = setInterval(keep, 30_000)
    window.addEventListener('dotwave-save', keep)
    return () => {
      clearInterval(timer)
      window.removeEventListener('dotwave-save', keep)
      setStopped(endOf(tag, session.position(), session.state.error))
    }
  }, [tag])
  /** The host remembers where a text stopped while no editor was open. Use each report once. */
  const settle = useCallback((status?: ShowStatus) => {
    if (status?.state === 'ended' && status.tag && status.tag === readSetting('reading', ''))
      setStopped(endOf(status.tag, status.at ?? 0, status.error ?? ''))
  }, [])
  const seen = useCallback(() => setStopped(undefined), [])
  return { state, tag, stopped, settle, seen, active: !!tag }
}
export type ReadingState = ReturnType<typeof useReading>
