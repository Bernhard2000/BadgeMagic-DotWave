import { put, scene, stamp, twinkle, type Frame } from './canvas'

// Every loop repeats without a visible seam: motion only depends on t modulo the frame count.
const TAU = 2 * Math.PI
const wrap = (n: number, size: number) => ((n % size) + size) % size
/** A repeatable scatter of whole numbers. */
const noise = (i: number, size: number) => ((i * 7919 + i * i * 104729 + 13) >>> 3) % size
function line(frame: Frame, x0: number, y0: number, x1: number, y1: number) {
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))))
  for (let i = 0; i <= steps; i++)
    put(frame, Math.round(x0 + ((x1 - x0) * i) / steps), Math.round(y0 + ((y1 - y0) * i) / steps))
}
function erase(frame: Frame, x: number, y: number) {
  if (x >= 0 && x < 44) frame[x] &= ~(1 << y)
}

export const loops = [
  scene('fireplace', 'Fireplace', 12, (frame, t) => {
    for (let x = 8; x < 36; x++) {
      const middle = 1 - Math.abs(x - 21.5) / 17
      const flicker =
        Math.sin((TAU * t) / 12 + x * 0.9) +
        Math.sin((TAU * 2 * t) / 12 - x * 1.7) +
        Math.sin((TAU * 3 * t) / 12 + x)
      const height = Math.round(9 * middle * (0.72 + flicker * 0.13))
      for (let y = 0; y < height; y++) if (y > height - 3 || (x + y + t) % 3) put(frame, x, 8 - y)
    }
    stamp(frame, 6, 9, '################################/.##..##..##..##..##..##..##..##.')
    for (let i = 0; i < 4; i++) put(frame, 12 + i * 6 + (t % 2), wrap(3 - t + i * 3, 12))
  }),
  scene('winter', 'Silent snow', 12, (frame, t) => {
    stamp(frame, 3, 2, '...#.../..###../...#.../..###../.#####./..###../.#####./#######/...#...')
    stamp(frame, 33, 4, '..#../.###./..#../.###./#####/..#..')
    stamp(
      frame,
      17,
      3,
      '....##..../...####.../.########./##########/.#......#./.#.##.##../.#.##..#./.#.##..#.',
    )
    for (let i = 0; i < 15; i++) {
      const x = (i * 11 + 2) % 44
      put(frame, x + Math.round(Math.sin((TAU * (t + i)) / 12)), wrap(t + i * 5, 12))
    }
    for (let x = 0; x < 44; x++) put(frame, x, 10)
  }),
  scene('warp', 'Warp speed', 12, (frame, t) => {
    for (let i = 0; i < 26; i++) {
      const angle = (i * 2.399) % TAU
      const phase = wrap(t + noise(i, 12), 12) / 12
      const near = 2 + phase * phase * 26
      const far = near + 1 + phase * 6
      line(
        frame,
        21.5 + near * Math.cos(angle),
        5 + near * 0.5 * Math.sin(angle),
        21.5 + far * Math.cos(angle),
        5 + far * 0.5 * Math.sin(angle),
      )
    }
  }),
  scene('code-rain', 'Code rain', 16, (frame, t) => {
    for (let x = 0; x < 44; x += 2) {
      const head = wrap(t + noise(x + 1, 16), 16)
      const length = 4 + noise(x + 5, 4)
      for (let i = 0; i < length; i++) if (i < 2 || noise(x * 3 + head - i, 4)) put(frame, x, head - i)
    }
  }),
  scene('thunder', 'Thunderstorm', 12, (frame, t) => {
    const cloud = '...####....###...../.########.######.../####################/.##################.'
    stamp(frame, 1, 0, cloud)
    stamp(frame, 23, 0, cloud)
    for (let i = 0; i < 16; i++) {
      const y = 4 + wrap(t * 2 + i * 5, 8)
      put(frame, i * 3 - Math.floor(y / 4), y)
      put(frame, i * 3 - Math.floor(y / 4), y + 1)
    }
    if (t === 3 || t === 5) stamp(frame, 12, 4, '...##/..##./.####/...#./..#../.#...')
    if (t === 8 || t === 10) stamp(frame, 30, 4, '.##../..##./####./..#../...#./....#')
  }),
  scene('pulse-line', 'Heart monitor', 22, (frame, t) => {
    const beat = [5, 5, 5, 5, 4, 4, 5, 5, 6, 0, 10, 6, 5, 5, 4, 3, 4, 5, 5, 5, 5, 5]
    const head = t * 2
    let last = 5
    for (let x = 0; x < 44; x++) {
      const y = beat[x % 22]
      const age = wrap(head - x, 44)
      if (age < 34) line(frame, x, age === 33 ? y : last, x, y)
      last = y
    }
    stamp(frame, Math.min(head, 42), beat[head % 22] - 1, '##/##')
  }),
  scene('hearts', 'Rising hearts', 12, (frame, t) => {
    const small = '#.#/###/.#.'
    const large = '.#.#./#####/#####/.###./..#..'
    for (const [x, phase, art] of [
      [1, 0, large],
      [9, 7, small],
      [14, 4, large],
      [22, 10, small],
      [27, 1, large],
      [35, 6, small],
      [39, 9, large],
    ] as const)
      stamp(
        frame,
        x + Math.round(Math.sin((TAU * (t + phase)) / 12)),
        (11 - wrap(t + phase, 12) * 1.5 - 0.5) | 0,
        art,
      )
  }),
  scene('lava', 'Lava lamp', 16, (frame, t) => {
    const at = (TAU * t) / 16
    const blobs = [
      [8 + 3 * Math.sin(at), 5 + 4 * Math.cos(at), 9],
      [18 + 2 * Math.cos(at), 5 + 4 * Math.sin(at + 1), 7],
      [27 + 3 * Math.sin(at + 2), 5 + 4 * Math.cos(at + 3), 10],
      [37 + 2 * Math.cos(at + 1), 5 + 4 * Math.sin(at + 4), 7],
    ]
    for (let x = 0; x < 44; x++)
      for (let y = 0; y < 11; y++) {
        let sum = 0
        for (const [bx, by, size] of blobs) sum += size / ((x - bx) ** 2 + (y - by) ** 2 + 0.5)
        if (sum > 1) put(frame, x, y)
      }
  }),
  scene('rally', 'Table tennis', 20, (frame, t) => {
    const go = t < 10
    const step = go ? t : t - 10
    const x = go ? 4 + step * 4 : 40 - step * 4
    const arc = Math.round(2 - 5 * Math.abs(Math.sin((Math.PI * step) / 5)) + 5)
    stamp(frame, x - 1, Math.max(0, arc), '##/##')
    const reach = (hit: boolean) => (hit ? 1 : 0)
    stamp(frame, 1 + reach(step < 2 && go), 3, '##/##/##/##/#.')
    stamp(frame, 41 - reach(step < 2 && !go), 3, '##/##/##/##/.#')
    for (let i = 0; i < 44; i++) put(frame, i, 10)
    stamp(frame, 21, 7, '##/##/##')
  }),
  scene('sunset', 'Sailing home', 16, (frame, t) => {
    stamp(frame, 26, 0, '...#####.../..#######../.#########./.#########./###########/###########/###########')
    for (let y = 2; y < 7; y += 2) for (let x = 25; x < 38; x++) if ((x + y) % 5 === 0) erase(frame, x, y)
    const bob = [0, 0, 1, 1][Math.floor(t / 4)]
    const x = 6
    for (let i = 0; i < 12; i++) for (let y = 0; y < 8; y++) erase(frame, x + i, y)
    stamp(
      frame,
      x,
      bob,
      '.....#...../....##...../...###.#.../..####.##../.#####.###./.....#...../###########/.#########.',
    )
    for (let i = 0; i < 44; i++) {
      put(frame, i, 8 + Math.round(0.6 * Math.sin((TAU * (i + t)) / 8)))
      if (wrap(i - t, 8) < 4) put(frame, i, 10)
    }
  }),
  scene('haunted', 'Haunted night', 16, (frame, t) => {
    const glow = t % 8 < 6
    stamp(
      frame,
      15,
      1,
      glow
        ? '.....##......./..####.####.../.###########../##..#####..##./##..#####..##./#############./##.#.#.#.#.##./.##.......##../..#########...'
        : '.....##......./..####.####.../.###########../#############./#############./#############./#############./.###########../..#########...',
    )
    const wings = ['#.....#/##.#.##/.#####./..###..', '...#.../.#####./#######/#..#..#'][t % 2]
    stamp(frame, wrap(t * 3, 48) - 5, 1 + (t % 4 < 2 ? 0 : 1), wings)
    stamp(frame, 43 - wrap(t * 3 + 24, 48), 5 + (t % 4 < 2 ? 1 : 0), wings)
  }),
  scene('sleigh', 'Sleigh ride', 24, (frame, t) => {
    for (const [i, [x, y]] of [
      [3, 1],
      [13, 3],
      [24, 0],
      [33, 2],
      [41, 1],
    ].entries())
      twinkle(frame, x, y, t + i * 3)
    const x = t * 3 - 26
    const y = 3 + Math.round(1.4 * Math.sin((TAU * t) / 12))
    for (let deer = 0; deer < 2; deer++) {
      const leg = (t + deer) % 2
      stamp(
        frame,
        x + 11 + deer * 8,
        y,
        leg ? '....#.#/....##./#####../.####../#...#..' : '....#.#/....##./#####../.####../.#.#...',
      )
    }
    stamp(frame, x, y - 1, '..##...../..###..../#.####..#/#.#######/#########/.#######./#########')
    for (let i = 0; i < 44; i++) if ((i * 5) % 7 < 5) put(frame, i, 10)
  }),
  scene('campfire', 'Camp out', 12, (frame, t) => {
    stamp(
      frame,
      1,
      3,
      '......#....../.....###...../....##.##..../...##...##.../..##..#..##../.##..###..##./##...###...##',
    )
    const flame = [
      '..#../.##../.###./####./#####',
      '...#./..##./.###./.####/#####',
      '.#.../.##../####./.###./#####',
      '..#../..##./.####/.####/#####',
    ][t % 4]
    stamp(frame, 21, 4, flame)
    stamp(frame, 20, 9, '#.###.#/.#####.')
    for (let i = 0; i < 3; i++) put(frame, 23 + ((t + i) % 3) - 1, wrap(4 - t + i * 4, 12) - 8)
    stamp(frame, 36, 1, '..##./.##../.##../.###./..##.')
    twinkle(frame, 19, 1, t)
    twinkle(frame, 30, 2, t + 4)
    for (let i = 0; i < 44; i++) put(frame, i, 10)
  }),
  scene('cube', 'Spinning cube', 24, (frame, t) => {
    // The cube looks the same after a quarter turn.
    const turn = (Math.PI * t) / 48
    const corners = Array.from({ length: 8 }, (_, i) => {
      const [x, y, z] = [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1]
      const rx = x * Math.cos(turn) - z * Math.sin(turn)
      const rz = x * Math.sin(turn) + z * Math.cos(turn)
      const depth = 4.4 / (4.4 + rz)
      return [rx * 6.4 * depth, (y * 3.2 + rz * 0.9) * depth]
    })
    for (let a = 0; a < 8; a++)
      for (const bit of [1, 2, 4])
        if (!(a & bit)) {
          const [p, q] = [corners[a], corners[a | bit]]
          line(frame, 21.5 + p[0], 5 + p[1], 21.5 + q[0], 5 + q[1])
        }
    for (const [i, x] of [3, 9, 34, 40].entries()) twinkle(frame, x, 2 + ((i * 5) % 8), t + i * 3)
  }),
  scene('radar', 'Radar sweep', 16, (frame, t) => {
    const turn = (TAU * t) / 16
    for (let i = 0; i < 48; i++) {
      const angle = (TAU * i) / 48
      put(frame, Math.round(21.5 + 20 * Math.cos(angle)), Math.round(5 + 5 * Math.sin(angle)))
    }
    line(frame, 21.5, 5, 21.5 + 19 * Math.cos(turn), 5 + 4.6 * Math.sin(turn))
    for (const [x, y] of [
      [9, 4],
      [31, 2],
      [27, 8],
    ]) {
      const angle = Math.atan2((y - 5) / 5, (x - 21.5) / 20)
      const age = wrap(turn - angle, TAU) / TAU
      if (age < 0.55) stamp(frame, x, y, age < 0.2 ? '##/##' : '#')
    }
  }),
  scene('juggler', 'Juggler', 12, (frame, t) => {
    const up = t % 4 < 2
    stamp(
      frame,
      19,
      3,
      '..##../..##../......' +
        (up ? '/######/..##../..##../.#..#./.#..#.' : '/.####./#.##.#/..##../.#..#./.#..#.'),
    )
    for (let i = 0; i < 3; i++) {
      const phase = wrap(t + i * 4, 12) / 12
      const right = phase < 0.5
      const along = (phase * 2) % 1
      const x = right ? 15 + 12 * along : 27 - 12 * along
      const y = 6 - 6 * Math.sin(Math.PI * along)
      stamp(frame, Math.round(x), Math.round(y), '##/##')
    }
    for (let i = 0; i < 6; i++) {
      stamp(frame, i < 3 ? i * 5 : 30 + (i - 3) * 5, 8 - ((t + i) % 4 === 0 ? 1 : 0), '.#./###/###')
    }
  }),
]
