import { useEffect, useState } from 'react'
import { Archive, Download, FolderOpen, Save, Trash2 } from 'lucide-react'
import { readCopy, removeCopy, saveCopy, savedProjects, type Entry } from '../core/archive'
import { cleanName, jsonBlob } from '../core/files'
import { errorText } from '../core/host'
import { Button, Dialog, save, type Notify } from './common'
import { Matrix } from './Matrix'
import type { Editor } from './useEditor'
import './projects.css'

export function Projects({
  ed,
  close,
  color,
  notify,
}: {
  ed: Editor
  close: () => void
  color: string
  notify: Notify
}) {
  const [name, rename] = useState(ed.project.name)
  const [entries, show] = useState<Entry[]>([])
  const [search, query] = useState('')
  const [error, warn] = useState('')
  const [confirm, ask] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const filtered = entries.filter(item =>
    item.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  )
  useEffect(() => {
    savedProjects()
      .then(records => {
        show(records)
        setReady(true)
      })
      .catch(e => warn('Local storage is unavailable. Use Export project. ' + errorText(e)))
  }, [])
  async function operation(run: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    warn('')
    ask(undefined)
    try {
      await run()
    } catch (e) {
      warn(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  async function store() {
    const card = await saveCopy(ed.project, ed.compiled[0].frames[0], name)
    show([card, ...entries])
    query('')
    notify('Saved ' + card.name + ' on this device')
  }
  async function open(card: Entry) {
    ed.edit(await readCopy(card.id), '', 0, 0)
    close()
    notify('Opened ' + card.name + ' · Undo restores the previous project')
  }
  async function download(card: Entry) {
    await save(cleanName(card.name) + '.dotwave.json', jsonBlob(await readCopy(card.id)), notify)
  }
  async function remove(card: Entry) {
    await removeCopy(card.id)
    show(entries.filter(c => c.id !== card.id))
  }
  return (
    <Dialog wide title="Saved projects" icon={Archive} className="projects" close={close} locked={busy}>
      <section>
        <form
          className="store-copy"
          onSubmit={e => {
            e.preventDefault()
            void operation(store)
          }}
        >
          <input
            aria-label="Saved project name"
            className="field"
            placeholder="Name this version"
            required
            value={name}
            maxLength={80}
            onChange={e => rename(e.target.value)}
          />
          <Button type="submit" className="primary" icon={Save} disabled={!ready || busy || !name.trim()}>
            Save a copy
          </Button>
        </form>
        <p>
          Save the current messages and custom clipart on this device. Each copy is separate from the
          autosaved draft.
        </p>
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
        <div className="saved-top">
          <b>On this device · {entries.length}</b>
          {(entries.length > 3 || search) && (
            <input
              className="field"
              type="search"
              aria-label="Search projects"
              value={search}
              placeholder="Search projects"
              onChange={e => {
                query(e.target.value)
                ask(undefined)
              }}
            />
          )}
        </div>
        <div className="project-list">
          {ready && !filtered.length && (
            <div className="no-records">{search ? 'No matching projects.' : 'No saved copies yet.'}</div>
          )}
          {filtered.map(card => (
            <div className="record" key={card.id}>
              <div className="record-screen">
                <Matrix mini pixels={card.preview} name={card.name + ' cover'} color={color} />
              </div>
              <div className="record-name">
                <b>{card.name}</b>
                <small>
                  {new Date(card.date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                </small>
                <small>
                  {card.count} {card.count === 1 ? 'message' : 'messages'} · {card.art} custom designs
                </small>
              </div>
              <div className="record-actions">
                {confirm === card.id ? (
                  <>
                    <Button onClick={() => ask(undefined)}>Cancel</Button>
                    <Button className="destructive" onClick={() => void operation(() => remove(card))}>
                      Delete copy
                    </Button>
                  </>
                ) : (
                  <>
                    <Button
                      icon={Trash2}
                      label={'Delete ' + card.name}
                      disabled={busy}
                      onClick={() => ask(card.id)}
                    />
                    <Button
                      icon={Download}
                      label={'Export ' + card.name}
                      disabled={busy}
                      onClick={() => void operation(() => download(card))}
                    />
                    <Button
                      icon={FolderOpen}
                      className="outline"
                      label={'Open ' + card.name}
                      disabled={busy}
                      onClick={() => void operation(() => open(card))}
                    >
                      Open
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
      <footer>
        <span>Export a file to move a project to another device. Long text has its own draft.</span>
      </footer>
    </Dialog>
  )
}
