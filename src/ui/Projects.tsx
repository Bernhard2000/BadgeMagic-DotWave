import { useEffect, useState } from 'react'
import {
  Archive,
  ArrowLeft,
  Copy,
  Download,
  FolderOpen,
  HardDriveDownload,
  HardDriveUpload,
  History,
  ListPlus,
  MoreHorizontal,
  PencilLine,
  Plus,
  RotateCcw,
  Save,
  SaveAll,
  Trash2,
} from 'lucide-react'
import {
  DRAFTS,
  duplicateProject,
  eraseProject,
  projectVersions,
  readCopy,
  readVersion,
  renameProject,
  savedProjects,
  trashProject,
  type Entry,
  type Version,
} from '../core/archive'
import { cleanName, jsonBlob, readJson } from '../core/files'
import { errorText } from '../core/host'
import type { Pixels } from '../core/matrix'
import { compile, label, uid, type Project } from '../core/project'
import { Button, Dialog, FileButton, Menu, Prompt, save, Select, type Ask, type Notify } from './common'
import { Matrix } from './Matrix'
import { readSetting, writeSetting, type Editor } from './useEditor'
import type { Saving } from './useSaving'
import './projects.css'

type View =
  | { kind: 'list' }
  | { kind: 'trash' }
  | { kind: 'versions'; card?: Entry; versions: Version[] }
  | { kind: 'messages'; card: Entry; project: Project }

const when = (date: number) =>
  new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
const messages = (count: number) => count + (count === 1 ? ' message' : ' messages')

function Row({
  name,
  preview,
  color,
  lines,
  open = false,
  children,
}: {
  name: string
  preview: Pixels
  color: string
  lines: string[]
  open?: boolean
  children: React.ReactNode
}) {
  return (
    <div className="record">
      <div className="record-screen">
        <Matrix mini pixels={preview} name={name + ' cover'} color={color} />
      </div>
      <div className="record-name">
        <b>{name}</b>
        {lines.map((line, i) => (
          <small key={i}>{line}</small>
        ))}
        {open && <small className="opened">Open now</small>}
      </div>
      <div className="record-actions">{children}</div>
    </div>
  )
}

