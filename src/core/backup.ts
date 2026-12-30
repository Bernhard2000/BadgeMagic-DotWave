import { parseClips, parseProject, record } from './files'
import type { Pixels } from './matrix'
import { parsePicks, type Picks } from './picks'
import { MAX_CLIPS, uid, type Clip, type Project } from './project'

/** Clipart belongs to the device, not to one project. */
export type Art = Clip & { group: string; date: number; trashed?: number }
export type Saved = { id: string; name: string; date: number; project: Project }
export type Backup = {
  format: 'dotwave-backup'
  version: 1
  date: number
  projects: Saved[]
  art: Art[]
  favorites: string[]
  /** Own designs are named by their pixels here. */
  picks?: Picks
  reader?: string
}
export const TRASH_MS = 30 * 86_400_000
export const pixelKey = (frames: Pixels[]) => frames.map(f => f.join('.')).join('|')
/** Compare documents without the ids that every import assigns again. */
export const essence = (value: unknown) =>
  JSON.stringify(value, (key, part) => (key === 'id' || part === undefined ? undefined : part))

/** Add only designs whose pixels are new. An automatic import must not bring back deleted art. */
export function newArt(existing: Art[], clips: Clip[], group = '', now = Date.now()): Art[] {
  const known = new Set(existing.map(item => pixelKey(item.frames)))
  const added: Art[] = []
  for (const clip of clips) {
    const key = pixelKey(clip.frames)
    if (known.has(key)) continue
    known.add(key)
    // Keep the given order when sorting by date, newest first.
    const { name, frames, speed } = clip
    added.push({ id: uid(), name, frames, speed, group, date: now - added.length })
  }
  return added
}

const date = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.min(value, Date.now()) : Date.now()
export function parseBackup(input: unknown): Backup {
  const data = record(input)
  if (data.format !== 'dotwave-backup' || data.version !== 1) throw new Error('Choose a Dotwave backup.')
  if (!Array.isArray(data.projects) || data.projects.length > 2000 || !Array.isArray(data.art))
    throw new Error('This backup is damaged.')
  const clips = parseClips(data.art, MAX_CLIPS, 0)
  return {
    format: 'dotwave-backup',
    version: 1,
    date: date(data.date),
    projects: data.projects.map(value => {
      const entry = record(value)
      const project = parseProject(entry.project)
      if (typeof entry.id !== 'string' || !/^[\w-]{1,80}$/.test(entry.id))
        throw new Error('This backup is damaged.')
      return { id: entry.id, name: project.name, date: date(entry.date), project }
    }),
    art: clips.map((clip, i) => {
      const { group, date: at } = record((data.art as unknown[])[i])
      return { ...clip, group: typeof group === 'string' ? group.slice(0, 40) : '', date: date(at) }
    }),
    favorites: Array.isArray(data.favorites) ? data.favorites.filter(f => typeof f === 'string') : [],
    picks: data.picks === undefined ? undefined : parsePicks(data.picks),
    reader: typeof data.reader === 'string' ? data.reader : undefined,
  }
}

/** Nothing is ever lost: the newer document becomes current and the other one joins its versions. */
export function merge(existing: Saved | undefined, incoming: Saved): 'add' | 'skip' | 'replace' | 'version' {
  if (!existing) return 'add'
  if (essence(existing.project) === essence(incoming.project)) return 'skip'
  return incoming.date > existing.date ? 'replace' : 'version'
}
