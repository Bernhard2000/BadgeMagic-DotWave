import { BatteryCharging } from 'lucide-react'
import { useEffect, useState } from 'react'
import { host } from '../core/host'
import { Button } from './common'

/** Android may stop apps in the background. Offer the exemption until it is granted. */
export function BatteryHint({ android }: { android: boolean }) {
  const [exempt, setExempt] = useState(true)
  useEffect(() => {
    if (!android) return
    const check = () => {
      if (!document.hidden) void host.battery(false).then(setExempt, () => {})
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [android])
  if (!android || exempt) return null
  return (
    <Button className="outline battery" icon={BatteryCharging} onClick={() => void host.battery(true)}>
      Allow long background shows
    </Button>
  )
}
