import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { parseProject } from '../core/files'
import { compile, newProject, type Project, type Message } from '../core/project'
import { usedBytes } from '../core/protocol'
import type { Notify } from './common'

/** `doc` counts opened documents. Undo can return to an earlier one. */
type Snapshot = { project: Project; active: number; frame: number; doc: number }
function snapshotFor(project: Project, active: number, frame: number, doc: number): Snapshot {
  const index = Math.max(0, Math.min(project.messages.length - 1, active))
  const content = project.messages[index].content
  const last = content.kind === 'art' ? content.frames.length - 1 : 0
  return { project, active: index, frame: Math.max(0, Math.min(frame, last)), doc }
}
const DRAFT = 'dotwave.v1'
function restore() {
  try {
    const s = localStorage.getItem(DRAFT)
    if (s) {
      const { link, clean } = readLink()
      return { project: parseProject(JSON.parse(s)), recovered: true, link, clean }
    }
    return { project: newProject(true), recovered: true, clean: true }
  } catch {
    return { project: newProject(true), recovered: false, clean: true }
  }
}
function readLink(): { link?: string; clean: boolean } {
  try {
    const { link, clean } = JSON.parse(readSetting('open', '{}'))
    return { link: typeof link === 'string' ? link : undefined, clean: clean === true }
  } catch {
    return { clean: false }
  }
}
export function readSetting(key: string, fallback: string) {
  try {
    return localStorage.getItem('dw.' + key) ?? fallback
  } catch {
    return fallback
  }
}
export function writeSetting(key: string, value: string) {
  try {
    localStorage.setItem('dw.' + key, value)
    return true
  } catch {
    return false
  }
}

export function useEditor(notify: Notify) {
  const [initial] = useState(restore)
  const [{ project, active, frame, doc }, set] = useState<Snapshot>({
    project: initial.project,
    active: 0,
    frame: 0,
    doc: 0,
  })
  // The saved project that Ctrl S updates, for every document in the undo history.
  const links = useRef([initial.link])
  const link = links.current[doc]
  // Exactly these project states need no saving: a stored copy, a new badge or the demo.
  const clean = useRef(new WeakSet<Project>(initial.clean ? [initial.project] : []))
  const [, refresh] = useState(0)
  const dirty = !clean.current.has(project)
  const [saved, setSaved] = useState(initial.recovered)
  const past = useRef<Snapshot[]>([]),
    future = useRef<Snapshot[]>([])
  const last = useRef({ key: '', time: 0 })
  const snapshot = { project, active, frame, doc }
  const mem = useRef(snapshot)
  mem.current = snapshot
  const message = project.messages[active]
  const compiled = useMemo(
    () => project.messages.map(m => compile(m, project.stride)),
    [project.messages, project.stride],
  )
  const size = usedBytes(compiled.map(m => m.slot))
  useEffect(() => {
    if (!initial.recovered)
      notify('Could not read the previous draft. Export your work before closing.', true)
  }, [initial, notify])
  useLayoutEffect(() => {
    if (!initial.recovered && project === initial.project) return
    const store = (event?: Event) => {
      try {
        localStorage.setItem(DRAFT, JSON.stringify(project))
        writeSetting('open', JSON.stringify({ link, clean: clean.current.has(project) }))
        setSaved(true)
      } catch {
        event?.preventDefault()
        setSaved(false)
      }
    }
    const timer = setTimeout(store, 240)
    window.addEventListener('dotwave-save', store)
    window.addEventListener('pagehide', store)
    document.addEventListener('visibilitychange', store)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('dotwave-save', store)
      window.removeEventListener('pagehide', store)
      document.removeEventListener('visibilitychange', store)
    }
  }, [project, initial, link, dirty])

  const edit = useCallback(
    (project: Project, key = '', active = mem.current.active, frame = mem.current.frame) => {
      const now = performance.now()
      if (!key || key !== last.current.key || now - last.current.time > 720) {
        past.current.push(mem.current)
        if (past.current.length > 100) past.current.shift()
      }
      last.current = { key, time: now }
      future.current = []
      const next = snapshotFor(project, active, frame, mem.current.doc)
      mem.current = next
      set(next)
    },
    [],
  )
  /** Swap in another document. It starts out clean unless it differs from its saved copy. */
  const replace = useCallback((project: Project, link?: string, active = 0, pristine = true) => {
    if (pristine) clean.current.add(project)
    last.current.key = ''
    past.current.push(mem.current)
    if (past.current.length > 100) past.current.shift()
    future.current = []
    links.current.push(link)
    mem.current = snapshotFor(project, active, 0, links.current.length - 1)
    set(mem.current)
  }, [])
  /** Adjust the current state without an undo step, for example after saving it. */
  const settle = useCallback((project: Project, link: string | undefined, saved: boolean) => {
    if (saved) clean.current.add(project)
    links.current[mem.current.doc] = link
    // Typing on after a save starts a new undo step.
    last.current.key = ''
    mem.current = { ...mem.current, project }
    set(mem.current)
    refresh(n => n + 1)
  }, [])
  const patch = (props: Partial<Message>, key = '', nextFrame = frame) => {
    const state = mem.current
    const messages = [...state.project.messages]
    messages[state.active] = { ...messages[state.active], ...props }
    edit({ ...state.project, messages }, key ? state.active + '-' + key : '', state.active, nextFrame)
  }
  const history = (redo = false) => {
    const source = redo ? future : past,
      dest = redo ? past : future
    if (!source.current.length) return
    dest.current.push(mem.current)
    last.current.key = ''
    mem.current = source.current.pop()!
    set(mem.current)
  }
  const select = (i: number, f = 0) => {
    last.current.key = ''
    mem.current = snapshotFor(mem.current.project, i, f, mem.current.doc)
    set(mem.current)
  }
  const add = (m: Message, frame = 0) => {
    const project = mem.current.project
    if (project.messages.length === 8) {
      notify('All eight slots are in use. Remove a message first.', true)
      return false
    }
    edit({ ...project, messages: [...project.messages, m] }, '', project.messages.length, frame)
    return true
  }
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= project.messages.length) return
    const messages = [...project.messages]
    messages.splice(to, 0, ...messages.splice(from, 1))
    edit({ ...project, messages }, '', messages.indexOf(message), frame)
  }
  const remove = (i: number) => {
    const messages = project.messages.filter((_, index) => i !== index)
    if (!messages.length) return
    edit(
      { ...project, messages },
      '',
      i === active ? Math.min(i, messages.length - 1) : messages.indexOf(message),
      i === active ? 0 : frame,
    )
  }
  return {
    project,
    active,
    frame,
    message,
    compiled,
    size,
    edit,
    patch,
    history,
    select,
    add,
    move,
    remove,
    link,
    dirty,
    replace,
    settle,
    current: mem,
    saved,
    canUndo: !!past.current.length,
    canRedo: !!future.current.length,
  }
}
export type Editor = ReturnType<typeof useEditor>
