import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal } from 'react-dom'
import {
  Archive,
  Bluetooth,
  BookmarkPlus,
  Check,
  ChevronDown,
  Cpu,
  Download,
  FilePlus2,
  FolderOpen,
  Gamepad2,
  HelpCircle,
  Images,
  ImageDown,
  Layers3,
  LayoutTemplate,
  PartyPopper,
  Pencil,
  PencilLine,
  Redo2,
  Save,
  SaveAll,
  Send,
  SlidersHorizontal,
  Type,
  Undo2,
  Unplug,
  Usb,
  X,
} from 'lucide-react'
import { Button, Menu, Prompt, save, useBack, type Ask } from './ui/common'
import { readSetting, useEditor, writeSetting } from './ui/useEditor'
import { useArt } from './ui/useArt'
import { usePicks } from './ui/usePicks'
import { useSaving } from './ui/useSaving'
import { cleanName, jsonBlob, parseProject, readJson } from './core/files'
import { artMessage, label, newProject, textMessage, uid, type Clip, type Message } from './core/project'
import { DeviceDialog, useBadges } from './ui/Devices'
import { errorText } from './core/host'
import { MAX_STORY } from './core/text'
import { frameAt } from './core/motion'
import { Preview, usePlayback, colors, type Hue } from './ui/Matrix'
import { Sidebar } from './ui/Sidebar'
import { Reader } from './ui/Reader'
import { Live } from './ui/Live'
import { useLive } from './ui/useLive'
import { useReading } from './ui/useReading'
import { Play } from './ui/Play'
import { Projects } from './ui/Projects'
import { Templates } from './ui/Templates'
import { Firmware } from './ui/Firmware'
import { Guide } from './ui/Guide'
import { Codes } from './ui/Codes'
import { Library, type Shelf } from './ui/Library'
import { DrawTools, FrameTools, TextLayer, tools } from './ui/ArtTools'
import { ArtExport } from './ui/MediaDialogs'
import { insertStamp, MotionTools, TextTools } from './ui/TextTools'
import { defaultBrush, type Brush, type Pixels } from './core/matrix'
import './studio.css'

const tabs = [
  ['text', 'Text', Type],
  ['draw', 'Draw', Pencil],
  ['art', 'Clipart', Images],
  ['frames', 'Animate', Layers3],
  ['motion', 'Motion', SlidersHorizontal],
] as const
type Tab = (typeof tabs)[number][0]
const initialTab = (m: Message): Tab =>
  m.content.kind === 'text' ? 'text' : m.content.frames.length > 1 ? 'frames' : 'draw'

