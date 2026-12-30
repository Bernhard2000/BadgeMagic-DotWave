import { useEffect, useState } from 'react'
import {
  ArrowLeftRight,
  BatteryCharging,
  Bluetooth,
  BookmarkPlus,
  Camera,
  Clock3,
  ListMusic,
  Minus,
  PartyPopper,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Square,
  Timer,
  Trophy,
  WandSparkles,
} from 'lucide-react'
import { host } from '../core/host'
import type { Team } from '../core/live'
import { clamp } from '../core/matrix'
import type { LiveMode, LiveSettings } from '../core/onair'
import { artMessage, label } from '../core/project'
import { session } from '../core/session'
import { partyTarget, storedParty } from '../core/show'
import { STORED_FRAMES, visualLoop, visuals } from '../core/visuals'
import { Button, Dialog, Select, Toggle, type Notify } from './common'
import { DevicePicker, target, type Badges } from './Devices'
import { Matrix } from './Matrix'
import { PartyPanel } from './Party'
import type { Editor } from './useEditor'
import type { LiveState } from './useLive'
import type { Saving } from './useSaving'
import './live.css'

const modes = [
  ['party', 'New Year', PartyPopper],
  ['visual', 'Visuals', WandSparkles],
  ['clock', 'Clock', Clock3],
  ['timer', 'Countdown', Timer],
  ['score', 'Scores', Trophy],
  ['loop', 'Playlist', ListMusic],
] as const

