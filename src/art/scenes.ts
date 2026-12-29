export interface Scene {
  id: string
  name: string
  frames: number[][]
}

type Frame = number[]

function scene(id: string, name: string, count: number, draw: (frame: Frame, t: number) => void): Scene {
  const frames = Array.from({ length: count }, (_, t) => {
    const frame = Array<number>(44).fill(0)
    draw(frame, t)
    return frame
  })
  return { id, name, frames }
}

// Sprites may slide off either edge. A dot leaves the scenery underneath intact.
function put(frame: Frame, x: number, y: number) {
  if (x >= 0 && x < 44 && y >= 0 && y < 11) frame[x] |= 1 << y
}

function stamp(frame: Frame, x: number, y: number, art: string) {
  for (const [dy, row] of art.split('/').entries()) {
    for (let dx = 0; dx < row.length; dx++) {
      if (row[dx] === '#') put(frame, x + dx, y + dy)
    }
  }
}

function twinkle(frame: Frame, x: number, y: number, time: number) {
  const phase = time % 8
  if (phase === 0) stamp(frame, x - 1, y - 1, '.#./###/.#.')
  else if (phase < 6) put(frame, x, y)
}

const skyline = scene('skyline', 'Midnight skyline', 8, (frame, t) => {
  stamp(frame, 29, 0, '..###/.##/##/##...#/.####')
  twinkle(frame, 3, 1, t)
  twinkle(frame, 12, 3, t + 5)
  twinkle(frame, 22, 1, t + 3)
  twinkle(frame, 26, 4, t + 7)
  twinkle(frame, 37, 1, t + 1)
  twinkle(frame, 42, 3, t + 4)
  // Separate rooflines and dark windows leave a readable silhouette on a single-colour display.
  stamp(frame, 0, 7, '####/#.##/####/####')
  stamp(frame, 5, 4, '.###/####/#.##/####/##.#/####/####')
  stamp(frame, 10, 8, '####/#.##/####')
  stamp(frame, 15, 2, '..#/..#/.###/#####/#.#.#/#####/#.#.#/#####/#####')
  stamp(frame, 21, 6, '####/##.#/####/##.#/####')
  stamp(frame, 26, 9, '###/###')
  stamp(frame, 30, 7, '####/#.##/##.#/####')
  stamp(frame, 35, 4, '####/##.#/####/#.##/####/##.#/####')
  stamp(frame, 40, 6, '..##/####/#.##/####/####')
  if (t % 4 < 2) put(frame, 17, 0)
  if (t < 4) put(frame, 6, 6)
  if ((t + 3) % 8 < 4) put(frame, 37, 9)
})

const wave = scene('wave', 'Crossing waves', 12, (frame, t) => {
  for (let x = 0; x < 44; x++) {
    const phase = Math.PI * (x - 2 * t) / 12
    const a = Math.round(4 * Math.sin(phase))
    const b = Math.round(3 * Math.cos(phase + Math.PI / 3))
    put(frame, x, 4 + a)
    put(frame, x, 5 + a)
    put(frame, x, 5 + b)
  }
})

const orbit = scene('orbit', 'Escape velocity', 12, (frame, t) => {
  for (const [x, y] of [[3, 8], [11, 1], [16, 10], [26, 0], [32, 9], [38, 2], [45, 6]]) {
    const px = (x + 48 - 2 * t) % 48
    if (px > 8 && px < 40 && y > 1 && y < 9) continue
    put(frame, px, y)
    if (y === 2 || y === 8) put(frame, px + 1, y)
  }
  const y = [1, 1, 0, 0, 0, 1, 1, 1, 2, 2, 2, 1][t]
  stamp(frame, 15, y, '##/####/.############/..#######..####/..#######..######/..#############/.############/####/##')
  stamp(frame, 8, y + 3, ['...####/#####.#/...####', '....###/.#####./....###', '..#####/..####./..#####'][t % 3])
  stamp(frame, 34, 3, '..###/.##/##/##...#/.####')
})

const reef = scene('reef', 'Bubble reef', 12, (frame, t) => {
  for (const [x, y] of [[1, 5], [4, 8], [20, 7], [23, 9], [39, 8], [42, 4]]) {
    for (let h = y; h <= 10; h++) {
      const sway = Math.round(Math.sin((h + t) * Math.PI / 6))
      put(frame, x + sway, h)
      if (h === 10) put(frame, x, h)
    }
  }
  const rise = [0, 0, -1, -1, -1, 0, 0, 0, 1, 1, 1, 0][t]
  const fin = Math.floor(t / 3) % 2
  stamp(frame, 6, 3 + rise, fin
    ? '....####/#..######/#######.##/#..######/....####'
    : '.#..####/.#.######/..#####.##/.#.######/.#..####')
  stamp(frame, 27, 4 - rise, fin
    ? '..####..#/.######.#/##.#####/.######.#/..####..#'
    : '..####/.######..#/##.#######/.######..#/..####')
  for (const [x, delay] of [[17, 0], [19, 6], [25, 4], [23, 10]]) {
    const height = 7 - (t + delay) % 12
    if (height <= 5 && height >= 0) put(frame, x, height)
  }
  stamp(frame, 0, 10, '###.##...##.....##.#####.##....###...##.####')
})

