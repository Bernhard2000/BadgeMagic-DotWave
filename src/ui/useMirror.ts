import { useEffect, useRef, useState } from 'react'
import { errorText } from '../core/host'
import type { Target } from '../core/host'
import { broadcast } from '../core/live'
import type { Pixels } from '../core/matrix'

/** Show what is on screen on a live badge. Frames only reach its RAM. */
export function useMirror(sample: () => Pixels) {
  const latest = useRef(sample)
  latest.current = sample
  const [state, setState] = useState<'off' | 'connecting' | 'on'>('off')
  const [error, setError] = useState('')
  const run = useRef<AbortController | null>(null)
  const stop = () => run.current?.abort()
  useEffect(() => stop, [])
  async function start(target: Target) {
    if (run.current) return
    const control = new AbortController()
    run.current = control
    setError('')
    setState('connecting')
    try {
      await broadcast(
        target,
        control.signal,
        () => latest.current(),
        () => setState('on'),
      )
    } catch (e) {
      setError(errorText(e))
    } finally {
      run.current = null
      setState('off')
    }
  }
  return { state, error, start, stop }
}