function Studio() {
  const [toast, setToast] = useState<{ message: string; error: boolean } | null>(null)
  const notify = useCallback((message: string, error = false) => setToast({ message, error }), [])
  useEffect(() => {
    if (toast) {
      const t = setTimeout(() => setToast(null), toast.error ? 6500 : 3000)
      return () => clearTimeout(t)
    }
  }, [toast])
  const ed = useEditor(notify)
  const { project, message, compiled, active, frame, patch, edit, select, add, history } = ed
  const [tab, setTab] = useState<Tab>(() => initialTab(message))
  const [ask, setAsk] = useState<Ask | null>(null)
  const art = useArt(ed, notify)
  const picks = usePicks()
  const saving = useSaving(ed, art, picks, notify, setAsk)
  // Messages that were opened from My art, so saving can update the original.
  const origins = useRef(new Map<string, string>())
  const [incoming, setIncoming] = useState<File>()
  const [shelf, setShelf] = useState<Shelf>()
  const [dropping, setDropping] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [hue, setHue] = useState<Hue>(() => {
    const h = readSetting('hue', 'Amber')
    return Object.hasOwn(colors, h) ? (h as Hue) : 'Amber'
  })
  const [brush, setBrush] = useState<Brush>(defaultBrush)
  const [onion, setOnion] = useState(false)
  const [dialog, setDialog] = useState<
    | 'art'
    | 'qr'
    | 'reader'
    | 'send'
    | 'device'
    | 'export'
    | 'live'
    | 'projects'
    | 'templates'
    | 'play'
    | 'help'
    | 'firmware'
    | null
  >(null)
  const close = () => {
    setDialog(null)
    setIncoming(undefined)
  }
  const color = colors[hue]
  const caret = useRef<{ start: number; end: number } | null>(null)
  const projectFile = useRef<HTMLInputElement>(null)
  const player = usePlayback(compiled[active], frame)
  useEffect(() => {
    if (dialog || ask) player.play(false)
  }, [dialog, ask])
  useEffect(() => {
    if (message.content.kind === 'art' && !player.running && player.ms !== null) {
      const current = frameAt(compiled[active], player.ms)
      if (current !== frame) select(active, current)
    }
  }, [player.ms, player.running])
  const badges = useBadges()
  const reading = useReading()
  const live = useLive(ed, reading.settle)
  const { device } = badges
  useEffect(() => {
    caret.current = null
    setTab(initialTab(message))
  }, [message.id])
  useEffect(() => {
    const wide = matchMedia('(min-width:1031px)')
    const resetTab = () => {
      if (wide.matches && tab === 'motion') setTab(initialTab(message))
    }
    wide.addEventListener('change', resetTab)
    return () => wide.removeEventListener('change', resetTab)
  }, [message, tab])
  useBack(expanded, () => setExpanded(false))
  const reset = (demo: boolean) =>
    setAsk({
      title: demo ? 'Load the demo?' : 'Start a new badge?',
      description:
        'This replaces the current messages. Your clipart stays, and unsaved work is kept under Saved projects.',
      accept: demo ? 'Load demo' : 'New badge',
      action: () => saving.open(newProject(demo)),
    })
  const exportProject = () => save(cleanName(project.name) + '.dotwave.json', jsonBlob(project), notify)
  /** Open anything Dotwave understands, from a file picker or dropped on the window. */
  async function openFile(file: File) {
    try {
      const json = /\.json$/i.test(file.name) || file.type === 'application/json'
      if (!json && /^text\/|^$/.test(file.type) && /\.(txt|md)$/i.test(file.name)) {
        const text = await file.text()
        if (text.length > MAX_STORY) throw new Error('This text exceeds one million characters.')
        setSeed(text)
        setDialog('reader')
        return
      }
      const data = json ? await readJson(file) : undefined
      const format = data && typeof data === 'object' && 'format' in data ? data.format : undefined
      if (format === 'dotwave-backup') await saving.restore(data)
      else if (json && format !== 'dotwave-art' && !Array.isArray(data)) {
        const p = parseProject(data)
        saving.open(p, undefined, 0, false)
        setDialog(null)
        notify('Opened ' + p.name)
      } else if (json || file.type.startsWith('image/')) {
        setIncoming(file)
        setDialog('art')
      } else throw new Error('Drop a Dotwave file, an image or a text file.')
    } catch (e) {
      notify(errorText(e), true)
    }
  }
  const drop = (e: DragEvent) => {
    if (!e.dataTransfer?.types.includes('Files')) return
    e.preventDefault()
    const free = !ask && (dialog === null || dialog === 'art' || dialog === 'projects')
    if (e.type === 'dragover') {
      e.dataTransfer.dropEffect = free ? 'copy' : 'none'
      if (!dropping && free) setDropping(true)
      return
    }
    // Leaving one element for another inside the window also fires this event.
    if (e.type === 'dragleave' && e.relatedTarget) return
    setDropping(false)
    const file = e.dataTransfer.files[0]
    if (e.type === 'drop' && file && free) void openFile(file)
  }
  useEffect(() => {
    const events = ['dragover', 'dragleave', 'drop'] as const
    for (const name of events) window.addEventListener(name, drop)
    return () => {
      for (const name of events) window.removeEventListener(name, drop)
    }
  })
  const frames = message.content.kind === 'art' ? message.content.frames : [compiled[active].frames[0]]
  const pick = (index: number) => {
    player.play(false)
    player.seek(null)
    select(active, index)
  }
  const update = (frames: Pixels[], index: number) => {
    player.play(false)
    player.seek(null)
    if (message.content.kind === 'text') {
      const copy = artMessage(frames, (label(message) + ' · pixels').slice(0, 80))
      if (project.messages.length < 8) {
        add(copy, index)
        return
      }
      setAsk({
        title: 'Convert this text to pixels?',
        description:
          'All eight slots are full. Converting replaces the editable text with artwork. Undo restores the original.',
        accept: 'Convert',
        action: () => patch(copy, '', index),
      })
      return
    }
    let mode = message.mode
    if (frames.length > 1 && (mode < 2 || mode === 4)) mode = 5
    if (frames.length === 1 && mode === 5) mode = 4
    patch({ content: { kind: 'art', frames }, mode }, '', index)
  }
  const changeFrame = (p: Pixels) =>
    update(
      frames.map((f, i) => (i === frame ? p : f)),
      frame,
    )
  const saveClip = () => {
    const origin = art.items.find(item => item.id === origins.current.get(message.id))
    const store = (run: (name: string) => Promise<unknown>) => (name: string) =>
      void run(name).then(
        () => notify('Saved ' + name + ' to My art'),
        e => notify(errorText(e), true),
      )
    const add = store(async name => {
      const clip = { id: uid(), name, frames, speed: message.speed }
      // An identical drawing may already exist. Saving on purpose still adds one with this name.
      const copy = await art.duplicate(clip, name)
      origins.current.set(message.id, copy.id)
    })
    setAsk({
      title: 'Save to library',
      initial: origin?.name ?? label(message),
      accept: origin ? 'Update' : 'Save',
      action: origin ? store(name => art.update([origin.id], { name, frames, speed: message.speed })) : add,
      other: origin && { text: 'Save as new', action: add },
    })
  }
  const drawClip = (item: Clip) => {
    const copy = { ...artMessage(item.frames, item.name), speed: item.speed ?? 7 }
    if (!add(copy)) return false
    if (art.items.some(i => i.id === item.id)) origins.current.set(copy.id, item.id)
    return true
  }
  const exportClip = () => setDialog('export')
  const showLibrary = (next: Shelf = 'Clipart') => {
    setShelf(next)
    setDialog('art')
  }
  const artTools = {
    ed,
    color,
    saveClip,
    exportClip,
    showLibrary,
    frames,
    update,
    notify,
    onion,
    toggleOnion: () => setOnion(!onion),
    pick,
  }
  function openTab(t: Tab) {
    if (t === 'art') return showLibrary()
    if (message.content.kind === 'art' && player.ms !== null)
      select(active, frameAt(compiled[active], player.ms))
    setTab(t)
    player.play(false)
    player.seek(null)
  }
  const shortcuts = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open],[data-popup]')) return
    const ctrl = e.ctrlKey || e.metaKey
    if (e.key === 'Escape') setExpanded(false)
    if (ctrl && e.key.toLowerCase() === 's') {
      e.preventDefault()
      if (e.shiftKey) saving.saveAs()
      else saving.save()
    }
    if (ctrl && e.key.toLowerCase() === 'p') {
      e.preventDefault()
      setDialog('projects')
    }
    if (ctrl && e.key.toLowerCase() === 'o') {
      e.preventDefault()
      projectFile.current?.click()
    }
    if (ctrl && e.key.toLowerCase() === 'e') {
      e.preventDefault()
      if (e.shiftKey) void exportProject()
      else exportClip()
    }
    if (ctrl && e.key === 'Enter') {
      e.preventDefault()
      setDialog('send')
    }
    if ((e.target as HTMLElement)?.matches('input,textarea,select')) return
    if (e.key === '?') {
      e.preventDefault()
      setDialog('help')
    }
    if (ctrl && ['z', 'y'].includes(e.key.toLowerCase())) {
      e.preventDefault()
      history(e.shiftKey || e.key.toLowerCase() === 'y')
    }
    if (!ctrl && !e.altKey && tab === 'draw') {
      const tool = tools.find(t => t[3] === e.key.toUpperCase())?.[0]
      if (tool) {
        e.preventDefault()
        if (tool === 'stamp') openTab('art')
        else setBrush({ ...brush, tool })
      }
    }
    if (!ctrl && !e.altKey && message.content.kind === 'art' && ['draw', 'frames'].includes(tab)) {
      if (e.key === '[' && frame > 0) pick(frame - 1)
      if (e.key === ']' && frame < frames.length - 1) pick(frame + 1)
    }
    if (e.key === ' ' && !(e.target as HTMLElement)?.closest('button')) {
      e.preventDefault()
      player.play(!player.running)
    }
  }
  useEffect(() => {
    window.addEventListener('keydown', shortcuts)
    return () => window.removeEventListener('keydown', shortcuts)
  })
  const next = () => add(textMessage())
  const [seed, setSeed] = useState<string>()
  const showReader = () => {
    setSeed(undefined)
    setDialog('reader')
  }
  const connect = () => setDialog('device')
  const openParty = () => {
    live.change({ mode: 'party' })
    setDialog('live')
  }
  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <img src="./icon.svg" alt="" />
          <span>Dotwave</span>
        </div>
        <input
          type="file"
          ref={projectFile}
          hidden
          accept=".json,application/json"
          aria-label="Project file"
          onChange={e => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void openFile(file)
          }}
        />
        <Menu
          label="Project menu"
          className="project-title"
          options={[
            {
              text: 'Rename project',
              icon: PencilLine,
              run: () =>
                setAsk({
                  title: 'Rename project',
                  initial: project.name,
                  accept: 'Rename',
                  action: name => edit({ ...project, name }),
                }),
            },
            { text: 'New project', icon: FilePlus2, run: () => reset(false) },
            { text: 'Save', icon: Save, run: saving.save, shortcut: 'Ctrl S' },
            { text: 'Save as', icon: SaveAll, run: saving.saveAs, shortcut: 'Ctrl Shift S' },
            { text: 'Saved projects', icon: Archive, run: () => setDialog('projects'), shortcut: 'Ctrl P' },
            null,
            {
              text: 'Open file',
              icon: FolderOpen,
              run: () => projectFile.current?.click(),
              shortcut: 'Ctrl O',
            },
            { text: 'Export project', icon: Download, run: exportProject, shortcut: 'Ctrl Shift E' },
            null,
            { text: 'Save to library', icon: BookmarkPlus, run: saveClip },
            { text: 'Export artwork', icon: ImageDown, run: exportClip, shortcut: 'Ctrl E' },
            null,
            { text: 'Templates', icon: LayoutTemplate, run: () => setDialog('templates') },
            { text: 'Games & party tools', icon: Gamepad2, run: () => setDialog('play') },
            { text: 'New Year show', icon: PartyPopper, run: openParty },
            { text: 'Load demo', icon: Layers3, run: () => reset(true) },
            { text: 'Badge firmware', icon: Cpu, run: () => setDialog('firmware') },
            { text: 'Guide & shortcuts', icon: HelpCircle, run: () => setDialog('help'), shortcut: '?' },
          ]}
        >
          <span>{project.name}</span>
          {ed.dirty && <i className="unsaved" title="Unsaved changes" />}
          <ChevronDown size={16} />
        </Menu>
        {ed.dirty && (
          <Button className="save-now" icon={Save} label="Save project" onClick={saving.save}>
            <span>Save</span>
          </Button>
        )}
        <span className="spacer" />
        {!ed.saved && <span className="warning">Export to save</span>}
        {live.state.phase !== 'idle' && (
          <Button
            className={'on-air ' + live.state.phase}
            label={'Live display running: ' + live.state.title}
            onClick={reading.active ? showReader : () => setDialog('live')}
          >
            <i />
            <span>
              {live.state.phase === 'reconnecting'
                ? 'Reconnecting'
                : live.state.title + (live.state.paused ? ' · paused' : '')}
            </span>
          </Button>
        )}
        <div className="history">
          <Button label="Undo" icon={Undo2} disabled={!ed.canUndo} onClick={() => history()} />
          <Button label="Redo" icon={Redo2} disabled={!ed.canRedo} onClick={() => history(true)} />
        </div>
        <Button
          className="connection"
          icon={device ? (badges.kind === 'usb' ? Usb : Bluetooth) : Unplug}
          label="Connect badge"
          onClick={connect}
        >
          <span>{device ? device.name.replace('wch.cn ', '') : 'Connect'}</span>
          <i className={device?.writable ? 'ready' : device ? 'locked' : ''} />
          <ChevronDown size={15} />
        </Button>
        <Button className="primary send" icon={Send} onClick={() => setDialog('send')}>
          <span>
            Send<span className="desktop"> to badge</span>
          </span>
        </Button>
      </header>
      <div className="workspace">
        <Sidebar
          ed={ed}
          select={select}
          color={color}
          add={next}
          showReader={showReader}
          showQr={() => setDialog('qr')}
          showLive={() => setDialog('live')}
          showTemplates={() => setDialog('templates')}
          showPlay={() => setDialog('play')}
          ask={setAsk}
        />
        <main>
          <Preview
            ed={ed}
            hue={hue}
            setHue={h => {
              setHue(h)
              writeSetting('hue', h)
            }}
            player={player}
            ghost={
              onion && frames.length > 1 ? frames[(frame + frames.length - 1) % frames.length] : undefined
            }
            brush={tab === 'draw' ? brush : undefined}
            onEdit={changeFrame}
            expanded={expanded}
            setExpanded={setExpanded}
          />
          <div className="desk">
            <div className="editor-body">
              <nav className="tabs" aria-label="Editing tools">
                {tabs.map(([id, text, Icon]) => (
                  <button
                    type="button"
                    className={'tab tab-' + id}
                    key={id}
                    aria-pressed={tab === id}
                    onClick={() => openTab(id)}
                  >
                    <Icon size={17} />
                    {text}
                  </button>
                ))}
              </nav>
              {tab === 'text' &&
                (message.content.kind === 'text' ? (
                  <TextTools
                    ed={ed}
                    art={art}
                    picks={picks}
                    caret={caret}
                    notify={notify}
                    showLibrary={() => showLibrary()}
                    toReader={value => {
                      if (value.length > MAX_STORY) {
                        notify(
                          'This text exceeds one million characters. Split the source into smaller files.',
                          true,
                        )
                        return
                      }
                      setSeed(value)
                      setDialog('reader')
                    }}
                  />
                ) : (
                  <TextLayer key={message.id} ed={ed} color={color} done={() => openTab('draw')} />
                ))}
              {tab === 'draw' && (
                <DrawTools
                  key={message.id}
                  {...artTools}
                  brush={brush}
                  setBrush={setBrush}
                  newDrawing={() => add(artMessage())}
                />
              )}
              {tab === 'frames' && (
                <FrameTools key={message.id} {...artTools} startDrawing={() => openTab('draw')} />
              )}
              {tab === 'motion' && <MotionTools ed={ed} />}
            </div>
            <div className="inspector">
              <h2>
                <SlidersHorizontal size={17} />
                Playback
              </h2>
              <MotionTools ed={ed} />
            </div>
          </div>
        </main>
      </div>
      {(dialog === 'send' || dialog === 'device') && (
        <DeviceDialog
          b={badges}
          ed={ed}
          send={dialog === 'send'}
          firmware={() => setDialog('firmware')}
          color={color}
          close={close}
          notify={notify}
        />
      )}
      {dialog === 'firmware' && (
        <Firmware
          close={() => {
            close()
            if (badges.kind === 'usb' && badges.info?.platform !== 'web') void badges.scan('usb')
          }}
        />
      )}
      {dialog === 'reader' && (
        <Reader
          ed={ed}
          b={badges}
          reading={reading}
          color={color}
          close={close}
          seed={seed}
          notify={notify}
        />
      )}
      {dialog === 'live' && (
        <Live
          ed={ed}
          b={badges}
          live={live}
          replace={saving.open}
          color={color}
          close={close}
          notify={notify}
        />
      )}
      {dialog === 'projects' && (
        <Projects ed={ed} saving={saving} close={close} color={color} notify={notify} />
      )}
      {dialog === 'templates' && (
        <Templates
          ed={ed}
          color={color}
          close={close}
          replace={p => saving.open(p, undefined, 0, false)}
          notify={notify}
        />
      )}
      {dialog === 'play' && <Play ed={ed} b={badges} color={color} close={close} notify={notify} />}
      {dialog === 'help' && <Guide close={close} />}
      {dialog === 'export' && (
        <ArtExport
          clip={{ id: message.id, name: label(message), frames }}
          speed={message.speed}
          stride={project.stride}
          color={color}
          notify={notify}
          close={close}
        />
      )}
      {dialog === 'qr' && (
        <Codes
          camera={badges.info?.platform === 'android'}
          close={close}
          color={color}
          notify={notify}
          full={project.messages.length === 8}
          add={(name, f) => {
            if (add(artMessage([f], name))) close()
          }}
        />
      )}
      {dialog === 'art' && (
        <Library
          camera={badges.info?.platform === 'android'}
          ed={ed}
          art={art}
          picks={picks}
          shelf={shelf}
          incoming={incoming}
          draw={drawClip}
          color={color}
          close={close}
          notify={notify}
          insert={id => {
            if (message.content.kind !== 'text') return
            patch({ content: insertStamp(message.content, id, caret) })
            close()
            setTab('text')
          }}
          stamp={stamp => {
            setBrush({ ...defaultBrush, tool: 'stamp', stamp })
            openTab('draw')
            close()
          }}
        />
      )}
      {ask && <Prompt ask={ask} close={() => setAsk(null)} />}
      {dropping && <div className="drop-hint">Drop to open</div>}
      {toast &&
        createPortal(
          <div className={'toast' + (toast.error ? ' error' : '')} role="status">
            {toast.error ? <X size={18} /> : <Check size={18} />} {toast.message}
          </div>,
          dialog
            ? (Array.from(document.querySelectorAll('dialog[open]')).at(-1) ?? document.body)
            : document.body,
        )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Studio />)
