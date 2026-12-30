import { scenes } from '../art'
import { blank, centered, HEIGHT, invert, MASK, translate, viewport, WIDTH, type Pixels } from './matrix'
import { artMessage, textMessage, uid, type Message, type Project } from './project'
import { defaults, textPixels, token, type Typesetting } from './text'

// The New Year show is a pure function of the wall clock. Any device can start
// late, skip frames or reconnect and still show the right second.
export type Party = {
  kind: 'newyear' | 'event'
  date: string
  title: string
  language: 'de' | 'en' | 'both'
  before: string
  after: string
  scenes: string[]
  every: number
  tour: boolean
  clock: boolean
  minutes: number
  offset: number
}
export type Face = { pixels: Pixels; caption: string }
export type Show = { target: number; start: number; end: number; grid: number; at: (ms: number) => Face }
type Part = { ms: number; draw: (t: number, now: number) => Face }

export const partyScenes = [
  'champagne',
  'cheers',
  'lucky-pig',
  'disco',
  'party-people',
  'sparkler',
  'rockets',
  'finale',
  'confetti-rain',
  'midnight',
  'dance',
  'skyline',
  'nap',
  'beats',
]
export const defaultParty = (language: string): Party => ({
  kind: 'newyear',
  date: '',
  title: '',
  language: language.toLowerCase().startsWith('de') ? 'de' : 'en',
  before: '',
  after: '',
  scenes: partyScenes.slice(0, 10),
  every: 20,
  tour: true,
  clock: true,
  minutes: 60,
  offset: 0,
})

const words = {
  de: {
    before: ['GUTEN RUTSCH! :clover:', 'WO IST DER SEKT? :wine:', 'BALD IST ES SOWEIT ...'],
    after: ['PROSIT NEUJAHR! :wine:', 'ALLES GUTE FÜR {year}! :clover:', 'FROHES NEUES JAHR {year}!'],
    left: 'NOCH',
    tour: 'JETZT {year} IN ',
  },
  en: {
    before: ['ALMOST THERE ... :clock:', 'WHERE IS THE BUBBLY? :wine:', 'GOODBYE {old}!'],
    after: ['HAPPY NEW YEAR! :wine:', 'ALL THE BEST FOR {year}! :clover:', 'HELLO {year}! :star:'],
    left: 'LEFT',
    tour: 'NOW {year} IN ',
  },
} as const

// Hours ahead of UTC at the turn of the year, including southern summer time.
export const zones: [number, string, string][] = [
  [14, 'KIRIBATI', 'KIRIBATI'],
  [13, 'NEUSEELAND · SAMOA', 'NEW ZEALAND · SAMOA'],
  [12, 'FIDSCHI', 'FIJI'],
  [11, 'SYDNEY · MELBOURNE', 'SYDNEY · MELBOURNE'],
  [10, 'BRISBANE', 'BRISBANE'],
  [9, 'TOKIO · SEOUL', 'TOKYO · SEOUL'],
  [8, 'PEKING · SINGAPUR · PERTH', 'BEIJING · SINGAPORE · PERTH'],
  [7, 'BANGKOK · JAKARTA', 'BANGKOK · JAKARTA'],
  [6, 'DHAKA', 'DHAKA'],
  [5.5, 'INDIEN · SRI LANKA', 'INDIA · SRI LANKA'],
  [5, 'PAKISTAN · USBEKISTAN', 'PAKISTAN · UZBEKISTAN'],
  [4, 'DUBAI · GEORGIEN', 'DUBAI · GEORGIA'],
  [3, 'ISTANBUL · NAIROBI', 'ISTANBUL · NAIROBI'],
  [2, 'ATHEN · HELSINKI · KAPSTADT', 'ATHENS · HELSINKI · CAPE TOWN'],
  [1, 'WIEN · BERLIN · ROM · PARIS', 'VIENNA · BERLIN · ROME · PARIS'],
  [0, 'LONDON · LISSABON', 'LONDON · LISBON'],
  [-1, 'KAP VERDE · AZOREN', 'CAPE VERDE · AZORES'],
  [-3, 'RIO · BUENOS AIRES', 'RIO · BUENOS AIRES'],
  [-4, 'HALIFAX · PUERTO RICO', 'HALIFAX · PUERTO RICO'],
  [-5, 'NEW YORK · TORONTO', 'NEW YORK · TORONTO'],
  [-6, 'CHICAGO · MEXIKO', 'CHICAGO · MEXICO CITY'],
  [-7, 'DENVER', 'DENVER'],
  [-8, 'LOS ANGELES · VANCOUVER', 'LOS ANGELES · VANCOUVER'],
  [-9, 'ALASKA', 'ALASKA'],
  [-10, 'HAWAII', 'HAWAII'],
]

