import { useCallback, useEffect, useRef, useState } from 'react'
import { artInProjects, eraseArt, readArt, writeArt } from '../core/archive'
import { newArt, pixelKey, type Art } from '../core/backup'
import { errorText } from '../core/host'
import { MAX_CLIPS, type Clip } from '../core/project'
import type { Notify } from './common'
import { readSetting, writeSetting, type Editor } from './useEditor'

/** The device-wide clipart library. Projects from version 1.0 hand over the art they contain. */
export function useArt(ed: Editor, notify: Notify) {
  const [all, show] = useState<Art[]>([])
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const items = useRef(all)
  const set = (next: Art[]) => {
    items.current = next.sort((a, b) => b.date - a.date)
    show([...items.current])
  }
  const reload = useCallback(async () => {
    try {
      set(await readArt())
      if (readSetting('art', '') !== '2') {
        const found = newArt(items.current, await artInProjects())
        await writeArt(found)
        set([...items.current, ...found])
        writeSetting('art', '2')
      }
      setReady(true)
    } catch (e) {
      setError('Your clipart library is unavailable. ' + errorText(e))
    }
  }, [])
  useEffect(() => void reload(), [reload])

  const { project, link, dirty, settle, current } = ed
  useEffect(() => {
    // Leave the art in its project until it has safely reached the library.
    if (!ready || !project.library.length) return
    const found = newArt(items.current, project.library, link ? '' : project.name.slice(0, 40))
    writeArt(found).then(
      () => {
        set([...items.current, ...found])
        if (current.current.project === project) settle({ ...project, library: [] }, link, !dirty)
      },
      e => notify('Could not store the art from this project. ' + errorText(e), true),
    )
  }, [ready, project])

  /** Apply a change only after it was stored. */
  async function store(changed: Art[]) {
    await writeArt(changed)
    const ids = new Set(changed.map(item => item.id))
    set([...items.current.filter(item => !ids.has(item.id)), ...changed])
  }
  return {
    items: all.filter(item => !item.trashed),
    trash: all.filter(item => item.trashed),
    ready,
    error,
    reload,
    /** Returns the stored designs, including ones that were already here or are brought back. */
    async add(clips: Clip[], group = ''): Promise<Art[]> {
      const added = newArt(items.current, clips, group)
      const keys = new Set(clips.map(clip => pixelKey(clip.frames)))
      const back = items.current
        .filter(item => item.trashed && keys.has(pixelKey(item.frames)))
        .map(({ trashed: _, ...item }) => item)
      if (items.current.filter(item => !item.trashed).length + added.length + back.length > MAX_CLIPS)
        throw new Error('Your library can hold ' + MAX_CLIPS + ' designs. Delete some first.')
      await store([...added, ...back])
      return items.current.filter(item => keys.has(pixelKey(item.frames)))
    },
    update: (ids: string[], change: Partial<Art>) =>
      store(items.current.filter(item => ids.includes(item.id)).map(item => ({ ...item, ...change }))),
    duplicate: async (item: Clip, name: string) => {
      const copy: Art = {
        ...item,
        id: newArt([], [item])[0].id,
        name,
        group: (item as Art).group ?? '',
        date: Date.now(),
      }
      delete copy.trashed
      await store([copy])
      return copy
    },
    restore: (ids: string[]) =>
      store(items.current.filter(item => ids.includes(item.id)).map(({ trashed: _, ...item }) => item)),
    async erase(ids: string[]) {
      await eraseArt(ids)
      set(items.current.filter(item => !ids.includes(item.id)))
    },
  }
}
export type ArtLibrary = ReturnType<typeof useArt>
