import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bookmark,
  Camera,
  Download,
  FileDown,
  Film,
  Heart,
  ImagePlus,
  Images,
  Plus,
  Search,
  Stamp,
  Trash2,
  Type,
} from 'lucide-react'
import { icons } from '../art'
import { designs, quickPicks } from '../core/examples'
import { cleanName, pack, parseLibrary, readJson } from '../core/files'
import { errorText } from '../core/host'
import { HEIGHT, trim, type Pixels } from '../core/matrix'
import { openArt, parseBadgeArt, type MediaSource } from '../core/media'
import { artMessage, MAX_CLIPS, uid, type Clip } from '../core/project'
import { animationMs } from '../core/motion'
import { Button, Dialog, FileButton, save, Select, type Notify } from './common'
import { ArtExport, ImageImport } from './MediaDialogs'
import { Matrix } from './Matrix'
import { readSetting, writeSetting, type Editor } from './useEditor'
import './library.css'

type Item = Clip & { category: string; inline?: string; user?: boolean }
const catalog: Item[] = designs()
const categories = Array.from(new Set(icons.map(i => i.category))).sort()
const favKey = (item: Item) => (item.user ? 'custom-' + item.name + item.frames[0].join('.') : item.id)
function favorites(): string[] {
  try {
    const saved = JSON.parse(readSetting('favorites', '[]'))
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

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
  camera,
  close,
  color,
  notify,
  insert,
  stamp,
}: {
  ed: Editor
  camera: boolean
  close: () => void
  color: string
  notify: Notify
  insert: (item: string | Clip) => void
  stamp: (p: Pixels) => void
}) {
  const { project, message, edit } = ed
  const [category, setCategory] = useState('All')
  const [search, query] = useState('')
  const [selected, choose] = useState('coffee')
  const [fav, setFav] = useState(favorites)
  const [source, setSource] = useState<{ image: MediaSource; name: string }>()
  const [exporting, setExport] = useState<Clip>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const scroll = useRef<HTMLDivElement>(null)
  const all = useMemo<Item[]>(
    () => [...project.library.map(item => ({ ...item, user: true, category: 'My art' })), ...catalog],
    [project.library],
  )
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/[- ]/g, '')
    return all.filter(
      i =>
        (category === 'All' ||
          category === i.category ||
          (category === 'Favorites' && fav.includes(favKey(i))) ||
          (category === 'Icons' && i.inline)) &&
        (!q ||
          (
            i.name +
            ' ' +
            i.category +
            ' ' +
            i.id +
            (i.id === 'radioactive' ? ' radioactivity nuclear' : '') +
            (i.id === 'bee' ? ' bumblebee' : '')
          )
            .toLowerCase()
            .replace(/[- ]/g, '')
            .includes(q)),
    )
  }, [all, category, fav, search])
  const featured =
    category === 'All' && !search ? quickPicks.map(id => visible.find(i => i.id === id)!).filter(Boolean) : []
  const item = visible.find(i => i.id === selected) ?? featured[0] ?? visible[0]
  useEffect(() => {
    setConfirm(false)
  }, [item])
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
  const include = (entries: Clip[]) => {
    if (entries.length + project.library.length > MAX_CLIPS) {
      setError(
        'This project can store up to ' + MAX_CLIPS + ' custom designs. Export a pack before making room.',
      )
      return
    }
    edit({ ...project, library: [...entries, ...project.library] })
    setCategory('My art')
    query('')
    choose(entries[0].id)
    setError('')
  }
  async function importFile(file: File, title?: string) {
    setBusy(true)
    setError('')
    const name = title || cleanName(file.name.replace(/\.[^.]*$/, ''))
    try {
      if (file.name.toLowerCase().endsWith('.json') || file.type === 'application/json') {
        const data = await readJson(file)
        include(
          Array.isArray(data) ? [{ id: uid(), name, frames: [parseBadgeArt(data)] }] : parseLibrary(data),
        )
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
        aria-pressed={i === item}
        onClick={() => choose(i.id)}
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
            options={['All', 'Icons', 'Scenes', 'My art', 'Favorites', ...categories].map(c => [
              c,
              c === 'All' ? 'All categories' : c,
            ])}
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
                {index === 3 && <span>{project.library.length}</span>}
              </Button>
            )
          })}
          <span className="spacer" />
          <Button
            className="small"
            icon={FileDown}
            label="Export visible designs as a clipart pack"
            disabled={!visible.length || visible.length > MAX_CLIPS}
            onClick={() =>
              void save(
                'dotwave-' + cleanName(category) + '.art.json',
                pack(visible.map(({ id, name, frames, speed }) => ({ id, name, frames, speed }))),
                notify,
              )
            }
          >
            Save pack
          </Button>
        </div>
        {error && (
          <p className="warning" role="alert">
            {error}
          </p>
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
      {item && (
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
          {item.user && (
            <Button
              icon={Trash2}
              label="Delete clipart"
              className="danger"
              onClick={() => setConfirm(true)}
            />
          )}
          <span className="spacer" />
          {confirm ? (
            <>
              <Button onClick={() => setConfirm(false)}>Cancel</Button>
              <Button
                className="destructive"
                onClick={() => {
                  edit({ ...project, library: project.library.filter(c => c.id !== item.id) })
                  setConfirm(false)
                }}
              >
                Delete from library
              </Button>
            </>
          ) : (
            <>
              <Button
                icon={Plus}
                className={
                  item.frames.length === 1 && message.content.kind === 'text' ? 'outline' : 'primary'
                }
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
            </>
          )}
        </footer>
      )}
      {source && (
        <ImageImport
          source={source.image}
          name={source.name}
          close={() => setSource(undefined)}
          color={color}
          stride={project.stride}
          add={(entry, speed) => {
            setSource(undefined)
            include([{ ...entry, speed }])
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
