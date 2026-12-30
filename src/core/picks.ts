import { record } from './files'

/** Pinned designs keep their order. Everything else is ranked by how often it was used lately. */
export type Picks = { pins: string[]; uses: Record<string, [score: number, date: number]> }
export const PLACES = 8
const HALF_LIFE = 30 * 86_400_000
const REMEMBERED = 60

export const noPicks = (): Picks => ({ pins: [], uses: {} })

/** One use counts half as much after a month, so old habits make room for new ones. */
const weight = ([score, date]: [number, number], now: number) =>
  score * 0.5 ** (Math.max(0, now - date) / HALF_LIFE)

const ranked = (uses: Picks['uses'], now: number) =>
  Object.entries(uses)
    .map(([key, use]) => [key, weight(use, now)] as const)
    .sort((a, b) => b[1] - a[1])

export function parsePicks(input: unknown): Picks {
  try {
    const { pins, uses } = record(input)
    return {
      pins: [
        ...new Set(Array.isArray(pins) ? pins.filter((p): p is string => typeof p === 'string') : []),
      ].slice(0, PLACES),
      uses: Object.fromEntries(
        Object.entries(record(uses ?? {}))
          .filter(
            (entry): entry is [string, [number, number]] =>
              Array.isArray(entry[1]) &&
              entry[1].length === 2 &&
              entry[1].every(n => Number.isFinite(n) && n >= 0),
          )
          .slice(0, REMEMBERED),
      ),
    }
  } catch {
    return noPicks()
  }
}

export function recordUse(picks: Picks, key: string, now = Date.now()): Picks {
  const uses = {
    ...picks.uses,
    [key]: [weight(picks.uses[key] ?? [0, now], now) + 1, now] as [number, number],
  }
  const kept = ranked(uses, now)
    .slice(0, REMEMBERED)
    .map(([id]) => [id, uses[id]] as const)
  return { ...picks, uses: Object.fromEntries(kept) }
}

/** Pins first, then the designs used most, then the usual suggestions. */
export function pickDesigns(
  picks: Picks,
  usable: (key: string) => boolean,
  suggestions: string[],
  places = PLACES,
  now = Date.now(),
) {
  const pins = picks.pins.filter(usable).slice(0, places)
  const others = [...ranked(picks.uses, now).map(([key]) => key), ...suggestions].filter(usable)
  return { keys: [...new Set([...pins, ...others])].slice(0, places), pinned: pins.length }
}

/** Let buttons stay where they are while the ranking changes. A newcomer takes the freed place. */
export function steady(before: string[], after: string[], pinned: number) {
  const places: (string | undefined)[] = after.map((key, i) => (i < pinned ? key : undefined))
  const waiting: string[] = []
  for (const key of after.slice(pinned)) {
    const i = before.indexOf(key)
    if (i >= pinned && i < after.length) places[i] = key
    else waiting.push(key)
  }
  return places.map(key => key ?? waiting.shift()!)
}

export function movePin(pins: string[], key: string, by: -1 | 1) {
  const from = pins.indexOf(key)
  const to = from + by
  if (from < 0 || to < 0 || to >= pins.length) return pins
  const next = [...pins]
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}

/** Own designs get a new id on every device. `rename` returns nothing for a design that is missing. */
export function renamePicks(picks: Picks, rename: (key: string) => string | undefined): Picks {
  const pins = picks.pins.map(rename).filter(key => key !== undefined)
  const uses = Object.entries(picks.uses).flatMap(([key, use]) => {
    const name = rename(key)
    return name === undefined ? [] : [[name, use] as const]
  })
  return parsePicks({ pins, uses: Object.fromEntries(uses) })
}

/** Pins from this device stay in front. A restored backup only fills free places. */
export function mergePicks(mine: Picks, other: Picks): Picks {
  const uses = { ...other.uses, ...mine.uses }
  for (const key of Object.keys(other.uses))
    if (mine.uses[key] && other.uses[key][1] > mine.uses[key][1]) uses[key] = other.uses[key]
  return parsePicks({ pins: [...mine.pins, ...other.pins], uses })
}