export function Projects({
  ed,
  saving,
  close,
  color,
  notify,
}: {
  ed: Editor
  saving: Saving
  close: () => void
  color: string
  notify: Notify
}) {
  const [entries, show] = useState<Entry[]>([])
  const [drafts, setDrafts] = useState(0)
  const [view, setView] = useState<View>({ kind: 'list' })
  const [search, query] = useState('')
  const [sort, setSort] = useState(() => readSetting('sort', 'date'))
  const [error, warn] = useState('')
  const [ask, setAsk] = useState<Ask | null>(null)
  const [busy, setBusy] = useState(false)
  const [ready, setReady] = useState(false)
  const kept = entries.filter(card => !card.trashed)
  const trash = entries.filter(card => card.trashed)
  const filtered = kept.filter(item =>
    item.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
  )
  if (sort === 'name')
    filtered.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))

  async function refresh() {
    show(await savedProjects())
    setDrafts((await projectVersions(DRAFTS)).length)
    setReady(true)
  }
  useEffect(() => {
    refresh().catch(e => warn('Local storage is unavailable. Use Export project. ' + errorText(e)))
  }, [ed.link, ed.dirty])
  async function operation(run: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    warn('')
    try {
      await run()
    } catch (e) {
      warn(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const change = (run: () => Promise<unknown>) => void operation(async () => (await run(), refresh()))
  const open = (card: Entry) =>
    void operation(async () => {
      saving.open(await readCopy(card.id), card.id)
      close()
      notify('Opened ' + card.name + ' · Undo restores the previous project')
    })
  const showVersions = (card?: Entry) =>
    void operation(async () =>
      setView({ kind: 'versions', card, versions: await projectVersions(card?.id ?? DRAFTS) }),
    )
  const remove = (card: Entry) =>
    change(async () => {
      await trashProject(card.id, true)
      notify('Moved ' + card.name + ' to the trash')
    })
  const linked = entries.find(card => card.id === ed.link && !card.trashed)
  const back = (
    <Button icon={ArrowLeft} className="small" onClick={() => setView({ kind: 'list' })}>
      All projects
    </Button>
  )

  return (
    <Dialog wide title="Saved projects" icon={Archive} className="projects" close={close} locked={busy}>
      <section>
        <div className="store-copy">
          <div>
            <b>{ed.project.name}</b>
            <small>
              {linked
                ? ed.dirty
                  ? 'Unsaved changes since ' + when(linked.date)
                  : 'Saved · ' + when(linked.date)
                : 'Not saved as a project yet'}
            </small>
          </div>
          <Button
            className="primary"
            icon={Save}
            disabled={!ready || (!!linked && !ed.dirty)}
            onClick={saving.save}
          >
            Save
          </Button>
          {linked && (
            <Button className="outline" icon={SaveAll} disabled={!ready} onClick={saving.saveAs}>
              Save as new
            </Button>
          )}
        </div>
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
        )}
        {view.kind === 'list' && (
          <>
            <div className="saved-top">
              <b>On this device · {kept.length}</b>
              <div>
                {(kept.length > 3 || search) && (
                  <input
                    className="field"
                    type="search"
                    aria-label="Search projects"
                    value={search}
                    placeholder="Search projects"
                    onChange={e => query(e.target.value)}
                  />
                )}
                {kept.length > 1 && (
                  <Select
                    label="Sort projects"
                    value={sort}
                    options={[
                      ['date', 'Newest first'],
                      ['name', 'By name'],
                    ]}
                    change={value => {
                      setSort(value)
                      writeSetting('sort', value)
                    }}
                  />
                )}
              </div>
            </div>
            <div className="project-list">
              {ready && !filtered.length && (
                <div className="no-records">
                  {search ? 'No matching projects.' : 'Save this project to keep it here.'}
                </div>
              )}
              {filtered.map(card => (
                <Row
                  key={card.id}
                  name={card.name}
                  preview={card.preview}
                  color={color}
                  lines={[when(card.date), messages(card.count)]}
                  open={card.id === ed.link}
                >
                  <Button
                    icon={FolderOpen}
                    className="outline"
                    label={'Open ' + card.name}
                    disabled={busy}
                    onClick={() => open(card)}
                  >
                    Open
                  </Button>
                  <Menu
                    icon={MoreHorizontal}
                    label={'More for ' + card.name}
                    options={[
                      {
                        text: 'Rename',
                        icon: PencilLine,
                        run: () =>
                          setAsk({
                            title: 'Rename project',
                            initial: card.name,
                            accept: 'Rename',
                            action: name =>
                              change(async () => {
                                await renameProject(card.id, name)
                                if (card.id === ed.link)
                                  ed.settle({ ...ed.project, name }, ed.link, !ed.dirty)
                              }),
                          }),
                      },
                      {
                        text: 'Duplicate',
                        icon: Copy,
                        run: () => change(() => duplicateProject(card.id)),
                      },
                      {
                        text: 'Take messages',
                        icon: ListPlus,
                        run: () =>
                          void operation(async () =>
                            setView({ kind: 'messages', card, project: await readCopy(card.id) }),
                          ),
                      },
                      { text: 'Earlier versions', icon: History, run: () => showVersions(card) },
                      {
                        text: 'Export file',
                        icon: Download,
                        run: () =>
                          void operation(async () =>
                            save(
                              cleanName(card.name) + '.dotwave.json',
                              jsonBlob(await readCopy(card.id)),
                              notify,
                            ),
                          ),
                      },
                      null,
                      { text: 'Move to trash', icon: Trash2, danger: true, run: () => remove(card) },
                    ]}
                  />
                </Row>
              ))}
            </div>
            <div className="project-extras">
              {!!drafts && (
                <Button icon={History} onClick={() => showVersions()}>
                  Unsaved drafts · {drafts}
                </Button>
              )}
              {!!trash.length && (
                <Button icon={Trash2} onClick={() => setView({ kind: 'trash' })}>
                  Trash · {trash.length}
                </Button>
              )}
            </div>
          </>
        )}
        {view.kind === 'trash' && (
          <>
            <div className="saved-top">
              <b>Trash</b>
              {back}
            </div>
            <p>Projects are deleted for good after 30 days.</p>
            <div className="project-list">
              {trash.map(card => (
                <Row
                  key={card.id}
                  name={card.name}
                  preview={card.preview}
                  color={color}
                  lines={['Deleted ' + when(card.trashed!), messages(card.count)]}
                >
                  <Button
                    icon={RotateCcw}
                    className="outline"
                    label={'Restore ' + card.name}
                    onClick={() => change(() => trashProject(card.id, false))}
                  >
                    Restore
                  </Button>
                  <Button
                    icon={Trash2}
                    className="danger"
                    label={'Delete ' + card.name + ' for good'}
                    onClick={() =>
                      setAsk({
                        title: 'Delete for good?',
                        description: card.name + ' and its earlier versions cannot be restored.',
                        accept: 'Delete',
                        danger: true,
                        action: () => change(() => eraseProject(card.id)),
                      })
                    }
                  />
                </Row>
              ))}
              {!trash.length && <div className="no-records">The trash is empty.</div>}
            </div>
          </>
        )}
        {view.kind === 'versions' && (
          <>
            <div className="saved-top">
              <b>{view.card ? 'Earlier versions of ' + view.card.name : 'Unsaved drafts'}</b>
              {back}
            </div>
            <p>
              {view.card
                ? 'Dotwave keeps the last ten states you replaced by saving. Opening one changes nothing until you save.'
                : 'Drafts you replaced without saving. Dotwave keeps the last ten.'}
            </p>
            <div className="project-list">
              {view.versions.map(version => (
                <Row
                  key={version.id}
                  name={version.name}
                  preview={version.preview}
                  color={color}
                  lines={[when(version.date), messages(version.count)]}
                >
                  <Button
                    icon={FolderOpen}
                    className="outline"
                    label={'Open version from ' + when(version.date)}
                    onClick={() =>
                      void operation(async () => {
                        saving.open(readVersion(version), view.card?.id, 0, false)
                        close()
                        notify('Opened an earlier version · Save to keep it')
                      })
                    }
                  >
                    Open
                  </Button>
                </Row>
              ))}
              {!view.versions.length && (
                <div className="no-records">Save a changed project to create its first version.</div>
              )}
            </div>
          </>
        )}
        {view.kind === 'messages' && (
          <>
            <div className="saved-top">
              <b>Messages in {view.card.name}</b>
              {back}
            </div>
            <p>
              Copy single messages into the open project. {8 - ed.project.messages.length} slots are free.
            </p>
            <div className="project-list">
              {view.project.messages.map((message, i) => (
                <Row
                  key={message.id}
                  name={label(message)}
                  preview={compile(message, view.project.stride).frames[0]}
                  color={color}
                  lines={['Message ' + (i + 1)]}
                >
                  <Button
                    icon={Plus}
                    className="outline"
                    label={'Add ' + label(message)}
                    disabled={ed.project.messages.length === 8}
                    onClick={() => {
                      if (ed.add({ ...message, id: uid() })) notify('Added ' + label(message))
                    }}
                  >
                    Add
                  </Button>
                </Row>
              ))}
            </div>
          </>
        )}
      </section>
      <footer>
        <span>A backup holds every project, your art and your long text.</span>
        <FileButton
          label="Restore backup"
          icon={HardDriveUpload}
          className="outline"
          accept=".json,application/json"
          open={file =>
            void operation(async () => {
              await saving.restore(await readJson(file))
              await refresh()
            })
          }
        >
          Restore
        </FileButton>
        <Button icon={HardDriveDownload} className="outline" onClick={() => void operation(saving.backup)}>
          Back up all
        </Button>
      </footer>
      {ask && <Prompt ask={ask} close={() => setAsk(null)} />}
    </Dialog>
  )
}
