import { put, scene, stamp, twinkle, type Frame } from './canvas'

// Loops for New Year's Eve and other parties. They double as the breaks in the live show.
function burst(frame: Frame, x: number, y: number, age: number, size = 5) {
  if (age < 0 || age > size + 3) return
  const radius = Math.min(size, age + 1)
  for (let ray = 0; ray < 12; ray++) {
    if (age > size && (ray + age) % 2) continue
    const angle = (Math.PI * ray) / 6
    const fall = Math.max(0, age - size + 1)
    const reach = radius - (ray % 2)
    put(frame, x + Math.round(1.2 * reach * Math.cos(angle)), y + Math.round(reach * Math.sin(angle)) + fall)
  }
  if (age < 2) stamp(frame, x - 1, y - 1, '.#./###/.#.')
}

const cork = scene('champagne', 'Pop the cork', 16, (frame, t) => {
  stamp(
    frame,
    0,
    3,
    '.#########......../##.......####..../#.#####.....#####/#.#####.....#####/##.......####..../.#########........',
  )
  if (t < 4) {
    const shake = t % 2
    stamp(frame, 17, 4 + shake, '###/###')
    return
  }
  const age = t - 4
  const x = 20 + age * 3
  const y = 4 - Math.round(3 * Math.sin((Math.min(age, 9) * Math.PI) / 9))
  if (x < 43) stamp(frame, x, y, age % 2 ? '.##/##.' : '##./.##')
  for (let i = 0; i < 90; i++) {
    const speed = 1.3 + ((i * 7) % 11) / 6
    const born = i % 12
    const life = age - born * 0.8
    if (life < 0) continue
    const dx = 18 + life * speed
    const spread = (((i * 13) % 11) - 5) * 0.2
    const dy = 5 + life * spread + life * life * 0.035
    if (dx < 43) put(frame, Math.round(dx), Math.round(dy))
  }
})

const toast = scene('cheers', 'Cheers', 12, (frame, t) => {
  const gap = [4, 3, 2, 1, 0, 0, 1, 2, 3, 4, 4, 4][t]
  const glass = '#######/#.....#/#######/#######/.#####./..###../...#.../...#.../.#####.'
  stamp(frame, 13 - gap, 2, glass)
  stamp(frame, 24 + gap, 2, glass)
  for (const [x, phase] of [
    [15, 0],
    [17, 3],
    [27, 2],
    [29, 5],
  ]) {
    const y = 3 - ((t + phase) % 6)
    if (y >= 0) put(frame, x + (x < 22 ? -gap : gap), y)
  }
  if (t >= 4 && t < 8) {
    const r = t - 3
    for (const [dx, dy] of [
      [0, -1],
      [-1, -1],
      [1, -1],
      [-1, 0],
      [1, 0],
    ])
      put(frame, 22 + dx * r, 4 + dy * r)
  }
  twinkle(frame, 4, 3, t)
  twinkle(frame, 39, 7, t + 3)
  twinkle(frame, 7, 8, t + 6)
  twinkle(frame, 37, 2, t + 5)
})

const finale = scene('finale', 'Grand finale', 16, (frame, t) => {
  for (const [x, y, start, size] of [
    [6, 4, 2, 4],
    [15, 5, 7, 5],
    [23, 4, 0, 5],
    [31, 5, 10, 5],
    [38, 4, 5, 4],
  ]) {
    const age = (t - start + 16) % 16
    if (age < 3) {
      const top = 10 - Math.round(((10 - y) * (age + 1)) / 3)
      put(frame, x, top)
      put(frame, x, top + 1)
      if (age % 2) put(frame, x - 1, top + 2)
    } else burst(frame, x, y, age - 3, size)
  }
})

const sparkler = scene('sparkler', 'Sparkler', 12, (frame, t) => {
  for (let x = 24; x < 44; x++) put(frame, x, 5 + Math.round((x - 24) / 5))
  const tip = 22
  for (let ray = 0; ray < 16; ray++) {
    const angle = (Math.PI * ray) / 8 + (t % 2) * 0.2
    const reach = 2 + ((ray * 5 + t * 3) % 7)
    for (let r = reach - 1; r <= reach; r++)
      put(frame, tip + Math.round(1.7 * r * Math.cos(angle)), 5 + Math.round(r * 0.9 * Math.sin(angle)))
  }
  stamp(frame, tip - 1, 4, '###/###/###')
  for (let i = 0; i < 4; i++) {
    const age = (t + i * 3) % 12
    put(frame, 8 + i * 6 - Math.round(age / 3), age)
  }
})

const disco = scene('disco', 'Disco ball', 12, (frame, t) => {
  put(frame, 21, 0)
  put(frame, 22, 0)
  const outline = [
    '..######..',
    '.########.',
    '##########',
    '##########',
    '##########',
    '##########',
    '.########.',
    '..######..',
  ]
  outline.forEach((row, y) => {
    for (let x = 0; x < 10; x++) {
      if (row[x] !== '#') continue
      const edge = x === 0 || x === 9 || row[x - 1] !== '#' || row[x + 1] !== '#' || y === 0 || y === 7
      if (edge || (x + Math.floor(t / 2) + (y % 2) * 2) % 4 !== 0) put(frame, 17 + x, 1 + y)
    }
  })
  // Reflections sweep around the room in opposite directions.
  for (let i = 0; i < 6; i++) {
    const y = [1, 4, 8, 2, 6, 9][i]
    const left = (i * 7 + t + 2) % 16
    const right = 28 + ((i * 5 + 24 - t) % 16)
    stamp(frame, left, y, '##')
    stamp(frame, right, (y + 3) % 11, '##')
  }
  if (t % 6 < 3) stamp(frame, 13, 5, '#.#')
  else stamp(frame, 28, 5, '#.#')
})

