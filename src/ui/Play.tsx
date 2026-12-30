import { useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Bluetooth,
  BookmarkPlus,
  Coins,
  Dices,
  Disc,
  Gamepad2,
  Play as PlayIcon,
  Rabbit,
  Sparkles,
  Square,
  Users,
  Worm,
} from 'lucide-react'
import { games, type Game, type GameId, type Key } from '../core/games'
import {
  askOracle,
  drawName,
  flipCoin,
  parseNames,
  revealAt,
  rollDice,
  storedReveal,
  type Reveal,
} from '../core/luck'
import { blank, centered, clamp, MASK, type Pixels } from '../core/matrix'
import { artMessage } from '../core/project'
import { session } from '../core/session'
import { defaults, textPixels } from '../core/text'
import { STORED_FRAMES } from '../core/visuals'
import { Button, Dialog, Select, Toggle, type Notify } from './common'
import { DevicePicker, target, type Badges } from './Devices'
import { Matrix } from './Matrix'
import { readSetting, writeSetting, type Editor } from './useEditor'
import { useMirror } from './useMirror'
import './play.css'

const arcade = [
  ['snake', 'Snake', Worm],
  ['pong', 'Pong', Disc],
  ['jump', 'Jump', Rabbit],
] as const
const tools = [
  ['dice', 'Dice', Dices],
  ['coin', 'Coin', Coins],
  ['oracle', 'Oracle', Sparkles],
  ['names', 'Names', Users],
] as const
type Tool = (typeof tools)[number][0]
type Mode = GameId | Tool
const isGame = (mode: Mode): mode is GameId => games.some(g => g.id === mode)
const modes = [...games.map(g => g.id), ...tools.map(t => t[0])] as Mode[]
const keys: Record<string, Key | undefined> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  w: 'up',
  s: 'down',
  a: 'left',
  d: 'right',
  ' ': 'up',
}
const words = (text: string) => centered(textPixels(text, { ...defaults, font: 'tall' }).columns)
const titles: Record<Mode, Pixels> = {
  snake: words('SNAKE'),
  pong: words('PONG'),
  jump: words('JUMP'),
  dice: words(':dice: ?'),
  coin: words('? ?'),
  oracle: words('ASK ME'),
  names: words('WHO?'),
}
const best = (id: GameId) => Math.max(0, Math.trunc(Number(readSetting('best.' + id, '0'))) || 0)

