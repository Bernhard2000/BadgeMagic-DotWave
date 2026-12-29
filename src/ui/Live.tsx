import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeftRight,
  Bluetooth,
  Camera,
  Clock3,
  ListMusic,
  Minus,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Square,
  Timer,
  Trophy,
} from 'lucide-react'
import { errorText } from '../core/host'
import { broadcast, playlist, scoreFace, timerFace, wallClock, type Team } from '../core/live'
import { clamp } from '../core/matrix'
import { artMessage, label } from '../core/project'
import { Button, Dialog, Select, Toggle } from './common'
import { DevicePicker, target, type Badges } from './Devices'
import { Matrix } from './Matrix'
import type { Editor } from './useEditor'
import './live.css'

const modes = [
  ['clock', 'Clock', Clock3],
  ['timer', 'Countdown', Timer],
  ['score', 'Scores', Trophy],
  ['loop', 'Playlist', ListMusic],
] as const
type Mode = (typeof modes)[number][0]
type State = 'idle' | 'connecting' | 'live' | 'stopping'

export function Live({ ed, b, color, close }: { ed: Editor; b: Badges; color: string; close: () => void }) {
  const [mode, choose] = useState<Mode>('clock')
  const [seconds, showSeconds] = useState(true),
    [twelve, showTwelve] = useState(false)
  const [teams, setTeams] = useState<[Team, Team]>([
    { name: 'AT', points: 0 },
    { name: 'DE', points: 0 },
  ])
  const [total, setTotal] = useState(300)
  const [timer, setTimer] = useState<{ left: number; started: number | null }>({
    left: total * 1000,
    started: null,
  })
  const [all, setAll] = useState(true)
  const [loop, setLoop] = useState<{ first: number; elapsed: number; started: number | null }>({
    first: ed.active,
    elapsed: 0,
    started: null,
  })
  const [now, tick] = useState(() => performance.now())
  const [pin, setPin] = useState('')
  const [connect, setConnect] = useState(false)
  const [state, status] = useState<State>('idle')
  const [error, setError] = useState('')
  const session = useRef<AbortController | null>(null)
  const busy = state !== 'idle'
  const destination = target(b, pin)
  const countdown = timer.started !== null
  const playing = loop.started !== null
  const left = timer.left - (timer.started === null ? 0 : Math.max(0, now - timer.started))
  const elapsed = loop.elapsed + (loop.started === null ? 0 : Math.max(0, now - loop.started))
  const entry = playlist(ed.compiled, loop.first, elapsed, all)
  const face =
    mode === 'clock'
      ? wallClock(new Date(), seconds, twelve)
      : mode === 'timer'
        ? timerFace(left, total * 1000)
        : mode === 'score'
          ? scoreFace(teams)
          : { pixels: entry.pixels, caption: label(ed.project.messages[entry.index]) }
  const current = useRef(face.pixels)
  current.current = face.pixels

  useEffect(() => {
    const ms = mode === 'loop' && playing ? 25 : countdown ? 120 : mode === 'clock' ? 250 : 0
    if (!ms) return
    const id = setInterval(() => tick(performance.now()), ms)
    return () => clearInterval(id)
  }, [mode, playing, countdown])
  useEffect(() => {
    if (countdown && left <= 0) setTimer({ left: 0, started: null })
  }, [left, countdown])
  useEffect(() => {
    const background = () => {
      if (document.hidden && session.current) {
        status('stopping')
        session.current.abort()
      }
    }
    document.addEventListener('visibilitychange', background)
    return () => {
      document.removeEventListener('visibilitychange', background)
      session.current?.abort()
    }
  }, [])

  function setMode(next: Mode) {
    const stamp = performance.now()
    tick(stamp)
    if (next === 'loop' && !playing) setLoop({ ...loop, started: stamp })
    else if (next !== 'loop' && playing) setLoop({ ...loop, elapsed, started: null })
    choose(next)
  }
  function adjust(i: number, change: Partial<Team>) {
    const next: [Team, Team] = [...teams]
    next[i] = { ...next[i], ...change }
    setTeams(next)
  }
  function resetTimer(value = total) {
    const length = clamp(Math.round(value), 0, 5999)
    setTotal(length)
    setTimer({ left: length * 1000, started: null })
  }
  function chooseBadge() {
    setConnect(true)
    setError('')
    setPin('')
    if (b.kind !== 'ble' || !b.list.length) void b.scan('ble')
  }
  async function start() {
    if (session.current || destination?.kind !== 'ble') return
    const job = new AbortController()
    session.current = job
    setError('')
    status('connecting')
    try {
      await broadcast(
        destination,
        job.signal,
        () => current.current,
        () => {
          status('live')
          setPin('')
        },
      )
    } catch (e) {
      setError(errorText(e))
    } finally {
      session.current = null
      status('idle')
      setPin('')
    }
  }
  function stop() {
    status('stopping')
    session.current?.abort()
  }
  return (
    <Dialog wide title="Live display" icon={Radio} className="live-desk" close={close} locked={busy}>
      <section>
        <div className="reader-display">
          <Matrix pixels={face.pixels} color={color} name={face.caption} />
        </div>
        <div className="live-state">
          <span className={state}>
            <i />
            {state === 'idle'
              ? 'Preview only'
              : state === 'connecting'
                ? 'Connecting…'
                : state === 'stopping'
                  ? 'Disconnecting…'
                  : 'Live · ' + b.device?.name}
          </span>
          <span>{face.caption}</span>
        </div>
        <div className="reader-modes">
          {modes.map(([id, text, I]) => (
            <Button key={id} icon={I} aria-pressed={mode === id} onClick={() => setMode(id)}>
              {text}
            </Button>
          ))}
        </div>
        <div className="live-controls">
          {mode === 'clock' ? (
            <div className="clock-settings">
              <Toggle label="Show seconds" active={seconds} change={() => showSeconds(!seconds)} />
              <Toggle label="12-hour clock" active={twelve} change={() => showTwelve(!twelve)} />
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
                  const stamp = performance.now()
                  tick(stamp)
                  setTimer(
                    countdown
                      ? { left: Math.max(0, timer.left - (stamp - timer.started!)), started: null }
                      : { left: timer.left || total * 1000, started: stamp },
                  )
                }}
              >
                {countdown ? 'Pause' : timer.left > 0 && timer.left !== total * 1000 ? 'Resume' : 'Start'}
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
                  onClick={() => setTeams([teams[1], teams[0]])}
                >
                  Swap sides
                </Button>
                <Button
                  icon={RotateCcw}
                  className="small"
                  onClick={() =>
                    setTeams([
                      { ...teams[0], points: 0 },
                      { ...teams[1], points: 0 },
                    ])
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
                  value={entry.index}
                  options={ed.project.messages.map((m, i) => [i, i + 1 + ' · ' + label(m)] as const)}
                  change={first =>
                    setLoop({ first, elapsed: 0, started: playing ? performance.now() : null })
                  }
                />
                <Button
                  icon={playing ? Pause : Play}
                  className="outline"
                  label={playing ? 'Pause playlist' : 'Play playlist'}
                  onClick={() => setLoop({ ...loop, elapsed, started: playing ? null : performance.now() })}
                />
              </div>
              <Toggle
                label="Cycle all messages"
                active={all}
                change={() => {
                  setAll(!all)
                  setLoop({ first: entry.index, elapsed: 0, started: playing ? performance.now() : null })
                }}
              />
              <progress value={entry.position} max={1} />
            </div>
          )}
        </div>
        <div className="broadcast-note">
          {busy ? (
            <p>
              Changes appear on the badge as you make them. Keep Dotwave open. Stop to return to the stored
              messages.
            </p>
          ) : (
            <p>
              Stream over Bluetooth to a badge with the FOSSASIA F055 service. Stored messages stay intact.
              The app must remain open.
            </p>
          )}
          {connect && !busy && <DevicePicker b={b} pin={pin} setPin={setPin} only="ble" />}
          {error && (
            <p role="alert" className="warning">
              {error}
            </p>
          )}
        </div>
      </section>
      <footer>
        <Button
          icon={Camera}
          disabled={busy || ed.project.messages.length >= 8}
          onClick={() => {
            if (ed.add(artMessage([face.pixels], face.caption.slice(0, 80)))) close()
          }}
        >
          Save frame
        </Button>
        <span className="spacer" />
        {busy ? (
          <Button icon={Square} className="outline" disabled={state === 'stopping'} onClick={stop}>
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