export function Live({
  ed,
  b,
  live,
  replace,
  color,
  close,
  notify,
}: {
  ed: Editor
  b: Badges
  live: LiveState
  replace: Saving['open']
  color: string
  close: () => void
  notify: Notify
}) {
  const { settings, change, state, program } = live
  const { mode, seconds, twelve, teams, total, timer, all, loop } = settings
  const [, redraw] = useState(0)
  const [pin, setPin] = useState('')
  const [connect, setConnect] = useState(false)
  const [exempt, setExempt] = useState(true)
  const now = Date.now()
  const face = program.face(now)
  const busy = state.phase !== 'idle'
  const destination = target(b, pin)
  const android = b.info?.platform === 'android'
  const countdown = timer.started !== null && timer.started + timer.left > now
  const over = timer.started !== null && !countdown
  const playing = loop.started !== null
  const elapsed = loop.elapsed + (loop.started === null ? 0 : Math.max(0, now - loop.started))
  const playingIndex = program.message?.(now) ?? 0

  useEffect(() => {
    const ms = mode === 'party' || (mode === 'loop' && playing) ? 50 : mode === 'score' ? 0 : 120
    if (!ms) return
    const id = setInterval(() => redraw(n => n + 1), ms)
    return () => clearInterval(id)
  }, [mode, playing])
  useEffect(() => {
    if (!android) return
    const check = () => {
      if (!document.hidden) void host.battery(false).then(setExempt, () => {})
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [android])

  function setMode(next: LiveMode) {
    const update: Partial<LiveSettings> = { mode: next, rehearsal: null }
    if (next === 'loop' && !playing) update.loop = { first: ed.active, elapsed: 0, started: Date.now() }
    change(update)
  }
  function adjust(i: number, part: Partial<Team>) {
    const next: [Team, Team] = [...teams]
    next[i] = { ...next[i], ...part }
    change({ teams: next })
  }
  function resetTimer(value = total) {
    const length = clamp(Math.round(value), 0, 5999)
    change({ total: length, timer: { left: length * 1000, started: null } })
  }
  function chooseBadge() {
    setConnect(true)
    setPin('')
    if (b.kind !== 'ble' || !b.list.length) void b.scan('ble')
  }
  async function start() {
    if (destination?.kind !== 'ble') return
    if (program.end !== undefined && program.end <= Date.now()) {
      notify('This date has passed. Choose another one.', true)
      return
    }
    const code = destination
    setPin('')
    await session.start(code, b.device?.name ?? 'Badge', program)
  }
  function storeVisual() {
    const visual = visuals.find(v => v.name === face.caption)!
    if (!ed.add(artMessage(visualLoop(visual.id, STORED_FRAMES), visual.name))) return
    close()
    notify(visual.name + ' added as an animation')
  }
  function createSet() {
    const at = partyTarget(settings.party, new Date())
    if (at === null) {
      notify('Choose a date and time first.', true)
      return
    }
    const set = storedParty(settings.party, at, ed.project.stride)
    replace(set, undefined, 2)
    close()
    notify('Stored show ready · Undo brings back your messages')
  }
  const words = {
    idle: 'Preview only',
    connecting: 'Connecting…',
    playing: 'Live' + (state.device ? ' · ' + state.device : ''),
    reconnecting: 'Reconnecting…',
    stopping: 'Disconnecting…',
  }
  return (
    <Dialog wide title="Live display" icon={Radio} className="live-desk" close={close}>
      <section>
        <div className="reader-display">
          <Matrix pixels={face.pixels} color={color} name={face.caption} />
        </div>
        <div className="live-state">
          <span className={state.phase === 'playing' ? 'live' : state.phase}>
            <i />
            {settings.rehearsal && mode === 'party' ? 'Rehearsal · ' : ''}
            {words[state.phase]}
          </span>
          <span>{face.caption.replace(/:[a-z0-9-]+:/g, '').trim()}</span>
        </div>
        <div className="reader-modes">
          {modes.map(([id, text, I]) => (
            <Button key={id} icon={I} aria-pressed={mode === id} onClick={() => setMode(id)}>
              {text}
            </Button>
          ))}
        </div>
        <div className="live-controls">
          {mode === 'party' ? (
            <PartyPanel settings={settings} change={change} store={createSet} />
          ) : mode === 'visual' ? (
            <div className="visual-settings">
              <div className="party-scenes">
                {[{ id: 'mix', name: 'Mix' } as const, ...visuals].map(({ id, name }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={settings.visual === id}
                    onClick={() => change({ visual: id })}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <Button
                className="outline"
                icon={BookmarkPlus}
                disabled={ed.project.messages.length >= 8}
                onClick={storeVisual}
              >
                Save loop as message
              </Button>
            </div>
          ) : mode === 'clock' ? (
            <div className="clock-settings">
              <Toggle label="Show seconds" active={seconds} change={() => change({ seconds: !seconds })} />
              <Toggle label="12-hour clock" active={twelve} change={() => change({ twelve: !twelve })} />
            </div>
          ) : mode === 'timer' ? (
            <div className="time-settings">
              <label>
                Minutes
                <input
                  type="number"
                  className="field"
                  disabled={countdown}
                  min={0}
                  max={99}
                  value={Math.floor(total / 60)}
                  onChange={e =>
                    resetTimer(clamp(Math.trunc(Number(e.target.value)), 0, 99) * 60 + (total % 60))
                  }
                />
              </label>
              <label>
                Seconds
                <input
                  type="number"
                  className="field"
                  disabled={countdown}
                  min={0}
                  max={59}
                  value={total % 60}
                  onChange={e =>
                    resetTimer(total - (total % 60) + clamp(Math.trunc(Number(e.target.value)), 0, 59))
                  }
                />
              </label>
              <span className="spacer" />
              <Button
                className="outline"
                icon={RotateCcw}
                label="Reset countdown"
                onClick={() => resetTimer()}
              />
              <Button
                className="outline"
                icon={countdown ? Pause : Play}
                disabled={!total}
                onClick={() => {
                  const stamp = Date.now()
                  change({
                    timer: countdown
                      ? { left: Math.max(0, timer.left - (stamp - timer.started!)), started: null }
                      : { left: over ? total * 1000 : timer.left || total * 1000, started: stamp },
                  })
                }}
              >
                {countdown
                  ? 'Pause'
                  : !over && timer.left > 0 && timer.left !== total * 1000
                    ? 'Resume'
                    : 'Start'}
              </Button>
            </div>
          ) : mode === 'score' ? (
            <>
              <div className="score-teams">
                {teams.map(({ name, points }, i) => (
                  <div key={i}>
                    <input
                      aria-label={'Team ' + (i + 1)}
                      className="field"
                      value={name}
                      placeholder={i ? 'B' : 'A'}
                      maxLength={2}
                      onChange={e => adjust(i, { name: e.target.value.toUpperCase().slice(0, 2) })}
                    />
                    <Button
                      icon={Minus}
                      className="outline"
                      label={'Subtract from team ' + (i + 1)}
                      disabled={!points}
                      onClick={() => adjust(i, { points: points - 1 })}
                    />
                    <output aria-label={'Score ' + (i + 1)}>{points}</output>
                    <Button
                      icon={Plus}
                      className="primary"
                      label={'Add to team ' + (i + 1)}
                      disabled={points >= 99}
                      onClick={() => adjust(i, { points: points + 1 })}
                    />
                  </div>
                ))}
              </div>
              <div className="score-options">
                <Button
                  icon={ArrowLeftRight}
                  className="small"
                  onClick={() => change({ teams: [teams[1], teams[0]] })}
                >
                  Swap sides
                </Button>
                <Button
                  icon={RotateCcw}
                  className="small"
                  onClick={() =>
                    change({
                      teams: [
                        { ...teams[0], points: 0 },
                        { ...teams[1], points: 0 },
                      ],
                    })
                  }
                >
                  Reset scores
                </Button>
              </div>
            </>
          ) : (
            <div className="playlist">
              <div className="playlist-choose">
                <Select
                  label="Playing message"
                  value={playingIndex}
                  options={ed.project.messages.map((m, i) => [i, i + 1 + ' · ' + label(m)] as const)}
                  change={first =>
                    change({ loop: { first, elapsed: 0, started: playing ? Date.now() : null } })
                  }
                />
                <Button
                  icon={playing ? Pause : Play}
                  className="outline"
                  label={playing ? 'Pause playlist' : 'Play playlist'}
                  onClick={() => change({ loop: { ...loop, elapsed, started: playing ? null : Date.now() } })}
                />
              </div>
              <Toggle
                label="Cycle all messages"
                active={all}
                change={() =>
                  change({
                    all: !all,
                    loop: { first: playingIndex, elapsed: 0, started: playing ? Date.now() : null },
                  })
                }
              />
            </div>
          )}
        </div>
        <div className="broadcast-note">
          <p>
            {busy
              ? 'Changes appear on the badge right away. You can close this window or use other apps while it plays.'
              : 'Stream over Bluetooth to a badge with the FOSSASIA F055 service. It keeps playing in the background, your stored messages stay intact, and frames only use the badge’s RAM, not its flash memory.'}
          </p>
          {android && !exempt && (
            <Button
              className="outline battery"
              icon={BatteryCharging}
              onClick={() => void host.battery(true)}
            >
              Allow long background shows
            </Button>
          )}
          {connect && !busy && <DevicePicker b={b} pin={pin} setPin={setPin} only="ble" />}
          {state.error && (
            <p role="alert" className="warning">
              {state.error}
              {state.phase === 'reconnecting' && ' The show continues on time once the badge is back.'}
            </p>
          )}
        </div>
      </section>
      <footer>
        <Button
          icon={Camera}
          disabled={ed.project.messages.length >= 8}
          onClick={() => {
            if (ed.add(artMessage([face.pixels], face.caption.slice(0, 80)))) close()
          }}
        >
          Save frame
        </Button>
        <span className="spacer" />
        {busy ? (
          <Button
            icon={Square}
            className="outline"
            disabled={state.phase === 'stopping'}
            onClick={() => void session.stop()}
          >
            Stop broadcast
          </Button>
        ) : connect ? (
          <Button
            icon={Radio}
            className="primary"
            disabled={destination?.kind !== 'ble'}
            onClick={() => void start()}
          >
            Start broadcast
          </Button>
        ) : (
          <Button icon={Bluetooth} className="primary" onClick={chooseBadge} disabled={b.busy}>
            Choose badge
          </Button>
        )}
      </footer>
    </Dialog>
  )
}
