import { essence, merge, pixelKey, TRASH_MS, type Art, type Backup, type Saved } from './backup'
import { parseProject } from './files'
import type { Pixels } from './matrix'
import { compile, uid, type Project } from './project'

export type Entry = {
  id: string
  name: string
  date: number
  count: number
  art: number
  preview: Pixels
  trashed?: number
}
/** Earlier states of a saved project. The project id "draft" collects replaced, unsaved drafts. */
export type Version = Omit<Entry, 'trashed' | 'art'> & { project: string; doc: string }
export const DRAFTS = 'draft'
export const MAX_VERSIONS = 10

const name = 'dotwave-projects'
const cards = 'cards'
const documents = 'documents'
const versions = 'versions'
const art = 'art'

function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, 2)
    request.onupgradeneeded = event => {
      const db = request.result
      if (event.oldVersion < 1) {
        // Keep browsing cheap even for libraries with hundreds of animations.
        db.createObjectStore(cards, { keyPath: 'id' })
        db.createObjectStore(documents)
      }
      db.createObjectStore(versions, { keyPath: 'id' }).createIndex('project', 'project')
      db.createObjectStore(art, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Close other Dotwave windows and try again.'))
  })
}
const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

/** Wait for the commit, not only for the last request. Await nothing but requests inside `run`. */
async function transaction<T>(
  names: string[],
  mode: IDBTransactionMode,
  run: (store: (name: string) => IDBObjectStore) => Promise<T>,
): Promise<T> {
  const db = await database()
  try {
    const tx = db.transaction(names, mode)
    const committed = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error || new Error('Storage operation was cancelled.'))
    })
    committed.catch(() => {})
    let result: T
    try {
      result = await run(store => tx.objectStore(store))
    } catch (e) {
      try {
        tx.abort()
      } catch {
        // It has already ended with this error.
      }
      throw e
    }
    await committed
    return result
  } finally {
    db.close()
  }
}
const stores = [cards, documents, versions]
type Store = (name: string) => IDBObjectStore

export async function savedProjects(): Promise<Entry[]> {
  const entries: Entry[] = await transaction([cards], 'readonly', store => done(store(cards).getAll()))
  const old = entries.filter(e => e.trashed && e.trashed < Date.now() - TRASH_MS)
  for (const entry of old) await eraseProject(entry.id)
  return entries.filter(e => !old.includes(e)).sort((a, b) => b.date - a.date)
}

const cardFor = (id: string, project: Project, date: number): Entry => ({
  id,
  name: project.name,
  date,
  count: project.messages.length,
  art: 0,
  preview: compile(project.messages[0], project.stride).frames[0],
})
async function keepVersion(store: Store, version: Version) {
  const all: Version[] = await done(store(versions).index('project').getAll(version.project))
  const same = essence(JSON.parse(version.doc))
  if (all.some(v => essence(JSON.parse(v.doc)) === same)) return
  store(versions).put(version)
  all.push(version)
  all.sort((a, b) => b.date - a.date)
  for (const old of all.slice(MAX_VERSIONS)) store(versions).delete(old.id)
}
async function current(store: Store, id: string): Promise<{ card: Entry; doc: string } | undefined> {
  const card: Entry | undefined = await done(store(cards).get(id))
  const doc = await done(store(documents).get(id))
  return card && typeof doc === 'string' ? { card, doc } : undefined
}

/** Save in place when `id` still exists. The replaced state stays available as a version. */
export async function saveProject(project: Project, id = uid()): Promise<Entry> {
  const doc = JSON.stringify(project)
  const card = cardFor(id, project, Date.now())
  await transaction(stores, 'readwrite', async store => {
    const old = await current(store, id)
    if (old && essence(JSON.parse(old.doc)) !== essence(project)) {
      const { name, date, count, preview } = old.card
      await keepVersion(store, { id: uid(), project: id, name, date, count, preview, doc: old.doc })
    }
    store(documents).put(doc, id)
    await done(store(cards).put(card))
  })
  return card
}
/** Remember a state that is about to be replaced without having been saved. */
export async function keepDraft(project: Project, link?: string) {
  const { name, date, count, preview } = cardFor('', project, Date.now())
  const doc = JSON.stringify(project)
  await transaction(stores, 'readwrite', async store => {
    const home = link && (await current(store, link)) ? link : DRAFTS
    await keepVersion(store, { id: uid(), project: home, name, date, count, preview, doc })
  })
}
export async function readCopy(id: string) {
  const json = await transaction([documents], 'readonly', store => done(store(documents).get(id)))
  if (typeof json !== 'string') throw new Error('This saved project is no longer available.')
  return parseProject(JSON.parse(json))
}
export async function projectVersions(project: string): Promise<Version[]> {
  const all: Version[] = await transaction([versions], 'readonly', store =>
    done(store(versions).index('project').getAll(project)),
  )
  return all.sort((a, b) => b.date - a.date)
}
export const readVersion = (version: Version) => parseProject(JSON.parse(version.doc))

