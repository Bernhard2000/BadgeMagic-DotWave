import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Bluetooth,
  Check,
  ChevronRight,
  CircuitBoard,
  Cpu,
  Radar,
  Save,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
  Usb,
  Zap,
} from 'lucide-react'
import { host, errorText, type Device } from '../core/host'
import {
  confirmed,
  layouts,
  releases,
  selectImage,
  type BadgeInfo,
  type FirmwareStatus,
  type Image,
  type Probe,
  type Receipt,
  verdict,
} from '../core/firmware'
import { compile, textMessage } from '../core/project'
import { Button, Choice, CopyCommand, Dialog } from './common'
import { Matrix } from './Matrix'
import './firmware.css'

const official = releases.find(r => r.download)!
const display = compile({ ...textMessage(official.version), mode: 4 }, 48).frames[0]
type View = 'overview' | 'helper' | 'board' | 'review' | 'complete'
/** The bootloader leaves after about ten seconds, so look for it often. */
const WATCH_MS = 500
type Busy = 'scan' | 'probe' | 'install' | 'radio'

// A badge in normal HID mode cannot also be the WCH bootloader on another device.
function soleLoader(status?: FirmwareStatus) {
  return status?.badges.length === 0 && status.loaders.length === 1 ? status.loaders[0] : undefined
}

function Identity({ badge, read }: { badge: BadgeInfo; read?: () => void }) {
  const title =
    badge.family === 'stock'
      ? 'Likely stock firmware'
      : badge.family === 'open'
        ? 'FOSSASIA firmware'
        : 'Unknown firmware'
  return (
    <div className="fw-badge">
      <span className="fw-indicator">
        <Usb size={22} />
      </span>
      <div>
        <b>{badge.name}</b>
        <small>{badge.detail}</small>
        <p>
          {title} · {badge.version || 'Version unavailable'}
        </p>
        {badge.canRequestAccess && (
          <Button className="outline small" onClick={read} disabled={!read}>
            Read USB version
          </Button>
        )}
      </div>
    </div>
  )
}

function Release() {
  return (
    <div className="fw-release">
      <div className="fw-display" aria-hidden="true">
        <Matrix name="Bundled firmware" pixels={display} color="#c1f86a" />
      </div>
      <div>
        <small className="fw-caption">Bundled firmware</small>
        <h3>FOSSASIA {official.version} or newer</h3>
        <p>
          Stream live frames over Bluetooth, use the on-badge menu and read the installed version over USB.
          The newer build has a steadier display.
        </p>
      </div>
    </div>
  )
}

function BluetoothRevision({
  busy,
  exclusive,
}: {
  busy?: Busy
  exclusive: (job: () => Promise<void>) => void
}) {
  const [results, setResults] = useState<Device[]>()
  const [selected, select] = useState('')
  const [version, setVersion] = useState('')
  const [failure, setFailure] = useState('')
  function radio(read: boolean) {
    exclusive(async () => {
      setVersion('')
      setFailure('')
      try {
        if (read && selected) {
          const response = await host.firmwareBle(selected)
          if (!response?.version) throw new Error('No firmware revision was reported.')
          setVersion(response.version)
        } else {
          setResults(undefined)
          select('')
          const devices = await host.scan('ble')
          setResults(devices)
          if (devices.length === 1) select(devices[0].id)
        }
      } catch (e) {
        setFailure(errorText(e))
      }
    })
  }
  return (
    <details className="fw-probe">
      <summary>
        <Bluetooth size={18} />
        Read a Bluetooth version
        <ChevronRight size={16} />
      </summary>
      <p>
        Enable Bluetooth transfer mode on the badge. This reads the standard firmware revision if available.
        Installation requires USB.
      </p>
      {results?.map(d => (
        <Choice
          key={d.id}
          title={d.name}
          description={d.detail}
          disabled={!!busy}
          active={selected === d.id}
          onClick={() => {
            select(d.id)
            setVersion('')
            setFailure('')
          }}
        />
      ))}
      <div className="fw-radio">
        <Button className="outline small" icon={Bluetooth} disabled={!!busy} onClick={() => radio(false)}>
          Scan Bluetooth
        </Button>
        <Button className="outline small" disabled={!!busy || !selected} onClick={() => radio(true)}>
          Read version
        </Button>
      </div>
      <div role="status">
        {busy === 'radio' ? (
          <p>{results ? 'Reading version…' : 'Scanning nearby badges…'}</p>
        ) : failure ? (
          <p className="warning">{failure}</p>
        ) : results?.length === 0 ? (
          <p>No nearby badge found. Check Bluetooth transfer mode.</p>
        ) : (
          version && <b>Firmware revision · {version}</b>
        )}
      </div>
    </details>
  )
}