const big = [
  '.#####./#######/##...##/##...##/##...##/##...##/##...##/##...##/##...##/#######/.#####.',
  '...##../..###../.####../...##../...##../...##../...##../...##../...##../.######/.######',
  '.#####./#######/##...##/.....##/....###/...###./..###../.###.../###..../#######/#######',
  '.#####./#######/##...##/.....##/..####./..####./.....##/.....##/##...##/#######/.#####.',
  '....##./...###./..####./.##.##./##..##./#######/#######/....##./....##./....##./....##.',
  '#######/#######/##...../##...../######./#######/.....##/.....##/##...##/#######/.#####.',
  '..####./.#####./##...../##...../######./#######/##...##/##...##/##...##/#######/.#####.',
  '#######/#######/.....##/....##./....##./...##../...##../..##.../..##.../.##..../.##....',
  '.#####./#######/##...##/##...##/.#####./.#####./##...##/##...##/##...##/#######/.#####.',
  '.#####./#######/##...##/##...##/#######/.######/.....##/.....##/....##./.#####./.####..',
].map(art => {
  const rows = art.split('/')
  return Array.from({ length: 7 }, (_, x) =>
    rows.reduce((n, row, y) => (row[x] === '#' ? n | (1 << y) : n), 0),
  )
})
/** Digits that fill all eleven rows. */
export function hugeDigits(value: number): Pixels {
  const strip = [...String(value)].flatMap((d, i) => (i ? [0, 0] : []).concat(big[Number(d)]))
  return centered(strip)
}

const two = (n: number) => String(n).padStart(2, '0')
const render = (text: string, font: Typesetting['font']) => textPixels(text, { ...defaults, font }).columns
const still = new Map<string, Pixels>()
function word(text: string, font: Typesetting['font'] = 'tall') {
  const key = font + text
  let pixels = still.get(key)
  if (!pixels) {
    if (still.size > 400) still.clear()
    still.set(key, (pixels = centered(render(text, font))))
  }
  return pixels
}

function burst(frame: Pixels, x: number, y: number, age: number, size: number) {
  if (age < 0 || age > size + 3) return
  const put = (px: number, py: number) => {
    if (px >= 0 && px < WIDTH && py >= 0 && py < HEIGHT) frame[px] |= 1 << py
  }
  const reach = Math.min(size, age + 1)
  for (let ray = 0; ray < 12; ray++) {
    if (age > size && (ray + Math.floor(age)) % 2) continue
    const angle = (Math.PI * ray) / 6
    const r = reach - (ray % 2)
    put(
      Math.round(x + 1.2 * r * Math.cos(angle)),
      Math.round(y + r * Math.sin(angle) + Math.max(0, age - size + 1)),
    )
  }
}
/** Repeatable, seeded by the time since midnight. */
export function fireworks(t: number, base = blank()): Pixels {
  const frame = blank()
  const beat = 420
  for (let i = Math.max(0, Math.floor(t / beat) - 4); i <= Math.floor(t / beat); i++) {
    const age = (t - i * beat) / 110
    const x = 3 + ((i * i * 11 + i * 17) % 38)
    const y = 2 + ((i * 5) % 5)
    if (age < 4) {
      const rise = Math.round(10 - ((10 - y) * age) / 4)
      frame[x] |= (3 << rise) & MASK
    } else burst(frame, x, y, age - 4, 3 + (i % 3))
  }
  // Keep a dark outline around anything in front of the sparks.
  return frame.map((p, x) => {
    const near = base[x] | (base[x - 1] ?? 0) | (base[x + 1] ?? 0)
    return (p & ~(near | (near << 1) | (near >> 1)) & MASK) | base[x]
  })
}

