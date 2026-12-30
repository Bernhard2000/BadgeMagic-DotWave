import { playlist, scoreFace, timerFace, wallClock, type Team } from './live'
import { clamp } from './matrix'
import type { Compiled } from './project'
import type { Program } from './session'
import { VISUAL_MS, visualAt, visuals, type VisualId } from './visuals'
import { createShow, defaultParty, partyTarget, type Face, type Party } from './show'

export const liveModes = ['party', 'clock', 'timer', 'score', 'loop', 'visual'] as const
export type LiveMode = (typeof liveModes)[number]
/** Everything a live display needs, in wall-clock time, so it survives closing the dialog or the app. */
export type LiveSettings = {
  mode: LiveMode
  seconds: boolean
  twelve: boolean
  teams: [Team, Team]
  total: number
  timer: { left: number; started: number | null }
  all: boolean
  loop: { first: number; elapsed: number; started: number | null }
  party: Party
  visual: VisualId | 'mix'
  rehearsal: number | null
}
/** A forgotten rehearsal must not replace the real midnight. */
export const REHEARSAL_MS = 150_000

export function defaultLive(language: string, now = new Date()): LiveSettings {
  const season =
    (now.getMonth() === 11 && now.getDate() >= 27) || (now.getMonth() === 0 && now.getDate() === 1)
  return {
    mode: season ? 'party' : 'clock',
    seconds: true,
    twelve: false,
    teams: [
      { name: 'AT', points: 0 },
      { name: 'DE', points: 0 },
    ],
    total: 300,
    timer: { left: 300_000, started: null },
    all: true,
    loop: { first: 0, elapsed: 0, started: null },
    party: defaultParty(language),
    visual: 'mix',
    rehearsal: null,
  }
}
/** Accept only values with the expected shape. Older or damaged settings fall back one by one. */
export function restoreLive(json: string, language: string, now = new Date()): LiveSettings {
  const base = defaultLive(language, now)
  try {
    const saved = JSON.parse(json)
    if (!saved || typeof saved !== 'object') return base
    const same = (value: unknown, model: unknown): boolean => {
      if (Array.isArray(model))
        return (
          Array.isArray(value) &&
          (typeof model[0] === 'string'
            ? value.every(v => typeof v === 'string')
            : value.length === model.length && value.every((v, i) => same(v, model[i])))
        )
      if (model && typeof model === 'object')
        return (
          !!value &&
          typeof value === 'object' &&
          Object.entries(model).every(([key, part]) => same((value as Record<string, unknown>)[key], part))
        )
      if (model === null) return value === null || Number.isFinite(value)
      return typeof value === typeof model && (typeof value !== 'number' || Number.isFinite(value))
    }
    const merged: Record<string, unknown> = { ...base }
    for (const [key, model] of Object.entries(base)) if (same(saved[key], model)) merged[key] = saved[key]
    const result = merged as LiveSettings
    if (!liveModes.includes(result.mode)) result.mode = base.mode
    if (result.visual !== 'mix' && !visuals.some(v => v.id === result.visual)) result.visual = 'mix'
    if (result.rehearsal && result.rehearsal + REHEARSAL_MS < now.getTime()) result.rehearsal = null
    // The New Year show should open by itself on the days it is for.
    if (base.mode === 'party' && result.mode === 'clock') result.mode = 'party'
    return result
  } catch {
    return base
  }
}

/** How long the mix stays with one visual. */
const MIX_MS = 30_000
export type Display = Program & { face: (ms: number) => Face; message?: (ms: number) => number }
const titles = {
  party: 'New Year show',
  clock: 'Clock',
  timer: 'Countdown',
  score: 'Scoreboard',
  loop: 'Playlist',
  visual: 'Visuals',
}
export function display(s: LiveSettings, compiled: Compiled[], names: string[], now: number): Display {
  const make = (grid: number, anchor: number, face: (ms: number) => Face, extra = {}): Display => ({
    tag: s.mode,
    title: titles[s.mode],
    grid,
    anchor,
    face,
    at: ms => face(ms).pixels,
    ...extra,
  })
  if (s.mode === 'party') {
    const target = partyTarget(s.party, new Date(now))
    const waiting = () => ({ ...wallClock(new Date(now), false, false), caption: 'Choose a date' })
    if (target === null) return make(60_000, 0, waiting)
    const real = createShow(s.party, target)
    // A rehearsal counts to a made-up midnight but announces the real year and time.
    const trial = s.rehearsal ? createShow({ ...s.party, offset: 0 }, s.rehearsal, true, target) : undefined
    const trialEnd = (s.rehearsal ?? 0) + REHEARSAL_MS
    const face = (ms: number) => (trial && ms < trialEnd ? trial.at(ms) : real.at(ms))
    return make(real.grid, s.rehearsal ?? target, face, {
      title: s.party.kind === 'newyear' ? 'New Year show' : s.party.title.trim() || 'Party show',
      end: real.end,
    })
  }
  if (s.mode === 'clock') return make(1000, 0, ms => wallClock(new Date(ms), s.seconds, s.twelve))
  if (s.mode === 'timer') {
    const { left, started } = s.timer
    const until = started === null ? 0 : started + left
    return make(started === null ? 60_000 : 250, until, ms =>
      timerFace(started === null ? left : Math.max(0, until - ms), s.total * 1000),
    )
  }
  if (s.mode === 'score') return make(60_000, 0, () => scoreFace(s.teams))
  if (s.mode === 'visual')
    return make(VISUAL_MS, 0, ms => {
      const { id, name } =
        visuals.find(v => v.id === s.visual) ?? visuals[Math.floor(ms / MIX_MS) % visuals.length]
      return { pixels: visualAt(id, ms), caption: name }
    })
  const { first, elapsed, started } = s.loop
  const entry = (ms: number) =>
    playlist(
      compiled,
      clamp(first, 0, compiled.length - 1),
      elapsed + (started === null ? 0 : Math.max(0, ms - started)),
      s.all,
    )
  return make(
    started === null ? 60_000 : 25,
    started ?? 0,
    ms => {
      const { pixels, index } = entry(ms)
      return { pixels, caption: names[index] }
    },
    { message: (ms: number) => entry(ms).index },
  )
}