const pulse = scene('pulse', 'Heartbeat', 12, (frame, t) => {
  const beat = [1, 2, 1, 0, 1, 1, 0, 0, 0, 0, 0, 0][t]
  const hearts = [
    '.##.##./#######/#######/.#####./..###../...#...',
    '.###.###./#########/#########/#########/.#######./..#####../...###.../....#....',
    '.####.####./###########/###########/###########/###########/.#########./..#######../...#####.../....###..../.....#.....',
  ]
  stamp(frame, 18 - beat, 2 - beat, hearts[beat])
  const trace = [5, 5, 4, 5, 5, 6, 4, 0, 5, 10, 7, 5, 4, 5, 5, 5]
  for (const start of [0, 28]) {
    let last = 5
    for (let x = 0; x < trace.length; x++) {
      const y = 5 + Math.round((trace[x] - 5) * (beat + 2) / 4)
      put(frame, x + start, y)
      for (let j = Math.min(last, y) + 1; j < Math.max(last, y); j++) put(frame, x + start, j)
      last = y
    }
    const cursor = (t + (start ? 6 : 0)) % 12 + 2
    put(frame, start + cursor, trace[cursor] + 1)
  }
})

const dance = scene('dance', 'Visitors', 8, (frame, t) => {
  for (const [x, delay] of [[2, 0], [17, 4], [32, 0]]) {
    const step = (t + delay) % 8
    const y = [0, 0, 1, 2, 2, 2, 1, 0][step]
    stamp(frame, x, y, '..#.....#/...#...#/..#######/.#########')
    stamp(frame, x, y + 4, step === 6 ? '###########' : '###..#..###')
    stamp(frame, x, y + 5, '###########/..##...##/...#####')
    stamp(frame, x, y + 8, step < 4 ? '.###...##' : '..##...###')
    stamp(frame, x, y + (step < 4 ? 2 : 6), '#.........#/#.........#')
  }
  twinkle(frame, 15, 2, t)
  twinkle(frame, 30, 8, t + 4)
})

const road = scene('road', 'Night drive', 12, (frame, t) => {
  const hills = [4, 3, 2, 3, 4, 3, 2, 1, 0, 1, 2, 3]
  for (let x = 0; x < 44; x++) {
    const y = hills[(x + t) % hills.length]
    if (x < 11 || x > 32 || y < 2) put(frame, x, y)
    if ((x + 2 * t) % 8 < 4) put(frame, x, 10)
  }
  stamp(frame, 11, 3, '.....########/....##..#...##/..###...#....##/###################/##.....#####.....##/##.....#####.....##')
  const tire = t % 2 ? '###/#.#/##.' : '###/#.#/.##'
  stamp(frame, 14, 7, tire)
  stamp(frame, 24, 7, tire)
  stamp(frame, 6 - (t % 3), 7, t % 2 ? '.##' : '#.##')
  stamp(frame, 31, 6, '.###/#####')
})

const bloom = scene('bloom', 'Fireworks', 12, (frame, t) => {
  for (const [x, y, offset] of [[7, 4, 5], [21, 5, 1], [36, 4, 8]]) {
    const stage = (t + offset) % 12
    if (stage < 3) {
      stamp(frame, x, 9 - stage * 2, '#/#')
      continue
    }
    if (stage === 3) stamp(frame, x - 1, y - 1, '###/###/###')
    const radius = Math.min(6, stage - 2)
    for (let ray = 0; ray < 12; ray++) {
      if (stage > 8 && (ray + stage) % 2 === 0) continue
      const angle = Math.PI * ray / 6
      const length = radius - (ray % 2)
      const fall = Math.max(0, stage - 7)
      const dx = Math.round(length * Math.cos(angle))
      const dy = Math.round(length * Math.sin(angle))
      put(frame, x + dx, y + dy + fall)
      if (stage < 7 && ray % 2 === 0) {
        put(frame, x + dx - Math.sign(dx), y + dy - Math.sign(dy))
      }
    }
  }
})

export const scenes = [skyline, wave, orbit, reef, pulse, dance, road, bloom]