const tower = scene('midnight', 'Stroke of midnight', 12, (frame, t) => {
  stamp(
    frame,
    16,
    0,
    '.....#...../....###..../..#######../.#.......#./#.........#/#.........#/#.........#/#.........#/.#.......#./..#######../.#########.',
  )
  // Both hands meet at twelve on the last frames, then the bells ring.
  const hand = t < 6 ? 5 - t : 0
  const tip = [
    [21, 4],
    [20, 4],
    [19, 4],
    [18, 5],
    [18, 6],
    [18, 7],
  ][hand]
  const center = [21, 6]
  for (let i = 0; i <= 3; i++)
    put(
      frame,
      center[0] + Math.round(((tip[0] - center[0]) * i) / 3),
      center[1] + Math.round(((tip[1] - center[1]) * i) / 3),
    )
  put(frame, 21, 5)
  if (t >= 6) {
    const r = t - 5
    for (const s of [-1, 1]) {
      for (let ring = 0; ring < 2; ring++) {
        const d = r * 2 + ring * 4
        for (let y = -3; y <= 3; y++) put(frame, 21 + s * (6 + d - Math.round((y * y) / 5)), 5 + y)
      }
    }
  } else {
    twinkle(frame, 6, 3, t)
    twinkle(frame, 37, 4, t + 4)
    twinkle(frame, 10, 8, t + 6)
    twinkle(frame, 32, 8, t + 2)
  }
})

const pig = scene('lucky-pig', 'Lucky pig', 12, (frame, t) => {
  const x = 15 + [0, 0, 1, 1, 1, 0, 0, 0, -1, -1, -1, 0][t]
  const eyes = t === 5 || t === 6 ? '...........' : '...#...#...'
  const face =
    '.##.......##./#..#######..#/#.#.......#.#/.#' +
    eyes +
    '#./.#' +
    (t === 5 || t === 6 ? '..##...##..' : eyes) +
    '#./.#..#####..#./.#.#.#.#.#.#./.#.#.....#.#./.#..#####..#./..#.......#../...#######...'
  stamp(frame, x, 0, face)
  const clover = '.#.#./#####/.###./#####/.#.#./..#../.#...'
  const sway = t % 6 < 3 ? 0 : 1
  stamp(frame, 4, 1 + sway, clover)
  stamp(frame, 35, 2 - sway, clover)
  twinkle(frame, 1, 9, t)
  twinkle(frame, 11, 9, t + 4)
  twinkle(frame, 32, 9, t + 2)
  twinkle(frame, 42, 9, t + 6)
})

const confetti = scene('confetti-rain', 'Confetti rain', 12, (frame, t) => {
  for (let i = 0; i < 40; i++) {
    const x = (i * i * 7 + i * 3) % 44
    const y = ((i * i * 5 + i * 11) % 12) + t * (1 + (i % 2))
    const sway = Math.round(Math.sin(((t + i * 5) * Math.PI) / 6))
    put(frame, x + sway, y % 12)
    if (i % 3 === 0) put(frame, x + sway + 1, y % 12)
  }
})

const hats = scene('party-people', 'Party people', 8, (frame, t) => {
  for (let i = 0; i < 3; i++) {
    const beat = (t + i * 3) % 8
    const y = beat < 4 ? 0 : 1
    const x = 2 + i * 15 + (beat % 4 < 2 ? 0 : 1)
    stamp(frame, x + 2, y, '..#../.###./#####')
    stamp(
      frame,
      x,
      y + 3,
      i === 1
        ? '#########/#.......#/#.##.##.#/#.......#/#..###..#/.#..#..#./..#####..'
        : '#########/#.......#/#.#...#.#/#.......#/#.#####.#/.#.###.#./..#####..',
    )
  }
  for (let i = 0; i < 7; i++) put(frame, [0, 13, 14, 28, 29, 43, 0][i], (i * 4 + t * 2) % 16)
})

const rockets = scene('rockets', 'Rocket salvo', 16, (frame, t) => {
  for (const [x, start] of [
    [5, 0],
    [16, 5],
    [27, 2],
    [38, 8],
  ]) {
    const age = (t - start + 16) % 16
    if (age < 6) {
      const y = 9 - age * 2
      stamp(frame, x, y, '.#./###/###/#.#')
      for (let j = 0; j < 4; j++) put(frame, x + 1 + ((j + age) % 2 ? 0 : j % 3 ? 1 : -1), y + 5 + j)
    } else burst(frame, x + 1, 2, age - 6, 4)
  }
})

export const party = [cork, toast, finale, sparkler, disco, tower, pig, confetti, hats, rockets]