export function Play({
  ed,
  b,
  color,
  close,
  notify,
}: {
  ed: Editor
  b: Badges
  color: string
  close: () => void
  notify: Notify
}) {
  const [mode, setMode] = useState<Mode>(() => {
    const saved = readSetting('play', 'snake') as Mode
    return modes.includes(saved) ? saved : 'snake'
  })
  const [pixels, show] = useState<Pixels>(titles[mode])
  const [phase, setPhase] = useState<'ready' | 'running' | 'over'>('ready')
  const [score, setScore] = useState(0)
  const [record, setRecord] = useState(() => (isGame(mode) ? best(mode) : 0))
  const [count, setCount] = useState(2)
  const [names, setNames] = useState(() => readSetting('names', ''))
  const [without, setWithout] = useState(true)
  const [german, setGerman] = useState(
    () => readSetting('templates', navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en') === 'de',
  )
  const [reveal, setReveal] = useState<Reveal | null>(null)
  const [pin, setPin] = useState('')
  const [connect, setConnect] = useState(false)
  const game = useRef<Game | null>(null)
  const held = useRef(new Set<Key>())
  const film = useRef<Pixels[]>([])
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const board = useRef<HTMLDivElement>(null)
  const latest = useRef(pixels)
  latest.current = pixels
  const mirror = useMirror(() => latest.current)
  const list = parseNames(names)
  const playing = isGame(mode) ? games.find(g => g.id === mode)! : undefined

  function change(next: Mode) {
    game.current = null
    held.current.clear()
    film.current = []
    setMode(next)
    setPhase('ready')
    setReveal(null)
    setScore(0)
    setRecord(isGame(next) ? best(next) : 0)
    show(titles[next])
    writeSetting('play', next)
  }
  function begin() {
    held.current.clear()
    film.current = []
    if (playing) {
      game.current = playing.make(Math.random)
      setScore(0)
      show(game.current.draw())
      setPhase('running')
      board.current?.focus()
      return
    }
    let next: Reveal
    if (mode === 'dice') next = rollDice(count, Math.random)
    else if (mode === 'coin') next = flipCoin(german, Math.random)
    else if (mode === 'oracle') next = askOracle(german, Math.random)
    else {
      if (!list.length) return
      next = drawName(list, Math.random)
    }
    setReveal(next)
    setPhase('running')
  }
  const press = (key: Key) => {
    held.current.add(key)
    if (phase === 'running') game.current?.press(key)
  }
  const release = (key: Key) => held.current.delete(key)

  // Games advance in fixed steps, so a slow frame does not change the rules.
  useEffect(() => {
    if (phase !== 'running' || !playing) return
    let token = 0
    let last = performance.now()
    let due = 0
    let shown = 0
    const tick = (now: number) => {
      const g = game.current!
      // A hidden window pauses the round.
      due += Math.min(now - last, 250)
      last = now
      let moved = false
      while (due >= g.pace() && !g.over) {
        due -= g.pace()
        g.step(held.current)
        moved = true
      }
      if (moved) {
        const frame = g.draw()
        show(frame)
        setScore(g.score)
        if (now - shown >= 120) {
          shown = now
          film.current.push(frame)
          if (film.current.length > STORED_FRAMES) film.current.shift()
        }
      }
      if (g.over) {
        setPhase('over')
        if (g.score > best(playing.id)) {
          writeSetting('best.' + playing.id, String(g.score))
          setRecord(g.score)
        }
        return
      }
      token = requestAnimationFrame(tick)
    }
    token = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(token)
  }, [phase, mode])
  // Flash the final picture, then show the points.
  useEffect(() => {
    if (phase !== 'over' || !playing || !game.current) return
    const last = game.current.draw()
    const result = words(String(game.current.score))
    let i = 0
    const id = setInterval(() => {
      show(i < 4 ? (i % 2 ? last : last.map(p => p ^ MASK)) : result)
      if (i++ >= 4) clearInterval(id)
    }, 160)
    return () => clearInterval(id)
  }, [phase])
  useEffect(() => {
    if (phase !== 'running' || !reveal) return
    const start = performance.now()
    const id = setInterval(() => {
      const { pixels, done } = revealAt(reveal, performance.now() - start)
      show(pixels)
      if (!done) return
      clearInterval(id)
      setPhase('over')
      if (mode === 'names' && without) {
        const rest = [...list]
        rest.splice(rest.indexOf(reveal.caption), 1)
        setNames(rest.join('\n'))
      }
    }, 25)
    return () => clearInterval(id)
  }, [reveal, phase])
  useEffect(() => void writeSetting('names', names), [names])
  useEffect(() => {
    const typing = (e: KeyboardEvent) => (e.target as HTMLElement).matches?.('input,textarea,select')
    const down = (e: KeyboardEvent) => {
      const key = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (!key || !playing || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return
      const button = (e.target as HTMLElement).closest?.('button')
      if (phase !== 'running') {
        if (e.key === ' ' && !e.repeat && !button) {
          e.preventDefault()
          begin()
        }
        return
      }
      e.preventDefault()
      if (!e.repeat) press(key)
    }
    const up = (e: KeyboardEvent) => {
      const key = keys[e.key.length === 1 ? e.key.toLowerCase() : e.key]
      if (key) release(key)
    }
    const drop = () => held.current.clear()
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', drop)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', drop)
    }
  })

  const direction = (dx: number, dy: number): Key =>
    Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up'
  const touch = {
    onPointerDown(e: PointerEvent) {
      if (!playing || phase !== 'running') return
      e.currentTarget.setPointerCapture(e.pointerId)
      swipe.current = { x: e.clientX, y: e.clientY }
      if (mode === 'jump') press('up')
    },
    onPointerMove(e: PointerEvent) {
      if (!swipe.current || mode === 'jump') return
      const dx = e.clientX - swipe.current.x
      const dy = e.clientY - swipe.current.y
      if (Math.hypot(dx, dy) < (mode === 'pong' ? 9 : 22)) return
      game.current?.press(direction(dx, dy))
      swipe.current = { x: e.clientX, y: e.clientY }
    },
    onPointerUp() {
      swipe.current = null
      held.current.clear()
    },
    onPointerCancel() {
      swipe.current = null
      held.current.clear()
    },
  }
  // A plain function: a component defined here would be replaced on every frame and lose the finger.
  const pad = (id: Key, icon: typeof ArrowUp) => (
    <Button
      key={id}
      icon={icon}
      className={'outline pad-' + id}
      label={'Move ' + id}
      onPointerDown={e => {
        e.currentTarget.setPointerCapture(e.pointerId)
        press(id)
      }}
      onPointerUp={() => release(id)}
      onPointerCancel={() => release(id)}
    />
  )
  function keep() {
    const frames = playing ? [...film.current] : reveal ? storedReveal(reveal, STORED_FRAMES) : []
    if (playing && frames.length % 2) frames.shift()
    if (!frames.length) return
    const name = playing
      ? playing.name + ' · ' + score
      : tools.find(t => t[0] === mode)![1] + ' · ' + reveal!.caption
    if (!ed.add(artMessage(frames, name.slice(0, 80)))) return
    close()
    notify('Kept as an animation')
  }
  const destination = target(b, pin)
  function link() {
    if (session.active) {
      notify('Stop the live display first. A badge can only show one of them.', true)
      return
    }
    if (connect && destination?.kind === 'ble') {
      setPin('')
      void mirror.start(destination)
      return
    }
    setConnect(true)
    if (b.kind !== 'ble' || !b.list.length) void b.scan('ble')
  }
  const status = playing
    ? 'Score ' + score + (record ? ' · Best ' + record : '')
    : phase === 'over' && reveal
      ? reveal.caption
      : phase === 'running'
        ? '…'
        : ''
  return (
    <Dialog wide title="Play" icon={Gamepad2} close={close} className="play-desk">
      <section>
        <div className={'reader-display' + (playing ? ' arcade' : '')} ref={board} tabIndex={-1} {...touch}>
          <Matrix pixels={pixels.length ? pixels : blank()} color={color} name={playing?.name ?? 'Result'} />
        </div>
        <div className="play-status">
          <output aria-live={playing ? 'off' : 'polite'}>{status}</output>
          <span>{playing?.hint}</span>
        </div>
        <div className="play-modes">
          {[arcade, tools].map((group, i) => (
            <div className="reader-modes" key={i}>
              {group.map(([id, text, icon]) => (
                <Button key={id} icon={icon} aria-pressed={mode === id} onClick={() => change(id)}>
                  {text}
                </Button>
              ))}
            </div>
          ))}
        </div>
        <div className="play-controls">
          {mode === 'snake' && (
            <div className="pad">
              {pad('up', ArrowUp)}
              {pad('left', ArrowLeft)}
              {pad('down', ArrowDown)}
              {pad('right', ArrowRight)}
            </div>
          )}
          {mode === 'pong' && (
            <div className="pad">
              {pad('up', ArrowUp)}
              {pad('down', ArrowDown)}
            </div>
          )}
          {mode === 'jump' && <div className="pad">{pad('up', ArrowUp)}</div>}
          {mode === 'dice' && (
            <Select
              label="Number of dice"
              value={count}
              options={[1, 2, 3].map(n => [n, n === 1 ? 'One die' : n + ' dice'] as const)}
              change={n => setCount(clamp(n, 1, 3))}
            />
          )}
          {(mode === 'coin' || mode === 'oracle') && (
            <Toggle
              label="Answer in German"
              active={german}
              change={() => {
                setGerman(!german)
                writeSetting('templates', german ? 'en' : 'de')
              }}
            />
          )}
          {mode === 'names' && (
            <>
              <label>
                Names, one per line
                <textarea
                  className="field"
                  rows={4}
                  maxLength={8000}
                  value={names}
                  placeholder={'Anna\nBen\nCem'}
                  onChange={e => setNames(e.target.value)}
                />
              </label>
              <Toggle label="Remove each drawn name" active={without} change={() => setWithout(!without)} />
            </>
          )}
        </div>
        {connect && mirror.state === 'off' && <DevicePicker b={b} pin={pin} setPin={setPin} only="ble" />}
        <p className="play-note">
          {mirror.state === 'on'
            ? 'Your badge shows the same picture. This only uses its RAM.'
            : 'Mirroring needs open firmware with live mode. Stock badges can store a round as an animation.'}
        </p>
        {mirror.error && (
          <p role="alert" className="warning">
            {mirror.error}
          </p>
        )}
      </section>
      <footer>
        {mirror.state === 'off' ? (
          <Button
            icon={Bluetooth}
            className="outline"
            disabled={connect && destination?.kind !== 'ble'}
            onClick={link}
          >
            {connect ? 'Start mirroring' : 'Mirror'}
          </Button>
        ) : (
          <Button icon={Square} className="outline" onClick={mirror.stop}>
            {mirror.state === 'on' ? 'Stop mirroring' : 'Connecting…'}
          </Button>
        )}
        <span className="spacer" />
        <Button icon={BookmarkPlus} className="outline" disabled={phase !== 'over'} onClick={keep}>
          Keep
        </Button>
        <Button
          icon={PlayIcon}
          className="primary"
          disabled={(phase === 'running' && !playing) || (mode === 'names' && !list.length)}
          onClick={begin}
        >
          {playing
            ? phase === 'ready'
              ? 'Start'
              : 'Restart'
            : { dice: 'Roll', coin: 'Flip', oracle: 'Ask', names: 'Draw' }[mode as Tool]}
        </Button>
      </footer>
    </Dialog>
  )
}