function EnterIsp({ family }: { family?: BadgeInfo['family'] }) {
  return (
    <div className="fw-instructions">
      {family !== 'open' && (
        <>
          <p>
            <b>Stock firmware · First install</b>
            <br />
            No verified USB-only method with the case closed. The chip checks the boot button when power first
            arrives. The battery keeps it powered when you reconnect USB.
          </p>
          <p>
            The documented procedure requires opening the case, checking the board and disconnecting the
            battery before connecting USB with KEY2 held. If you can’t do that safely, keep the stock
            firmware. Don’t drain the battery or short any components.
          </p>
        </>
      )}
      {family !== 'stock' && (
        <p>
          <b>FOSSASIA firmware already installed · Case closed</b>
          <br />
          Connect a USB data cable. Hold KEY2 (PB22) for about 2–3 seconds until one dot lights up, then
          release it. KEY2 is near USB on many boards and at the opposite end on some USB-C models. Look for
          the WCH bootloader (4348:55e0) within about 10 seconds.
        </p>
      )}
    </div>
  )
}

function Marker({ result }: { result: Probe }) {
  const { fits, title, text } = verdict(result)
  return (
    <div className={'fw-report ' + fits} role="status">
      <small>
        {result.chip} · Bootloader {result.bootloader}
        {result.marker !== 'unknown' && ' · Stock marker ' + result.marker}
      </small>
      <b>{title}</b>
      <p>{text}</p>
    </div>
  )
}

function Backup() {
  return (
    <details className="fw-help">
      <summary>
        <Save size={16} /> Keep a copy of the stock firmware first
      </summary>
      <p>
        Dotwave has no backup or rollback. Before the first install, FOSSASIA’s separate Python tool can save
        the original firmware and settings from a CH582 with bootloader 02.40. Recovery is not guaranteed.
      </p>
      <code tabIndex={0}>https://github.com/fossasia/badgemagic-firmware/tree/master/tools/oem-dump</code>
    </details>
  )
}

function FileInfo({ image }: { image: Image }) {
  return (
    <div className="fw-file">
      <ShieldCheck size={19} />
      <div>
        <b>{image.filename}</b>
        <details>
          <summary>{image.bytes.toLocaleString()} bytes · SHA-256</summary>
          <code>{image.sha256}</code>
        </details>
      </div>
    </div>
  )
}

function BoardChoices({
  board,
  keys,
  wiring,
  onChange,
}: {
  board: string
  keys: string
  wiring: string
  onChange: (board: string, keys: string, wiring: string) => void
}) {
  return (
    <>
      <fieldset>
        <legend>Connector and board revision</legend>
        <div className="fw-choices">
          {layouts.map(([id, port, generation]) => (
            <Button key={id} aria-pressed={id === board} onClick={() => onChange(id, '', '')}>
              <span className={'fw-port' + (port === 'Micro-USB' ? ' micro' : '')} />
              <b>{port}</b>
              <small>{generation}</small>
            </Button>
          ))}
        </div>
      </fieldset>
      <fieldset disabled={!board}>
        <legend>Buttons on the badge</legend>
        <div className="fw-choices">
          {['2', '4'].map(n => (
            <Button key={n} aria-pressed={keys === n} onClick={() => onChange(board, n, '')}>
              {n} buttons
            </Button>
          ))}
        </div>
      </fieldset>
      {board === 'usb-c-gen2' && keys === '2' && (
        <fieldset>
          <legend>Second-generation wiring</legend>
          <div className="fw-choices">
            <Button aria-pressed={wiring === 'standard'} onClick={() => onChange(board, keys, 'standard')}>
              Standard
            </Button>
            <Button aria-pressed={wiring === 'top'} onClick={() => onChange(board, keys, 'top')}>
              KEY2 at top
            </Button>
          </div>
        </fieldset>
      )}
    </>
  )
}

