import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bookmark,
  Camera,
  CheckSquare,
  Copy,
  Download,
  FileDown,
  FolderInput,
  Film,
  Heart,
  ImagePlus,
  Images,
  MoreHorizontal,
  Pencil,
  PencilLine,
  Plus,
  RotateCcw,
  Search,
  Stamp,
  Trash2,
  Type,
} from 'lucide-react'
import { icons } from '../art'
import { designs, quickPicks, searchTerms } from '../core/examples'
import { cleanName, pack, parseLibrary, readJson } from '../core/files'
import { errorText } from '../core/host'
import { HEIGHT, trim, type Pixels } from '../core/matrix'
import { openArt, parseBadgeArt, type MediaSource } from '../core/media'
import { artMessage, uid, type Clip } from '../core/project'
import { animationMs } from '../core/motion'
import { Button, Dialog, FileButton, Menu, Prompt, save, Select, type Ask, type Notify } from './common'
import { ArtExport, ImageImport } from './MediaDialogs'
import { Matrix } from './Matrix'
import type { ArtLibrary } from './useArt'
import { writeSetting, type Editor } from './useEditor'
import { favorites } from './useSaving'
import './library.css'

type Item = Clip & { category: string; inline?: string; user?: boolean; group?: string }
const GROUP = 'group:'
const catalog: Item[] = designs()
const categories = Array.from(new Set(icons.map(i => i.category))).sort()
const favKey = (item: Item) => (item.user ? 'custom-' + item.name + item.frames[0].join('.') : item.id)

function PixelMark({ columns }: { columns: Pixels }) {
  const shape = useMemo(() => {
    let d = ''
    for (let x = 0; x < columns.length; x++)
      for (let y = 0; y < HEIGHT; y++) if (columns[x] & (1 << y)) d += 'M' + x + ' ' + y + 'h1v1h-1z'
    return d
  }, [columns])
  return (
    <svg className="pixel-mark" viewBox={'0 0 ' + columns.length + ' 11'} aria-hidden="true">
      <path d={shape} fill="currentColor" shapeRendering="crispEdges" />
    </svg>
  )
}

