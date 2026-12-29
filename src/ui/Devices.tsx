import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Bluetooth,
  Check,
  ChevronsLeftRight,
  Copy,
  Cpu,
  Download,
  RefreshCw,
  Send,
  Settings2,
  Usb,
  type LucideIcon,
} from 'lucide-react'
import { host, errorText, type Device, type HostInfo, type Kind, type Target } from '../core/host'
import { cleanName } from '../core/files'
import { encode, MODES, PROGRAM_LIMIT, usedBytes } from '../core/protocol'
import { STOCK_COLUMNS } from '../core/reader'
import { label } from '../core/project'
import { Button, Choice, Dialog, save, Select, type Notify } from './common'
import { Matrix } from './Matrix'
import type { Editor } from './useEditor'
import { Memory } from './Sidebar'
import './devices.css'

const kinds: [Kind, string, LucideIcon][] = [
  ['usb', 'USB', Usb],
  ['ble', 'Bluetooth', Bluetooth],
]
export function useBadges() {
  const [info, setInfo] = useState<HostInfo>()
  const [kind, setKind] = useState<Kind>('usb')
  const [list, setList] = useState<Device[]>([])
  const [id, choose] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const scanning = useRef(false)
  const scan = useCallback(async (next: Kind) => {
    if (scanning.current) return
    scanning.current = true
    setBusy(true)
    setError('')
    setKind(next)
    setList([])
    try {
      const result = await host.scan(next)
      setList(result)
      choose(value => (result.some(r => r.id === value) ? value : result.length === 1 ? result[0].id : ''))
    } catch (e) {
      setError(errorText(e))
    } finally {
      scanning.current = false
      setBusy(false)
    }
  }, [])
  useEffect(() => {
    host
      .info()
      .then(data => {
        setInfo(data)
        if (data.platform !== 'web') void scan('usb')
      })
      .catch(e => setError(errorText(e)))
  }, [scan])
  const device = list.find(item => item.id === id)
  return { info, kind, device, list, choose, scan, busy, error }
}
export type Badges = ReturnType<typeof useBadges>
export function target(b: Badges, pin: string): Target | undefined {
  if (!b.device?.writable || b.busy || (b.kind === 'ble' && pin && !/^\d{4}$/.test(pin))) return
  return { kind: b.kind, deviceId: b.device.id, ...(pin && b.kind === 'ble' ? { pin } : {}) }
}

function UsbAccess({ device }: { device: Device }) {
  const [copied, setCopied] = useState(false)
  const [selected, setSelected] = useState(false)
  const code = useRef<HTMLElement>(null)
  // Only accept the numeric hidraw node in our Linux transport's description.
  // Never interpolate a badge name or other device-supplied text into a command.
  const node = /^\/dev\/(hidraw\d+) · 0416:5020(?: ·|$)/.exec(device.detail)?.[1]
  const command =
    "grep -Fxq 'HID_ID=0003:00000416:00005020' /sys/class/hidraw/" +
    node +
    '/device/uevent && sudo setfacl -m "u:$(id -un):-w-" /dev/' +
    node
  async function copy() {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
    } catch {
      const selection = window.getSelection()
      if (!selection || !code.current) return
      selection.selectAllChildren(code.current)
      setSelected(true)
    }
  }
  return (
    <div className="permission-note">
      <b>USB access needed</b>
      <p>
        Run this in a terminal, then scan again. It checks the badge ID and grants your account write access
        until you unplug it.
      </p>
      {node ? (
        <>
          <code ref={code}>{command}</code>
          <Button className="small" icon={copied ? Check : Copy} onClick={copy}>
            {copied ? 'Copied' : selected ? 'Selected · press Ctrl C' : 'Copy command'}
          </Button>
        </>
      ) : (
        <p>See the USB instructions in docs/linux.md.</p>
      )}
      <p>For future connections, install the supplied 70-dotwave.rules file.</p>
    </div>
  )
}

