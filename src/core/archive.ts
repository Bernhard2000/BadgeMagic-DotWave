import { parseProject } from './files'
import type { Pixels } from './matrix'
import { uid, type Project } from './project'

export type Entry = { id: string; name: string; date: number; count: number; art: number; preview: Pixels }
const name = 'dotwave-projects'
const cards = 'cards'
const documents = 'documents'

function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => {
      // Keep browsing cheap even for libraries with hundreds of animations.
      request.result.createObjectStore(cards, { keyPath: 'id' })
      request.result.createObjectStore(documents)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function transaction<T>(
  names: string[],
  mode: IDBTransactionMode,
  run: (tx: IDBTransaction) => IDBRequest<T>,
): Promise<T> {
  const db = await database()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(names, mode)
      tx.onabort = () => reject(tx.error || new Error('Storage operation was cancelled.'))
      const result = run(tx)
      tx.oncomplete = () => resolve(result.result)
    })
  } finally {
    db.close()
  }
}

export async function savedProjects(): Promise<Entry[]> {
  const entries: Entry[] = await transaction([cards], 'readonly', tx => tx.objectStore(cards).getAll())
  return entries.sort((a, b) => b.date - a.date)
}
export async function saveCopy(project: Project, preview: Pixels, name: string) {
  const title = name.trim().slice(0, 80)
  if (!title) throw new Error('Choose a project name.')
  const card: Entry = {
    id: uid(),
    name: title,
    date: Date.now(),
    count: project.messages.length,
    art: project.library.length,
    preview,
  }
  const doc = JSON.stringify({ ...project, name: title })
  await transaction([cards, documents], 'readwrite', tx => {
    tx.objectStore(documents).add(doc, card.id)
    return tx.objectStore(cards).add(card)
  })
  return card
}
export async function readCopy(id: string) {
  const json = await transaction([documents], 'readonly', tx => tx.objectStore(documents).get(id))
  if (typeof json !== 'string') throw new Error('This saved project is no longer available.')
  return parseProject(JSON.parse(json))
}
export async function removeCopy(id: string) {
  await transaction([cards, documents], 'readwrite', tx => {
    tx.objectStore(documents).delete(id)
    return tx.objectStore(cards).delete(id)
  })
}