function Artwork({ item, color, stride }: { item: Item; color: string; stride: 44 | 48 }) {
  const [index, set] = useState(0)
  useEffect(() => {
    if (item.frames.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const t = setInterval(() => set(i => (i + 1) % item.frames.length), animationMs(item.speed ?? 7, stride))
    return () => clearInterval(t)
  }, [item, stride])
  return <Matrix name={item.name} color={color} pixels={item.frames[index] ?? item.frames[0]} />
}

export function Library({
  ed,
  art,
  incoming,
  draw,
  camera,
  close,
  color,
  notify,
  insert,
  stamp,
}: {
  ed: Editor
  art: ArtLibrary
  incoming?: File
  draw: (item: Clip) => boolean
  camera: boolean
  close: () => void
  color: string
  notify: Notify
  insert: (item: string | Clip) => void
  stamp: (p: Pixels) => void
}) {
  const { project, message } = ed
  const [category, setCategory] = useState('All')
  const [search, query] = useState('')
  const [selected, choose] = useState('coffee')
  const [fav, setFav] = useState(favorites)
  const [source, setSource] = useState<{ image: MediaSource; name: string }>()
  const [exporting, setExport] = useState<Clip>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [marked, mark] = useState<string[] | null>(null)
  const scroll = useRef<HTMLDivElement>(null)
  const all = useMemo<Item[]>(
    () => [...art.items.map(item => ({ ...item, user: true, category: 'My art' })), ...catalog],
    [art.items],
  )
  const visible = useMemo(() => {
    const shortcut = /^:([a-z0-9-]+):$/.exec(search.trim().toLowerCase())?.[1]
    const q = search.trim().toLowerCase().replace(/[-: ]/g, '')
    return all.filter(
      i =>
        (category === 'All' ||
          category === i.category ||
          (category.startsWith(GROUP) && i.user && i.group === category.slice(GROUP.length)) ||
          (category === 'Favorites' && fav.includes(favKey(i))) ||
          (category === 'Icons' && i.inline)) &&
        (!q || (shortcut ? i.id === shortcut : searchTerms(i).includes(q))),
    )
  }, [all, category, fav, search])
  const featured =
    category === 'All' && !search ? quickPicks.map(id => visible.find(i => i.id === id)!).filter(Boolean) : []
  const item = visible.find(i => i.id === selected) ?? featured[0] ?? visible[0]
  const groups = Array.from(new Set(art.items.map(i => i.group).filter(Boolean))).sort()
  const mine = category === 'My art' || category.startsWith(GROUP)
  const picked = marked?.filter(id => visible.some(i => i.id === id)) ?? []
  useEffect(() => {
    if (!mine) mark(null)
  }, [mine])
  useEffect(() => {
    if (incoming) void importFile(incoming)
  }, [incoming])
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0
  }, [category, search])
  const pinned = item && fav.includes(favKey(item))
  const togglePin = () => {
    const key = favKey(item)
    const next = pinned ? fav.filter(s => s !== key) : [...fav, key]
    setFav(next)
    writeSetting('favorites', JSON.stringify(next))
  }
  async function change(run: () => Promise<unknown>) {
    try {
      await run()
      setError('')
    } catch (e) {
      setError(errorText(e))
    }
  }
  const include = (entries: Clip[], group = '') =>
    change(async () => {
      const added = await art.add(entries, group)
      setCategory('My art')
      query('')
      choose(added[0].id)
    })
  const discard = (ids: string[]) =>
    change(async () => {
      await art.update(ids, { trashed: Date.now() })
      mark(null)
      notify(ids.length === 1 ? 'Moved to the trash' : 'Moved ' + ids.length + ' designs to the trash')
    })
  const collect = (ids: string[], group = '') =>
    setAsk({
      title: 'Move to collection',
      description: groups.length
        ? 'Collections: ' + groups.join(', ')
        : 'Collections group your own designs, for example by event.',
      initial: group,
      accept: 'Move',
      action: name =>
        change(async () => {
          await art.update(ids, { group: name.slice(0, 40) })
          mark(null)
          setCategory(GROUP + name.slice(0, 40))
        }),
      ...(groups.length && ids.some(id => art.items.find(i => i.id === id)?.group)
        ? {
            other: {
              text: 'No collection',
              action: () => change(() => art.update(ids, { group: '' }).then(() => mark(null))),
            },
          }
        : {}),
    })
  async function importFile(file: File, title?: string) {
    setBusy(true)
    setError('')
    const name = title || cleanName(file.name.replace(/\.[^.]*$/, ''))
    try {
      if (file.name.toLowerCase().endsWith('.json') || file.type === 'application/json') {
        const data = await readJson(file)
        if (Array.isArray(data)) await include([{ id: uid(), name, frames: [parseBadgeArt(data)] }])
        else await include(parseLibrary(data), cleanName(name.replace(/\.art$/, '')).slice(0, 40))
      } else setSource({ image: await openArt(file, project.stride), name })
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  function card(i: Item) {
    return (
      <button
        key={i.id}
        type="button"
        className={'art-tile' + (!i.inline ? ' scene' : '')}
        aria-pressed={marked ? marked.includes(i.id) : i === item}
        onClick={() => {
          if (marked) mark(marked.includes(i.id) ? marked.filter(id => id !== i.id) : [...marked, i.id])
          else choose(i.id)
        }}
        title={i.name}
        aria-label={i.name}
      >
        <PixelMark columns={i.inline ? trim(i.frames[0]) : i.frames[0]} />
        <span>{i.name}</span>
        {fav.includes(favKey(i)) && <Heart size={11} className="favorite-mark" />}
      </button>
    )
  }
  return (
    <Dialog wide title="Clipart library" icon={Images} close={close} className="library">
      <section>
        <div className="art-filter">
          <div className="search-field">
            <Search size={17} />
            <input
              className="field"
              placeholder={'Search ' + all.length + ' designs'}
              type="search"
              value={search}
              aria-label="Search clipart"
              onChange={e => query(e.target.value)}
            />
          </div>
          <Select
            label="Clipart category"
            value={category}
            options={[
              ...['All', 'Icons', 'Scenes', 'My art', 'Favorites', ...categories].map(
                c => [c, c === 'All' ? 'All categories' : c] as const,
              ),
              ...groups.map(g => [GROUP + g, 'My art · ' + g] as const),
            ]}
            change={setCategory}
          />
          <FileButton
            label="Import clipart"
            icon={ImagePlus}
            className="outline"
            accept="image/png,image/jpeg,image/gif,image/webp,.json,application/json"
            open={importFile}
          >
            Import
          </FileButton>
          {camera && (
            <FileButton
              label="Photograph artwork"
              icon={Camera}
              className="outline"
              accept="image/*"
              camera
              open={file => importFile(file, 'Camera drawing')}
            />
          )}
        </div>
        <div className="art-tabs">
          {['All', 'Scenes', 'Favorites', 'My art'].map((text, index) => {
            const I = [Images, Film, Heart, Bookmark][index]
            return (
              <Button
                key={text}
                icon={I}
                aria-pressed={category === text}
                onClick={() => {
                  setCategory(text)
                  query('')
                }}
              >
                {text}
                {index === 3 && <span>{art.items.length}</span>}
              </Button>
            )
          })}
          <span className="spacer" />
          <Button
            className="small"
            icon={FileDown}
            label="Export visible designs as a clipart pack"
            disabled={!visible.length}
            onClick={() =>
              void save(
                'dotwave-' + cleanName(category.replace(GROUP, '')) + '.art.json',
                pack(visible.map(({ id, name, frames, speed }) => ({ id, name, frames, speed }))),
                notify,
              )
            }
          >
            Save pack
          </Button>
        </div>
        {(error || art.error) && (
          <p className="warning" role="alert">
            {error || art.error}
          </p>
        )}
        {mine && (
          <div className="art-groups">
            {[['My art', 'All'], ...groups.map(g => [GROUP + g, g])].map(([id, text]) => (
              <button key={id} type="button" aria-pressed={category === id} onClick={() => setCategory(id)}>
                {text}
              </button>
            ))}
            <span className="spacer" />
            {!!art.trash.length && (
              <Menu
                className="small"
                label="Deleted designs"
                icon={Trash2}
                options={[
                  ...art.trash.slice(0, 7).map(i => ({
                    text: 'Restore ' + i.name,
                    icon: RotateCcw,
                    run: () => void change(() => art.restore([i.id])),
                  })),
                  null,
                  {
                    text: 'Restore all ' + art.trash.length,
                    icon: RotateCcw,
                    run: () => void change(() => art.restore(art.trash.map(i => i.id))),
                  },
                  {
                    text: 'Empty trash',
                    icon: Trash2,
                    danger: true,
                    run: () => void change(() => art.erase(art.trash.map(i => i.id))),
                  },
                ]}
              >
                {art.trash.length} deleted
              </Menu>
            )}
            {!!art.items.length && (
              <Button
                className="small"
                icon={CheckSquare}
                aria-pressed={!!marked}
                onClick={() => mark(marked ? null : [])}
              >
                {marked ? 'Done' : 'Select'}
              </Button>
            )}
          </div>
        )}
        <div className="art-results" ref={scroll}>
          {busy ? (
            <p>Opening image…</p>
          ) : !visible.length ? (
            <p>
              {search
                ? 'No matching designs. Try another word or category.'
                : category === 'Favorites'
                  ? 'Select a design and tap the heart to keep it here.'
                  : 'Import a PNG, JPEG, WebP, GIF, Badge Magic JSON grid or Dotwave clipart pack.'}
            </p>
          ) : (
            <>
              {!!featured.length && (
                <>
                  <h3>Quick picks</h3>
                  <div className="art-grid">{featured.map(card)}</div>
                </>
              )}
              {['My art', ...categories, 'Scenes'].map(group => {
                const entries = visible.filter(i => i.category === group && !featured.includes(i))
                return entries.length ? (
                  <div key={group}>
                    <h3>{group}</h3>
                    <div className="art-grid">{entries.map(card)}</div>
                  </div>
                ) : null
              })}
            </>
          )}
        </div>
      </section>
      {marked ? (
        <footer>
          <b>{picked.length} selected</b>
          <Button
            className="small"
            onClick={() => mark(picked.length === visible.length ? [] : visible.map(i => i.id))}
          >
            {picked.length === visible.length ? 'Select none' : 'Select all'}
          </Button>
          <span className="spacer" />
          <Button
            icon={FolderInput}
            className="outline"
            disabled={!picked.length}
            onClick={() => collect(picked)}
          >
            Collection
          </Button>
          <Button
            icon={FileDown}
            className="outline"
            disabled={!picked.length}
            onClick={() =>
              void save(
                'dotwave-selection.art.json',
                pack(
                  art.items
                    .filter(i => picked.includes(i.id))
                    .map(({ id, name, frames, speed }) => ({ id, name, frames, speed })),
                ),
                notify,
              )
            }
          >
            Save pack
          </Button>
          <Button
            icon={Trash2}
            className="danger"
            label="Delete selected designs"
            disabled={!picked.length}
            onClick={() => void discard(picked)}
          />
        </footer>
      ) : item ? (
        <footer>
          <div className="selection-graphic">
            <Artwork key={item.id} item={item} color={color} stride={project.stride} />
          </div>
          <div className="art-name">
            <b>{item.name}</b>
            <small>{item.frames.length > 1 ? item.frames.length + ' frames' : item.category}</small>
          </div>
          <Button
            icon={Heart}
            className={pinned ? 'pinned' : ''}
            label={pinned ? 'Remove favorite' : 'Add favorite'}
            onClick={togglePin}
          />
          <Button icon={Download} label="Export selected design" onClick={() => setExport(item)} />
          <Menu
            icon={MoreHorizontal}
            label="More for this design"
            options={[
              {
                text: item.user ? 'Edit drawing' : 'Edit a copy',
                icon: Pencil,
                run: () => {
                  if (draw(item)) close()
                },
              },
              {
                text: 'Duplicate',
                icon: Copy,
                run: () =>
                  void change(async () => {
                    const copy = await art.duplicate(
                      { id: item.id, name: item.name, frames: item.frames, speed: item.speed },
                      (item.name + ' · copy').slice(0, 80),
                    )
                    if (item.group) await art.update([copy.id], { group: item.group })
                    if (!mine) setCategory('My art')
                    query('')
                    choose(copy.id)
                  }),
              },
              ...(item.user
                ? [
                    {
                      text: 'Rename',
                      icon: PencilLine,
                      run: () =>
                        setAsk({
                          title: 'Rename design',
                          initial: item.name,
                          accept: 'Rename',
                          action: name => change(() => art.update([item.id], { name })),
                        }),
                    },
                    {
                      text: 'Move to collection',
                      icon: FolderInput,
                      run: () => collect([item.id], item.group),
                    },
                    null,
                    {
                      text: 'Delete',
                      icon: Trash2,
                      danger: true,
                      run: () => void discard([item.id]),
                    },
                  ]
                : []),
            ]}
          />
          <span className="spacer" />
          <Button
            icon={Plus}
            className={item.frames.length === 1 && message.content.kind === 'text' ? 'outline' : 'primary'}
            disabled={project.messages.length === 8}
            onClick={() => {
              if (ed.add({ ...artMessage(item.frames, item.name), speed: item.speed ?? 7 })) close()
            }}
          >
            New message
          </Button>
          {item.frames.length === 1 && (
            <Button
              icon={Stamp}
              className="outline"
              disabled={!item.frames[0].some(Boolean)}
              onClick={() => stamp(trim(item.frames[0]))}
            >
              Stamp
            </Button>
          )}
          {item.frames.length === 1 && message.content.kind === 'text' && (
            <Button
              icon={Type}
              className="primary"
              disabled={!item.frames[0].some(Boolean)}
              onClick={() => {
                try {
                  insert(item.inline ?? item)
                } catch (e) {
                  setError(errorText(e))
                }
              }}
            >
              Insert in text
            </Button>
          )}
        </footer>
      ) : null}
      {ask && <Prompt ask={ask} close={() => setAsk(null)} />}
      {source && (
        <ImageImport
          source={source.image}
          name={source.name}
          close={() => setSource(undefined)}
          color={color}
          stride={project.stride}
          add={(entry, speed) => {
            setSource(undefined)
            void include([{ ...entry, speed }])
          }}
        />
      )}
      {exporting && (
        <ArtExport
          clip={exporting}
          speed={exporting.speed ?? 7}
          color={color}
          stride={project.stride}
          notify={notify}
          close={() => setExport(undefined)}
        />
      )}
    </Dialog>
  )
}