/** How long the countdown and the time of day stay before they swap. */
const COUNT_MS = 7000
const CLOCK_MS = 4000
/** A clock symbol with large digits. The colon blinks without moving them. */
function clockFace(hours: string, minutes: string, colon: boolean): Pixels {
  const key = 'clock' + hours + minutes + colon
  let pixels = still.get(key)
  if (!pixels) {
    const dots = render(':', 'bold')
    const strip = [
      ...render(token('clock'), 'bold'),
      0,
      0,
      ...render(hours, 'bold'),
      0,
      ...(colon ? dots : dots.map(() => 0)),
      0,
      ...render(minutes, 'bold'),
    ]
    still.set(key, (pixels = centered(strip)))
  }
  return pixels
}

// Whole multiples of the 50 ms grid below, so that every step lasts equally long.
const SCROLL = 50
function scrolling(text: string): Part {
  const strip = render(text, 'bold')
  const steps = strip.length + WIDTH
  return {
    ms: steps * SCROLL,
    draw: t => ({ pixels: viewport(strip, Math.min(steps, Math.floor(t / SCROLL)) - WIDTH), caption: text }),
  }
}
function animation(id: string, seconds: number): Part | undefined {
  const scene = scenes.find(s => s.id === id)
  if (!scene) return
  const rate = 100
  // Finish on a whole loop where that takes a sensible time.
  const loop = scene.frames.length * rate
  const ms = Math.max(1, Math.round((seconds * 1000) / loop)) * loop
  return {
    ms,
    draw: t => ({ pixels: scene.frames[Math.floor(t / rate) % scene.frames.length], caption: scene.name }),
  }
}
function pick(parts: Part[], t: number, now: number): Face {
  const total = parts.reduce((n, p) => n + p.ms, 0)
  let at = ((t % total) + total) % total
  for (const part of parts) {
    if (at < part.ms) return part.draw(at, now)
    at -= part.ms
  }
  return parts[0].draw(0, now)
}

/** The next local midnight on 1 January. Early on New Year's Day the party is still going. */
export function newYear(now: Date, minutes = 60) {
  const current = new Date(now.getFullYear(), 0, 1).getTime()
  if (now.getTime() < current + minutes * 60_000) return current
  return new Date(now.getFullYear() + 1, 0, 1).getTime()
}
export function partyTarget(party: Party, now: Date) {
  if (party.kind === 'newyear') return newYear(now, party.minutes)
  const date = new Date(party.date)
  return Number.isNaN(date.getTime()) ? null : date.getTime()
}
const lines = (text: string) =>
  text
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .slice(0, 12)
export function phrases(party: Party, year: number) {
  const languages = party.language === 'both' ? (['de', 'en'] as const) : ([party.language] as const)
  const fill = (text: string) => text.replaceAll('{year}', String(year)).replaceAll('{old}', String(year - 1))
  const list = (key: 'before' | 'after') => {
    const own = lines(party[key])
    if (own.length) return own.map(fill)
    if (party.kind === 'event') return []
    return languages.flatMap(id => words[id][key].map(fill))
  }
  return { before: list('before'), after: list('after') }
}

export function countdownText(left: number) {
  const s = Math.max(0, Math.ceil(left / 1000))
  const hours = Math.floor(s / 3600)
  const rest = two(Math.floor(s / 60) % 60) + ':' + two(s % 60)
  return hours ? two(hours) + ':' + rest : rest
}