export function Firmware({ close }: { close: () => void }) {
  const [view, setView] = useState<View>('overview')
  const [inventory, setInventory] = useState<FirmwareStatus>()
  const [busy, setBusy] = useState<Busy>()
  const pending = useRef(false)
  const [progress, setProgress] = useState({ fraction: 0, stage: '' })
  const [error, setError] = useState('')
  const [probe, setProbe] = useState<Probe>()
  const [receipt, setReceipt] = useState<Receipt>()
  const [board, setBoard] = useState('')
  const [keys, setKeys] = useState('')
  const [wiring, setWiring] = useState('')
  const [version, setVersion] = useState(releases[0].version)
  const [physical, setPhysical] = useState(false)
  const [risk, setRisk] = useState(false)
  const [word, setWord] = useState('')
  const [scanned, setScanned] = useState(false)
  const [watching, setWatching] = useState(false)
  const polling = useRef<Promise<unknown>>(undefined)
  const section = useRef<HTMLElement>(null)
  const image = selectImage(board, keys, wiring, version)
  const family = inventory?.badges.length === 1 ? inventory.badges[0].family : undefined
  const loader = soleLoader(inventory)
  const mixed = !!(inventory?.badges.length && inventory.loaders.length)
  const writable = !!(inventory?.available && loader?.writable)
  const ready = view === 'review' && physical && risk && word === 'FLASH' && scanned && writable && !busy

  function clearConsent() {
    setPhysical(false)
    setRisk(false)
    setWord('')
    setScanned(false)
  }
  function change(board: string, keys: string, wiring: string) {
    setBoard(board)
    setKeys(keys)
    setWiring(wiring)
    clearConsent()
  }
  function show(view: View) {
    setError('')
    clearConsent()
    setWatching(view === 'helper')
    setView(view)
  }

  useEffect(() => {
    const dialog = section.current?.closest('dialog')
    if (dialog) dialog.scrollTop = 0
    if (view !== 'overview') section.current?.focus({ preventScroll: true })
  }, [view, busy === 'install'])

  const update = (fraction: number, stage?: string) => setProgress({ fraction, stage: stage || 'Working…' })
  async function operation(type: Busy, job: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(type)
    setError('')
    // Requests to the badge never overlap.
    await polling.current?.catch(() => {})
    update(0, type === 'install' ? 'Waiting for confirmation…' : 'Checking USB…')
    try {
      await job()
    } catch (e) {
      setError(errorText(e))
      setScanned(false)
      if (type !== 'scan') setInventory(undefined)
      if (type === 'install') {
        setWord('')
        setRisk(false)
      }
    } finally {
      pending.current = false
      setBusy(undefined)
    }
  }

  function scan(requestAccess = false) {
    void operation('scan', async () => {
      setInventory(undefined)
      setScanned(false)
      const result = await host.firmwareStatus(requestAccess)
      if (!Array.isArray(result?.badges) || !Array.isArray(result?.loaders))
        throw new Error('Update the app to check firmware.')
      setInventory(result)
      setScanned(view === 'review')
    })
  }
  useEffect(() => {
    scan()
  }, [])
  const checked = useRef('')
  // Wait for the bootloader and react at once. Looking at the USB devices does not touch them.
  useEffect(() => {
    if (!watching || busy) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const look = async () => {
      if (pending.current || stopped) return
      const request = host.firmwareStatus()
      polling.current = request
      try {
        const result = await request
        if (stopped) return
        setInventory(result)
        const found = soleLoader(result)
        if (!found) checked.current = ''
        // Keep the result of a scan on screen. Without a single loader Install stays locked anyway.
        if (view === 'review' && result.loaders.length) setScanned(true)
        if (view === 'helper' && result.available && found?.writable && checked.current !== found.id) {
          checked.current = found.id
          return probeLoader(found.id)
        }
      } catch (e) {
        if (!stopped) {
          setError(errorText(e))
          setWatching(false)
        }
        return
      }
      if (!stopped) timer = setTimeout(look, WATCH_MS)
    }
    void look()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [watching, busy, view])

  function probeLoader(id: string) {
    void operation('probe', async () => {
      setProbe(undefined)
      setProbe(await host.probe(id, update))
    })
  }
  const unsuitable = probe && verdict(probe).fits === 'no'

  function install() {
    if (!ready || !image || !loader) return
    // Every attempt needs a new, deliberate look at the USB devices.
    setWatching(false)
    void operation('install', async () => {
      const result = await host.install(loader.id, image, word, update)
      if (!confirmed(result, image))
        throw new Error('Could not confirm verification of the selected image. Check the badge in ISP mode.')
      setReceipt(result)
      setInventory(undefined)
      setProbe(undefined)
      show('complete')
    })
  }
  const scanning = busy === 'scan'
  const checking = busy === 'probe'
  const installing = busy === 'install'
  const scanButton = (
    <Button
      icon={RefreshCw}
      className={'outline fw-scan' + (scanning ? ' scanning' : '')}
      disabled={!!busy}
      onClick={() => scan()}
    >
      {scanning ? 'Scanning…' : 'Scan USB'}
    </Button>
  )
  const access = loader && !loader.writable && loader.accessCommand && (
    <div className="permission-note">
      <b>Bootloader access needed</b>
      <p>
        Run this check in a Linux terminal for this USB connection, then scan again. The normal message access
        rule does not cover ISP mode.
      </p>
      <CopyCommand key={loader.id} command={loader.accessCommand} />
    </div>
  )
  const loaderStatus = inventory && (
    <>
      {mixed ? (
        <p className="warning">
          A normal badge and a separate bootloader are connected. Leave only the intended badge attached.
        </p>
      ) : inventory.loaders.length > 1 ? (
        <p className="warning">Multiple bootloaders found. Disconnect the others and scan again.</p>
      ) : loader ? (
        <div className="fw-badge">
          <span className="fw-indicator">
            <Cpu size={21} />
          </span>
          <div>
            <b>{loader.name}</b>
            <small>{loader.detail}</small>
            <p>{loader.writable ? 'ISP mode detected' : 'USB access required'}</p>
          </div>
        </div>
      ) : null}
      {access}
      {!inventory.available && !mixed && (
        <p className="warning">
          {inventory.reason || 'The firmware installer is unavailable in this build.'}
        </p>
      )}
    </>
  )
  const meter = (
    <div role="status" className="fw-meter">
      <b>
        {progress.stage}
        <span>{Math.round(progress.fraction * 100)}%</span>
      </b>
      <progress max={1} value={progress.fraction} aria-label="Firmware progress" />
    </div>
  )
  return (
    <Dialog
      title="Badge firmware"
      icon={Cpu}
      close={close}
      locked={installing || checking || busy === 'radio'}
      className="firmware"
    >
      <section ref={section} tabIndex={-1}>
        {installing ? (
          <div className="fw-center">
            <Zap size={32} />
            <h3>Installing FOSSASIA {image?.version}</h3>
            <p>
              Confirm the board in the system prompt. Keep the badge connected and the app open until
              verification finishes.
            </p>
            {meter}
          </div>
        ) : view === 'complete' && receipt ? (
          <div className="fw-center" role="status">
            <BadgeCheck size={42} />
            <h3>Firmware verified</h3>
            <p>
              FOSSASIA {receipt.version} · {receipt.bytes.toLocaleString()} bytes
              <br />
              {receipt.variant}
            </p>
            <p>
              {receipt.rebooted
                ? 'The bootloader acknowledged the restart.'
                : 'The restart was not confirmed. Reconnect USB if the badge does not return.'}{' '}
              Check the display and scan again to read the running version.
            </p>
            <p>
              Use 44-column packed frames for animation. Select LED Badge Magic in Bluetooth for live
              playback.
            </p>
          </div>
        ) : view === 'overview' ? (
          <>
            <div className="fw-row">
              <h3>USB devices</h3>
              {scanButton}
            </div>
            <div className="fw-identities" aria-live="polite">
              {scanning && <p>Looking for badges and bootloaders…</p>}
              {inventory && !inventory.badges.length && !inventory.loaders.length && (
                <div className="fw-badge">
                  <span className="fw-indicator muted">
                    <Usb size={22} />
                  </span>
                  <div>
                    <b>No badge detected</b>
                    <p>Connect a badge with a USB data cable, then scan again.</p>
                  </div>
                </div>
              )}
              {inventory?.badges.map(b => (
                <Identity key={b.detail} badge={b} read={busy ? undefined : () => scan(true)} />
              ))}
              {loaderStatus}
            </div>
            {inventory?.badges.some(b => b.family === 'stock') && (
              <p className="fw-explain">
                Both known stock builds use the CH583 label. It cannot identify the chip or board. There is no
                verified USB-only first install with the case closed.
              </p>
            )}
            {probe && <Marker result={probe} />}
            <button type="button" className="fw-start" disabled={!!busy} onClick={() => show('helper')}>
              <Radar size={22} />
              <span>
                <b>Bootloader guide</b>
                <small>Watch for the USB bootloader and check the badge without writing</small>
              </span>
              <ChevronRight size={18} />
            </button>
            <BluetoothRevision busy={busy} exclusive={job => void operation('radio', job)} />
            <Release />
            <p className="fw-explain">
              Optional USB installation for 44 × 11 CH582M badges only. You can send messages without changing
              firmware.
            </p>
          </>
        ) : view === 'helper' ? (
          <>
            <h3>Bootloader guide</h3>
            <p>
              Connect only this badge. Dotwave waits for the USB bootloader, then reads the chip, bootloader
              version and any recorded board number. This check never starts an install.
            </p>
            <div className="fw-watch" role="status">
              {checking ? (
                meter
              ) : (
                <>
                  <span className={'fw-radar' + (watching ? ' on' : '')}>
                    <Radar size={20} />
                  </span>
                  <b>
                    {loader
                      ? 'Bootloader found'
                      : watching
                        ? 'Waiting for the bootloader…'
                        : 'Not looking for a badge'}
                  </b>
                  {!watching && (
                    <Button className="outline small" onClick={() => setWatching(true)}>
                      Look again
                    </Button>
                  )}
                </>
              )}
            </div>
            {probe && <Marker result={probe} />}
            {loaderStatus}
            {!inventory?.loaders.length && <EnterIsp family={family} />}
            {inventory?.prepareCommand && (
              <details className="fw-help">
                <summary>Linux bootloader access</summary>
                <p>
                  If you plan to use the bootloader, this optional command grants USB access to the active
                  desktop user on future connections. It cannot put the badge into bootloader mode.
                </p>
                <CopyCommand command={inventory.prepareCommand} />
              </details>
            )}
            <Backup />
          </>
        ) : view === 'board' ? (
          <>
            <small className="fw-caption">Step 1 of 2 · Hardware</small>
            <h3>Match the circuit board</h3>
            <p>
              Check the chip marking and count the LED columns. USB-C boards have multiple revisions. If
              you’re unsure about the wiring, stop here.
            </p>
            <BoardChoices {...{ board, keys, wiring, onChange: change }} />
            <fieldset>
              <legend>Firmware version</legend>
              {releases.map(r => (
                <Choice
                  key={r.version}
                  title={(r.download ? 'Official release · ' : 'Steadier display · ') + r.version}
                  description={
                    r.download
                      ? 'Refreshes the display 45 times per second. Text can flicker and stutter.'
                      : 'Unreleased FOSSASIA code with two Dotwave changes. Refreshes the display 360 times per second, scrolls evenly with steady brightness and plays new messages right after a transfer.'
                  }
                  active={version === r.version}
                  onClick={() => {
                    setVersion(r.version)
                    clearConsent()
                  }}
                />
              ))}
            </fieldset>
            {image && <FileInfo image={image} />}
            <details className="fw-help">
              <summary>Hardware reference</summary>
              <p>
                Compare your board with FOSSASIA’s drawings and check the release notes before installing. The
                app works offline. Copy this address into a browser for the guide.
              </p>
              <code tabIndex={0}>
                https://github.com/fossasia/badgemagic-firmware/blob/release-0.2/CH582.md
              </code>
            </details>
            <label className="fw-check">
              <input
                type="checkbox"
                checked={physical}
                disabled={!image}
                onChange={e => setPhysical(e.target.checked)}
              />
              <span>I checked the CH582M marking, 44 × 11 display and selected board wiring.</span>
            </label>
          </>
        ) : view === 'review' && image ? (
          <>
            <small className="fw-caption">Step 2 of 2 · USB installation</small>
            <h3>Review the update</h3>
            <FileInfo image={image} />
            <Backup />
            <div className="fw-caution">
              <TriangleAlert size={18} />
              <div>
                <b>Flashing replaces the installed firmware.</b>
                <p>
                  It resets chip configuration and can erase messages and settings. The wrong board or an
                  interrupted write can leave the badge unusable. There is no automatic backup or rollback.
                </p>
              </div>
            </div>
            <label className="fw-check">
              <input
                type="checkbox"
                checked={risk}
                onChange={e => {
                  setRisk(e.target.checked)
                  setWord('')
                }}
              />
              <span>I accept the risk of losing data and the original firmware.</span>
            </label>
            <label className="fw-confirm">
              <span>
                Type <b>FLASH</b> to confirm
              </span>
              <input
                className="field"
                disabled={!risk}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={5}
                value={word}
                onChange={e => setWord(e.target.value)}
              />
            </label>
            <details className="fw-help">
              <summary>How to enter the USB bootloader</summary>
              <EnterIsp family={family} />
            </details>
            <div className="fw-connect" aria-live="polite">
              {scanned && inventory && inventory.loaders.length === 0 ? (
                <p className="warning">No bootloader found. Enter ISP mode and scan USB again.</p>
              ) : (
                !scanned && (
                  <p>
                    {watching
                      ? 'Finish the checks above, then start the bootloader. Dotwave is waiting for it. Install becomes available as soon as it appears, for about ten seconds.'
                      : 'Prepare the checks above, then enter ISP mode and scan USB within 10 seconds.'}{' '}
                    Only a CH582 bootloader reporting 02.40 can proceed.
                  </p>
                )
              )}
              {scanned && loaderStatus}
            </div>
          </>
        ) : null}
        {error && (
          <div className="fw-error" role="alert">
            <p>{error}</p>
            {view === 'review' && (
              <p>
                If programming was interrupted, re-enter ISP mode and install the matching image again. Check
                the board and cable before retrying.
              </p>
            )}
          </div>
        )}
      </section>
      {!installing && (
        <footer>
          {view === 'overview' && (
            <>
              <Button onClick={close} disabled={!!busy}>
                Done
              </Button>
              <span className="spacer" />
              <Button
                className="primary"
                icon={CircuitBoard}
                onClick={() => show('board')}
                disabled={!!busy || !inventory?.available || unsuitable}
              >
                Prepare install
              </Button>
            </>
          )}
          {view === 'helper' && (
            <>
              <Button icon={ArrowLeft} disabled={checking} onClick={() => show('overview')}>
                Back
              </Button>
              <span className="spacer" />
              <Button
                className="primary"
                icon={CircuitBoard}
                onClick={() => show('board')}
                disabled={!!busy || !inventory?.available || unsuitable}
              >
                Prepare install
              </Button>
            </>
          )}
          {view === 'board' && (
            <>
              <Button icon={ArrowLeft} onClick={() => show('overview')}>
                Back
              </Button>
              <span className="spacer" />
              <Button
                className="primary"
                icon={ArrowRight}
                disabled={!image || !physical || unsuitable}
                onClick={() => {
                  setView('review')
                  setScanned(false)
                  setWatching(true)
                }}
              >
                Review
              </Button>
            </>
          )}
          {view === 'review' && (
            <>
              <Button
                icon={ArrowLeft}
                label="Back to board"
                disabled={!!busy}
                onClick={() => show('board')}
              />
              <span className="spacer" />
              {scanButton}
              <Button className="destructive" icon={Zap} disabled={!ready} onClick={install}>
                Install
              </Button>
            </>
          )}
          {view === 'complete' && (
            <>
              <Button
                icon={RefreshCw}
                onClick={() => {
                  show('overview')
                  scan()
                }}
              >
                Check version
              </Button>
              <span className="spacer" />
              <Button className="primary" icon={Check} onClick={close}>
                Done
              </Button>
            </>
          )}
        </footer>
      )}
    </Dialog>
  )
}
