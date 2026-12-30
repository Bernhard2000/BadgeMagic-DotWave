import { blank, clamp, HEIGHT, WIDTH, type Pixels } from './matrix'
import type { Random } from './random'

export type Key = 'up' | 'down' | 'left' | 'right'
export interface Game {
  score: number
  over: boolean
  /** Milliseconds until the next step. Games get faster. */
  pace(): number
  press(key: Key): void
  step(held: ReadonlySet<Key>): void
  draw(): Pixels
}
const lit = (frame: Pixels, x: number, y: number) => {
  if (x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT) frame[x] |= 1 << y
}
const directions = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] } as const

/** Walls wrap around, because eleven rows are too few for a fair border. */
export class Snake implements Game {
  score = 0
  over = false
  body = [0, 1, 2, 3].map(i => ({ x: 14 - i, y: 5 }))
  food = { x: 28, y: 5 }
  private heading: Key = 'right'
  private turns: Key[] = []
  private age = 0
  constructor(private random: Random) {}
  pace = () => Math.max(70, 150 - this.score * 3)
  press(key: Key) {
    const before = this.turns.at(-1) ?? this.heading
    const [ax, ay] = directions[before]
    const [bx, by] = directions[key]
    // Ignore the same and the opposite direction. Remember one turn ahead.
    if ((ax && bx) || (ay && by) || this.turns.length > 1) return
    this.turns.push(key)
  }
  step() {
    if (this.over) return
    this.age++
    this.heading = this.turns.shift() ?? this.heading
    const [dx, dy] = directions[this.heading]
    const head = {
      x: (this.body[0].x + dx + WIDTH) % WIDTH,
      y: (this.body[0].y + dy + HEIGHT) % HEIGHT,
    }
    const eats = head.x === this.food.x && head.y === this.food.y
    if (!eats) this.body.pop()
    if (this.body.some(p => p.x === head.x && p.y === head.y)) {
      this.over = true
      return
    }
    this.body.unshift(head)
    if (!eats) return
    this.score++
    const free: { x: number; y: number }[] = []
    for (let x = 0; x < WIDTH; x++)
      for (let y = 0; y < HEIGHT; y++) if (!this.body.some(p => p.x === x && p.y === y)) free.push({ x, y })
    if (!free.length) this.over = true
    else this.food = free[Math.floor(this.random() * free.length) % free.length]
  }
  draw() {
    const frame = blank()
    for (const { x, y } of this.body) lit(frame, x, y)
    if (this.age % 4 < 3) lit(frame, this.food.x, this.food.y)
    return frame
  }
}

/** You are on the left. Every return scores one point and passing the other side five. */
export class Pong implements Game {
  score = 0
  over = false
  lives = 3
  left = 4
  right = 4
  ball = { x: 21, y: 5, dx: -0.8, dy: 0.3 }
  private wait = 12
  private rally = 0
  constructor(private random: Random) {}
  pace = () => 50
  press(key: Key) {
    if (key === 'up') this.left = Math.max(0, this.left - 1)
    if (key === 'down') this.left = Math.min(HEIGHT - 3, this.left + 1)
  }
  private serve(toPlayer: boolean) {
    this.rally = 0
    this.wait = 14
    this.ball = {
      x: 21,
      y: 2 + this.random() * 6,
      dx: toPlayer ? -0.8 : 0.8,
      dy: (this.random() - 0.5) * 0.8,
    }
  }
  step(held: ReadonlySet<Key>) {
    if (this.over) return
    if (held.has('up')) this.press('up')
    if (held.has('down')) this.press('down')
    if (this.wait-- > 0) return
    const { ball } = this
    ball.x += ball.dx
    ball.y += ball.dy
    if (ball.y < 0 || ball.y > HEIGHT - 1) {
      ball.dy *= -1
      ball.y = clamp(ball.y, 0, HEIGHT - 1)
    }
    // The other side follows the ball, but not perfectly.
    if (ball.dx > 0 && this.random() < 0.38) {
      const aim = Math.round(ball.y - 1)
      this.right = clamp(this.right + Math.sign(aim - this.right), 0, HEIGHT - 3)
    }
    const hit = (paddle: number) => {
      if (ball.y < paddle - 0.8 || ball.y > paddle + 2.8) return false
      this.rally++
      const speed = Math.min(1.7, 0.8 + this.rally * 0.05)
      ball.dx = -Math.sign(ball.dx) * speed
      ball.dy = clamp((ball.y - paddle - 1) * 0.35 + (this.random() - 0.5) * 0.3, -0.8, 0.8)
      return true
    }
    if (ball.dx < 0 && ball.x <= 1.5) {
      if (hit(this.left)) {
        ball.x = 2
        this.score++
      } else if (ball.x < 0) {
        this.lives--
        if (this.lives) this.serve(false)
        else this.over = true
      }
    } else if (ball.dx > 0 && ball.x >= WIDTH - 2.5) {
      if (hit(this.right)) ball.x = WIDTH - 3
      else if (ball.x > WIDTH - 1) {
        this.score += 5
        this.serve(true)
      }
    }
  }
  draw() {
    const frame = blank()
    for (let i = 0; i < 3; i++) {
      lit(frame, 0, this.left + i)
      lit(frame, WIDTH - 1, this.right + i)
    }
    for (let y = 0; y < HEIGHT; y += 3) lit(frame, 21, y)
    lit(frame, Math.round(this.ball.x), Math.round(this.ball.y))
    // Remaining balls while waiting for the serve.
    if (this.wait > 0) for (let i = 0; i < this.lives; i++) lit(frame, 3 + i * 2, 0)
    return frame
  }
}

