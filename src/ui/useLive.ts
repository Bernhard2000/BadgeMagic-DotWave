import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { display, restoreLive, type LiveSettings } from '../core/onair'
import { label } from '../core/project'
import { isText, session } from '../core/session'
import { readSetting, writeSetting, type Editor } from './useEditor'
import { playingText, type ReadingState } from './useReading'

/** Owns the live display outside its dialog. Changes reach a running broadcast at once. */
export function useLive(ed: Editor, settle: ReadingState['settle']) {
  const [settings, store] = useState<LiveSettings>(() =>
    restoreLive(readSetting('live', ''), navigator.language),
  )
  const state = useSyncExternalStore(session.subscribe, session.snapshot)
  const names = ed.project.messages.map(label).join('\n')
  // Only a playlist depends on the messages.
  const compiled = settings.mode === 'loop' ? ed.compiled : null
  const program = useMemo(
    () => display(settings, compiled ?? ed.compiled, names.split('\n'), Date.now()),
    [settings, compiled, settings.mode === 'loop' ? names : ''],
  )
  const change = useCallback((next: Partial<LiveSettings>) => store(old => ({ ...old, ...next })), [])
  useEffect(() => {
    writeSetting('live', JSON.stringify(settings))
  }, [settings])
  const [first] = useState(program)
  useEffect(() => {
    if (program !== first) session.update(program)
  }, [program, first])
  useEffect(() => {
    // The native player may have outlived an earlier editor.
    void session
      .resume(tag => (tag === program.tag ? program : isText(tag) ? playingText(tag) : undefined))
      .then(settle)
  }, [])
  return { settings, change, state, program }
}
export type LiveState = ReturnType<typeof useLive>
