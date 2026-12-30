import { allProjects, keepDraft, readArt, restoreBackup, saveProject } from '../core/archive'
import { parseBackup, pixelKey, type Backup } from '../core/backup'
import { jsonBlob } from '../core/files'
import { errorText } from '../core/host'
import { renamePicks } from '../core/picks'
import type { Project } from '../core/project'
import { save as exportFile, type Ask, type Notify } from './common'
import type { ArtLibrary } from './useArt'
import { readSetting, writeSetting, type Editor } from './useEditor'
import type { QuickPicks } from './usePicks'

const PIXELS = 'pixels:'

export function useSaving(
  ed: Editor,
  art: ArtLibrary,
  picks: QuickPicks,
  notify: Notify,
  ask: (ask: Ask) => void,
) {
  const { current, settle } = ed
  async function store(name: string, link?: string) {
    const source = current.current.project
    const project = { ...source, name }
    try {
      const card = await saveProject(project, link)
      // Edits made in the meantime stay marked as unsaved.
      const latest = current.current.project
      settle(latest === source ? project : { ...latest, name }, card.id, latest === source)
      notify('Saved ' + name)
      void navigator.storage?.persist?.().catch(() => {})
      return true
    } catch (e) {
      notify('Could not save. Export the project instead. ' + errorText(e), true)
      return false
    }
  }
  const saveAs = () =>
    ask({
      title: ed.link ? 'Save as a new project' : 'Save project',
      initial: ed.project.name,
      accept: 'Save',
      action: name => void store(name),
    })
  return {
    save: () => (ed.link ? void store(ed.project.name, ed.link) : saveAs()),
    saveAs,
    /** Open another document. Unsaved work is kept as an earlier version, beyond undo and restarts. */
    open(project: Project, link?: string, active = 0, pristine = true) {
      if (ed.dirty) void keepDraft(current.current.project, ed.link).catch(() => {})
      ed.replace(project, link, active, pristine)
    },
    async backup() {
      try {
        const data: Backup = {
          format: 'dotwave-backup',
          version: 1,
          date: Date.now(),
          projects: await allProjects(),
          art: art.items,
          favorites: favorites(),
          picks: renamePicks(picks.value, key => {
            const own = art.items.find(item => item.id === key)
            return own ? PIXELS + pixelKey(own.frames) : key
          }),
          reader: readSetting('reader', '') || undefined,
        }
        const day = new Date().toLocaleDateString('sv')
        await exportFile('dotwave-backup-' + day + '.json', jsonBlob(data), notify)
      } catch (e) {
        notify(errorText(e), true)
      }
    },
    async restore(input: unknown) {
      const backup = parseBackup(input)
      const count = await restoreBackup(backup)
      await art.reload()
      if (backup.picks) {
        const own = new Map((await readArt()).map(item => [PIXELS + pixelKey(item.frames), item.id]))
        picks.absorb(renamePicks(backup.picks, key => (key.startsWith(PIXELS) ? own.get(key) : key)))
      }
      writeSetting('favorites', JSON.stringify([...new Set([...favorites(), ...backup.favorites])]))
      if (backup.reader && !readSetting('reader', '')) writeSetting('reader', backup.reader)
      const parts = [
        [count.projects, 'project', 'projects'],
        [count.versions, 'older version', 'older versions'],
        [count.art, 'design', 'designs'],
      ] as const
      const added = parts.filter(([n]) => n).map(([n, one, many]) => n + ' ' + (n === 1 ? one : many))
      notify(added.length ? 'Restored ' + added.join(', ') : 'Everything in this backup is already here')
    },
  }
}
export type Saving = ReturnType<typeof useSaving>

export function favorites(): string[] {
  try {
    const saved = JSON.parse(readSetting('favorites', '[]'))
    return Array.isArray(saved) ? saved.filter(f => typeof f === 'string') : []
  } catch {
    return []
  }
}
