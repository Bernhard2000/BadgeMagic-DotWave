import { useRef, useState } from 'react'
import { mergePicks, parsePicks, PLACES, recordUse, type Picks } from '../core/picks'
import { readSetting, writeSetting } from './useEditor'

function stored() {
  try {
    return parsePicks(JSON.parse(readSetting('picks', '{}')))
  } catch {
    return parsePicks({})
  }
}

/** Quick picks belong to the device, like favorites. */
export function usePicks() {
  const [value, show] = useState(stored)
  const latest = useRef(value)
  const set = (next: Picks) => {
    latest.current = next
    show(next)
    writeSetting('picks', JSON.stringify(next))
  }
  return {
    value,
    use: (key: string) => set(recordUse(latest.current, key)),
    arrange: (pins: string[]) => set({ ...latest.current, pins }),
    /** Returns false when every place is taken. */
    toggle(key: string) {
      const { pins } = latest.current
      if (!pins.includes(key) && pins.length >= PLACES) return false
      set({ ...latest.current, pins: pins.includes(key) ? pins.filter(p => p !== key) : [...pins, key] })
      return true
    },
    absorb: (other: Picks) => set(mergePicks(latest.current, other)),
  }
}
export type QuickPicks = ReturnType<typeof usePicks>