export function createShow(
  party: Party,
  target: number,
  rehearsal = false,
  /** The date being celebrated. A rehearsal reaches it earlier and shows the time as it will be then. */
  real = target,
): Show {
  const year = new Date(real).getFullYear()
  const isYear = party.kind === 'newyear'
  const lead = words[party.language === 'en' ? 'en' : 'de']
  const { before, after } = phrases(party, year)
  const chosen = party.scenes.filter(id => scenes.some(s => s.id === id))
  const title = isYear ? String(year) : party.title.trim() || '★'
  const titleFont = render(title, 'bold').length <= WIDTH ? 'bold' : 'classic'

  // The symbol tells the time of day from the time that is left.
  const clock: Part = {
    ms: CLOCK_MS,
    draw(_, now) {
      const date = new Date(now - target + real)
      const caption = two(date.getHours()) + ':' + two(date.getMinutes())
      const pixels = clockFace(two(date.getHours()), two(date.getMinutes()), date.getSeconds() % 2 === 0)
      return { pixels, caption }
    },
  }
  const counter = (ms: number): Part => ({
    ms,
    draw(t, now) {
      const left = target - now
      const hours = left / 3_600_000
      if (t < 1200) return { pixels: word(lead.left, 'bold'), caption: lead.left }
      if (hours >= 100) {
        const days = Math.ceil(hours / 24)
        const caption = days + (party.language === 'en' ? ' DAYS' : ' TAGE')
        return { pixels: word(caption, 'classic'), caption }
      }
      const caption = countdownText(left)
      const pixels = word(caption, left < 3_600_000 ? 'bold' : 'tall')
      return { pixels, caption }
    },
  })

  // Pictures and phrases take turns between two countdown stretches.
  function mix(texts: string[], every: number, seconds: number): Part[] {
    // The current time returns within every countdown stretch, however long it is.
    const stretch: Part[] = []
    if (party.clock) {
      const turns = Math.max(1, Math.round((every * 1000) / (COUNT_MS + CLOCK_MS)))
      const count = Math.max(4000, (every * 1000) / turns - CLOCK_MS)
      for (let i = 0; i < turns; i++) stretch.push(counter(count), clock)
    } else stretch.push(counter(every * 1000))
    const art = chosen.map(id => animation(id, seconds)).filter(p => p !== undefined)
    const talk = texts.map(scrolling)
    const breaks: Part[] = []
    const rounds = Math.max(art.length, talk.length)
    for (let i = 0; i < rounds; i++) {
      if (art.length) breaks.push(art[i % art.length])
      if (talk.length) breaks.push(talk[i % talk.length])
    }
    if (!breaks.length) return stretch
    return breaks.flatMap(part => [...stretch, part])
  }
  const early = mix(before, party.every, 5)
  const late = mix(before, 24, 3)

  const greetings = after.map(scrolling)
  const titled: Part = {
    ms: 5000,
    draw: t => ({ pixels: fireworks(t, word(title, titleFont)), caption: title }),
  }
  const parties = ['finale', 'cheers', 'champagne', 'disco', 'rockets', 'party-people', 'confetti-rain']
    .filter(id => !chosen.length || chosen.includes(id))
    .map(id => animation(id, 5))
    .filter(p => p !== undefined)
  const joy: Part[] = [titled]
  for (let i = 0; i < Math.max(greetings.length, parties.length); i++) {
    if (greetings.length) joy.push(greetings[i % greetings.length])
    if (parties.length) joy.push(parties[i % parties.length])
    if (party.clock) joy.push(clock)
    if (i % 2) joy.push(titled)
  }

  // Only a genuine New Year follows midnight around the globe.
  const stops =
    isYear && party.tour && !rehearsal
      ? zones.map(([hours, de, en]) => {
          const at = Date.UTC(year, 0, 1) - hours * 3_600_000
          const names = party.language === 'en' ? en : de
          const part = scrolling(lead.tour.replace('{year}', String(year)) + names + '!')
          // Every place passes twice, with the local time in between.
          const parts = party.clock ? [part, clock, part] : [part, part]
          return { at, parts, until: at + parts.reduce((n, p) => n + p.ms, 0) }
        })
      : []
  const visit = (now: number) => {
    const stop = stops.find(s => now >= s.at && now < s.until)
    if (!stop || Math.abs(stop.at - target) < 1000) return
    if (target - now < 600_000 && target > now) return
    return pick(stop.parts, now - stop.at, now)
  }

  function finalSecond(left: number): Face {
    const n = Math.ceil(left / 1000)
    const k = 1 - (left - (n - 1) * 1000) / 1000
    const digits = hugeDigits(n)
    let pixels = digits
    const ring = Math.floor(k * 26)
    // The badge lights columns in pairs: 0 and 1, 2 and 3 and so on. A full pair beside an empty one
    // disturbs its radio, so all walls start on odd columns and light one column of each pair.
    if (n > 5) {
      // Two walls race from the number to the edges.
      const wall = 2 * Math.floor(k * 13) + 1
      pixels = digits.map((p, x) => {
        const d = Math.floor(Math.abs(x - 21.5))
        return d > 9 && (d === wall + 9 || d === wall + 8) ? MASK : p
      })
    } else if (n > 3) {
      const shift = 1 + 2 * Math.floor(k * 4)
      pixels = digits.map((p, x) => {
        const d = Math.floor(Math.abs(x - 21.5))
        return d > 5 ? ((x + shift) % 4 < 2 ? MASK : 0) & (d > 6 + ring ? 0 : MASK) : p
      })
    } else if (n === 3) {
      pixels = k < 0.5 ? invert(digits) : digits
    } else if (n === 2) {
      pixels = Math.floor(k * 6) % 2 ? digits : invert(digits)
    } else {
      const shake = [0, 1, 0, -1][Math.floor(k * 16) % 4]
      pixels = translate(digits, shake * 2, 0).map((p, x) => {
        const d = Math.floor(Math.abs(x - 21.5))
        return d > 21 - ring * 0.65 && d > 7 ? MASK : p
      })
    }
    return { pixels, caption: String(n) }
  }
  function arrival(t: number): Face {
    if (t < 700) return { pixels: Math.floor(t / 100) % 2 ? blank() : blank().fill(MASK), caption: title }
    if (isYear && t < 2600) {
      // The last digit rolls over like an old counter.
      const from = word(String(year - 1), 'bold')
      const to = word(String(year), 'bold')
      const dy = Math.round(Math.min(1, Math.max(0, (t - 1300) / 900)) * HEIGHT)
      const pixels = to.map((p, x) => (from[x] === p ? p : ((from[x] << dy) | (p >> (HEIGHT - dy))) & MASK))
      return { pixels, caption: String(dy < HEIGHT ? year - 1 : year) }
    }
    return { pixels: fireworks(t, word(title, titleFont)), caption: title }
  }

  const end = target + party.minutes * 60_000
  return {
    target,
    start: target - 400 * 86_400_000,
    end,
    grid: 50,
    at(ms) {
      const now = ms + party.offset * 100
      const left = target - now
      if (left > 0) {
        if (left <= 10_000) return finalSecond(left)
        if (left <= 60_000) {
          const n = Math.ceil(left / 1000)
          const bar = Math.ceil((left / 60_000) * WIDTH)
          const pixels = word(String(n), 'bold').map((p, x) => (p >> 1) | (x < bar ? 1024 : 0))
          return { pixels, caption: String(n) }
        }
        const away = visit(now)
        if (away) return away
        return left <= 600_000 ? pick(late, 60_000 - left, now) : pick(early, 600_000 - left, now)
      }
      const t = -left
      if (t < 14_000) return arrival(t)
      const away = visit(now)
      if (away) return away
      return pick(joy, t - 14_000, now)
    },
  }
}