export async function renameProject(id: string, title: string) {
  await transaction(stores, 'readwrite', async store => {
    const old = await current(store, id)
    if (!old) throw new Error('This saved project is no longer available.')
    store(documents).put(JSON.stringify({ ...JSON.parse(old.doc), name: title }), id)
    await done(store(cards).put({ ...old.card, name: title }))
  })
}
export async function duplicateProject(id: string) {
  const project = await readCopy(id)
  return saveProject({ ...project, name: (project.name + ' · copy').slice(0, 80) })
}
export async function trashProject(id: string, trashed: boolean) {
  await transaction([cards], 'readwrite', async store => {
    const card: Entry | undefined = await done(store(cards).get(id))
    if (!card) return
    delete card.trashed
    await done(store(cards).put(trashed ? { ...card, trashed: Date.now() } : card))
  })
}
export async function eraseProject(id: string) {
  await transaction(stores, 'readwrite', async store => {
    const keys = await done(store(versions).index('project').getAllKeys(id))
    for (const key of keys) store(versions).delete(key)
    store(documents).delete(id)
    await done(store(cards).delete(id))
  })
}

export async function readArt(): Promise<Art[]> {
  const items: Art[] = await transaction([art], 'readonly', store => done(store(art).getAll()))
  const old = items.filter(item => item.trashed && item.trashed < Date.now() - TRASH_MS)
  if (old.length) await eraseArt(old.map(item => item.id))
  return items.filter(item => !old.includes(item)).sort((a, b) => b.date - a.date)
}
export async function writeArt(items: Art[]) {
  if (!items.length) return
  await transaction([art], 'readwrite', async store => {
    for (const item of items) store(art).put(item)
  })
}
export async function eraseArt(ids: string[]) {
  await transaction([art], 'readwrite', async store => {
    for (const id of ids) store(art).delete(id)
  })
}
/** Version 1.0 kept a copy of the clipart inside every saved project. */
export async function artInProjects() {
  const docs = await transaction([documents], 'readonly', store => done(store(documents).getAll()))
  return docs.flatMap(doc => {
    try {
      return parseProject(JSON.parse(doc)).library
    } catch {
      return []
    }
  })
}

export async function allProjects(): Promise<Saved[]> {
  const list = (await savedProjects()).filter(card => !card.trashed)
  return Promise.all(
    list.map(async ({ id, name, date }) => ({ id, name, date, project: await readCopy(id) })),
  )
}
export async function restoreBackup(backup: Backup) {
  const count = { projects: 0, versions: 0, art: 0 }
  await transaction([...stores, art], 'readwrite', async store => {
    for (const entry of backup.projects) {
      const old = await current(store, entry.id)
      const action = merge(
        old && { ...entry, date: old.card.date, project: parseProject(JSON.parse(old.doc)) },
        entry,
      )
      const card = cardFor(entry.id, entry.project, entry.date)
      const doc = JSON.stringify(entry.project)
      if (action === 'version') {
        const { name, date, count: size, preview } = card
        await keepVersion(store, {
          id: uid(),
          project: entry.id,
          name,
          date,
          count: size,
          preview,
          doc,
        })
        count.versions++
        continue
      }
      if (action === 'skip') {
        if (old?.card.trashed) {
          const { trashed: _, ...kept } = old.card
          store(cards).put(kept)
          count.projects++
        }
        continue
      }
      if (old) {
        const { name, date, count: size, preview } = old.card
        await keepVersion(store, {
          id: uid(),
          project: entry.id,
          name,
          date,
          count: size,
          preview,
          doc: old.doc,
        })
      }
      store(documents).put(doc, entry.id)
      store(cards).put(card)
      count.projects++
    }
    const existing: Art[] = await done(store(art).getAll())
    const known = new Set(existing.map(item => pixelKey(item.frames)))
    for (const item of backup.art) {
      const key = pixelKey(item.frames)
      if (known.has(key)) continue
      known.add(key)
      store(art).put({ ...item, id: uid() })
      count.art++
    }
  })
  return count
}