export function DevicePicker({
  b,
  pin,
  setPin,
  disabled = false,
  showPin = true,
  only,
}: {
  b: Badges
  pin: string
  setPin: (pin: string) => void
  disabled?: boolean
  showPin?: boolean
  only?: Kind
}) {
  const { kind, device, info, list, busy, error } = b
  const web = info?.platform === 'web'
  const scan = (next: Kind) => {
    setPin('')
    void b.scan(next)
  }
  return (
    <div className="device-picker">
      <div className="device-kinds">
        {kinds
          .filter(([key]) => !only || key === only)
          .map(([id, text, I]) => (
            <Button
              key={id}
              icon={I}
              aria-pressed={kind === id}
              disabled={disabled || busy || web}
              onClick={() => scan(id)}
            >
              {text}
            </Button>
          ))}
        <Button
          icon={RefreshCw}
          label="Scan again"
          className={busy ? 'scanning' : ''}
          disabled={disabled || busy || web}
          onClick={() => scan(only ?? kind)}
        />
      </div>
      <div className="device-results" aria-live="polite">
        {web ? (
          <p>Open the Linux or Android app to connect a badge. You can export your project here.</p>
        ) : only && only !== kind ? (
          <p>Choose {only === 'ble' ? 'Bluetooth' : 'USB'} to connect.</p>
        ) : error ? (
          <p className="warning">{error}</p>
        ) : busy ? (
          <p>{kind === 'usb' ? 'Looking for USB badges…' : 'Scanning for nearby badges…'}</p>
        ) : !list.length ? (
          <p>
            {kind === 'usb'
              ? 'Connect a 44 × 11 badge with a USB data cable, then scan again.'
              : 'No badge found. Press the top button until the Bluetooth symbol appears, then scan again.'}
          </p>
        ) : (
          list.map(item => (
            <Choice
              key={item.id}
              title={item.name}
              description={item.detail.split(' · Grant access')[0]}
              active={item.id === device?.id}
              onClick={() => {
                b.choose(item.id)
                setPin('')
              }}
              disabled={disabled}
            />
          ))
        )}
      </div>
      {device && !device.writable && kind === 'usb' && only !== 'ble' && (
        <UsbAccess key={device.id} device={device} />
      )}
      {showPin && kind === 'ble' && only !== 'usb' && device && (
        <label className="pin">
          <span>
            Badge PIN <small>Only if shown on your badge</small>
          </span>
          <input
            className="field"
            placeholder="Optional"
            autoComplete="off"
            type="password"
            inputMode="numeric"
            disabled={disabled}
            value={pin}
            maxLength={4}
            onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
          />
        </label>
      )}
    </div>
  )
}