/** A finished set for badges without a live service. The person starts the countdown at 23:59:50. */
export function storedParty(party: Party, target: number, stride: 44 | 48): Project {
  const show = createShow({ ...party, offset: 0 }, target, true)
  const year = new Date(target).getFullYear()
  const { before, after } = phrases(party, year)
  const at = (ms: number) => show.at(target + ms).pixels
  // Two frames per second is speed 3 on stock layouts and speed 5 when packed.
  const speed = stride === 48 ? 3 : 5
  const countdown = Array.from({ length: 20 }, (_, i) => at(-10_000 + i * 500 + 100))
  const party2 = Array.from({ length: 20 }, (_, i) =>
    i < 2 ? blank().fill(i ? 0 : MASK) : at(3000 + i * 530),
  )
  const animated = (frames: Pixels[], name: string, speed: number): Message => ({
    ...artMessage(frames, name),
    speed,
  })
  const picture = (id: string) => {
    const s = scenes.find(s => s.id === id)!
    return animated(s.frames, s.name, 7)
  }
  const say = (text: string, name: string): Message => ({
    ...textMessage(text),
    name,
    speed: 6,
    content: { kind: 'text', text, ...defaults, font: 'bold' },
  })
  const intro = before[0] || (party.title.trim() ? party.title.trim() : 'PARTY! ' + token('confetti'))
  return {
    format: 'dotwave',
    version: 1,
    name: party.kind === 'newyear' ? 'New Year ' + year : 'Countdown',
    brightness: 100,
    stride,
    messages: [
      say(intro, 'Before midnight'),
      picture('champagne'),
      animated([...countdown, ...party2], 'Countdown · start at 10 seconds', speed),
      animated(
        Array.from({ length: 16 }, (_, i) => at(4000 + i * 240)),
        'Fireworks',
        6,
      ),
      say(after.slice(0, 2).join('   ') || party.title.trim() || 'HURRA!', 'After midnight'),
      picture('cheers'),
    ].map(m => ({ ...m, id: uid() })),
    library: [],
  }
}