const runners = ['.##/.##/##./.##/#.#', '.##/.##/###/.##/.#.', '.##/.##/##./###/#..']
const obstacles = ['#.#/###/.#.', '.#./##./.##/.#.', '##/##', '#..#/####/.##.']
export class Jump implements Game {
  score = 0
  over = false
  height = 0
  private speed = 0
  private time = 0
  private distance = 0
  private next = 34
  obstacles: { x: number; rows: string[] }[] = []
  constructor(private random: Random) {}
  pace = () => Math.max(32, 62 - this.score * 0.25)
  press(key: Key) {
    if (key === 'down') this.speed = Math.min(this.speed, -0.9)
    else if (this.height === 0) this.speed = 1.42
  }
  step(held: ReadonlySet<Key>) {
    if (this.over) return
    this.time++
    if (this.height > 0 || this.speed > 0) {
      this.height = Math.max(0, this.height + this.speed)
      // Holding the key makes the jump a little longer.
      this.speed -= held.has('up') && this.speed > 0 ? 0.15 : 0.21
      if (!this.height) this.speed = 0
    }
    for (const o of this.obstacles) o.x--
    if (this.obstacles[0]?.x < -5) this.obstacles.shift()
    if (--this.next <= 0) {
      this.obstacles.push({
        x: WIDTH,
        rows: obstacles[Math.floor(this.random() * obstacles.length) % obstacles.length].split('/'),
      })
      this.next = 21 + Math.floor(this.random() * 24)
    }
    if (++this.distance % 10 === 0) this.score++
    const [runner, scene] = [blank(), blank()]
    this.runner(runner)
    this.scenery(scene)
    if (runner.some((n, x) => n & scene[x])) this.over = true
  }
  private runner(frame: Pixels) {
    const pose = this.height > 0 ? 2 : Math.floor(this.time / 3) % 2
    const bottom = 9 - Math.round(this.height)
    runners[pose].split('/').forEach((row, dy) => {
      for (let dx = 0; dx < row.length; dx++) if (row[dx] === '#') lit(frame, 5 + dx, bottom - 4 + dy)
    })
  }
  private scenery(frame: Pixels) {
    for (const { x, rows } of this.obstacles)
      rows.forEach((row, dy) => {
        for (let dx = 0; dx < row.length; dx++) if (row[dx] === '#') lit(frame, x + dx, 10 - rows.length + dy)
      })
  }
  draw() {
    const frame = blank()
    this.runner(frame)
    this.scenery(frame)
    for (let x = 0; x < WIDTH; x++) if ((x + this.distance) % 9) lit(frame, x, 10)
    return frame
  }
}
export const games = [
  {
    id: 'snake',
    name: 'Snake',
    hint: 'Swipe or use the arrow keys',
    make: (r: Random): Game => new Snake(r),
  },
  { id: 'pong', name: 'Pong', hint: 'Hold up or down', make: (r: Random): Game => new Pong(r) },
  { id: 'jump', name: 'Jump', hint: 'Tap or press Space', make: (r: Random): Game => new Jump(r) },
] as const
export type GameId = (typeof games)[number]['id']