export function DeviceDialog({
  ed,
  b,
  send,
  firmware,
  close,
  notify,
  color,
}: {
  ed: Editor
  b: Badges
  send: boolean
  firmware: () => void
  close: () => void
  notify: Notify
  color: string
}) {
  const { project, active, compiled, edit } = ed
  const [selection, setSelection] = useState(project.messages.map(() => true))
  const [pin, setPin] = useState('')
  const [progress, setProgress] = useState<number>()
  const [success, setSuccess] = useState('')
  const [failure, setFailure] = useState('')
  const [stopping, setStopping] = useState(false)
  const operation = useRef<AbortController | null>(null)
  const writing = progress !== undefined
  const selected = compiled.filter((_, i) => selection[i])
  const size = usedBytes(selected.map(x => x.slot))
  const valid = !!selected.length && size <= PROGRAM_LIMIT
  const dest = target(b, pin)
  const data = () =>
    encode(
      selected.map(x => x.slot),
      project.brightness,
    )
  useEffect(() => {
    if (b.kind === 'usb') void b.scan('usb')
    return () => {
      operation.current?.abort()
    }
  }, [])
  async function sendNow() {
    if (!dest || !valid || operation.current) return
    const controller = new AbortController()
    operation.current = controller
    setFailure('')
    setProgress(0)
    try {
      await host.awake(true).catch(() => false)
      const result = await host.write(dest, data(), controller.signal, setProgress)
      setSuccess(
        result.bytes.toLocaleString() +
          ' bytes sent over ' +
          (b.kind === 'usb' ? 'USB' : 'Bluetooth') +
          '. Check the badge display.',
      )
      setPin('')
    } catch (e) {
      setFailure(
        controller.signal.aborted
          ? 'Transfer cancelled. Send the full program again before using the badge.'
          : errorText(e),
      )
    } finally {
      operation.current = null
      setProgress(undefined)
      setStopping(false)
      void host.awake(false).catch(() => {})
    }
  }
  return (
    <Dialog
      wide={send}
      title={send ? 'Send to badge' : 'Connect badge'}
      icon={send ? Send : Settings2}
      close={close}
      locked={writing}
      className="device-dialog"
    >
      {success ? (
        <section className="success">
          <Check size={30} />
          <h2>Transfer complete</h2>
          <p>{success}</p>
          <small>On some models, USB charging resumes after the first cycle. Unplug to play normally.</small>
        </section>
      ) : (
        <section className={send ? 'send-grid' : ''}>
          {send && (
            <div className="send-list">
              <div className="field-label">
                <span>Messages to send</span>
                <Button
                  className="link small"
                  onClick={() =>
                    setSelection(selection.map((_, i) => (selection.every(Boolean) ? i === active : true)))
                  }
                  disabled={writing}
                >
                  {selection.every(Boolean) ? 'Only current' : 'Select all'}
                </Button>
              </div>
              {project.messages.map((m, i) => (
                <label className="send-row" key={m.id}>
                  <input
                    type="checkbox"
                    checked={selection[i]}
                    disabled={writing}
                    onChange={() => setSelection(selection.map((v, j) => (i === j ? !v : v)))}
                  />
                  <div className="send-thumb">
                    <Matrix mini name={label(m)} color={color} pixels={compiled[i].frames[0]} />
                  </div>
                  <span>
                    <b>{label(m)}</b>
                    <small>
                      {MODES[m.mode]} · {compiled[i].slot.columns.length} px
                    </small>
                  </span>
                </label>
              ))}
              <Memory size={size} />
              {selected.some(c => !c.slot.columns.some(Boolean)) && (
                <p className="warning">At least one selected message is blank.</p>
              )}
              {selected.some(c => c.slot.columns.length > STOCK_COLUMNS) && (
                <p className="warning">
                  Stock build B can cut off messages over 2,040 columns. Use Long text or Fit for stock in
                  Animate.
                </p>
              )}
              {selected.some(c => c.missing.length > 0) && (
                <p className="warning">Unsupported characters will display as “?”.</p>
              )}
            </div>
          )}
          <div className="destination">
            <DevicePicker b={b} pin={pin} setPin={setPin} showPin={send} disabled={writing} />
            <details open={!send}>
              <summary>
                <ChevronsLeftRight size={16} /> Frame layout
              </summary>
              <Select<44 | 48>
                label="Frame width"
                disabled={writing}
                value={project.stride}
                options={[
                  [48, '48 columns · padded'],
                  [44, '44 columns · packed'],
                ]}
                change={stride => edit({ ...project, stride })}
              />
              <p>
                Switch layouts if an animation drifts sideways or adds a blank frame. Open firmware uses 44
                columns.
              </p>
            </details>
            {send && (
              <p className="overwrite">
                Sending replaces all stored messages. Selected messages fill slots from 1 in the order shown.
              </p>
            )}
          </div>
        </section>
      )}
      {(writing || failure) && (
        <div className="transfer-log" role="status">
          {failure ? (
            <p className="warning">{failure}</p>
          ) : (
            <>
              <span>
                {stopping ? 'Stopping…' : 'Transferring…'} {Math.round((progress || 0) * 100)}%
              </span>
              <progress max={1} value={progress} />
            </>
          )}
        </div>
      )}
      <footer>
        {!send && (
          <Button icon={Cpu} className="outline" onClick={firmware} disabled={b.busy}>
            Firmware
          </Button>
        )}
        {send && !success && !writing && (
          <Button
            icon={Download}
            disabled={!valid}
            label="Export binary program"
            onClick={() =>
              void save(
                cleanName(project.name) + '.bin',
                new Blob([Uint8Array.from(data())], { type: 'application/octet-stream' }),
                notify,
              )
            }
          >
            Binary
          </Button>
        )}
        <span className="spacer" />
        {writing ? (
          <Button
            disabled={stopping}
            className="outline"
            onClick={() => {
              setStopping(true)
              operation.current?.abort()
            }}
          >
            Cancel transfer
          </Button>
        ) : success || !send ? (
          <Button className="primary" icon={Check} onClick={close}>
            Done
          </Button>
        ) : (
          <>
            <Button onClick={close}>Cancel</Button>
            <Button className="primary" disabled={!dest || !valid} icon={Send} onClick={() => void sendNow()}>
              Send now
            </Button>
          </>
        )}
      </footer>
    </Dialog>
  )
}
