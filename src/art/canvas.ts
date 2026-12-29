export interface Scene {
  id: string
  name: string
  frames: number[][]
}

export type Frame = number[]

export function scene(
  id: string,
  name: string,
  count: number,
  draw: (frame: Frame, t: number) => void,
): Scene {
  const frames = Array.from({ length: count }, (_, t) => {
    const frame = Array<number>(44).fill(0)
    draw(frame, t)
    return frame
  })
  return { id, name, frames }
}

// Sprites may slide off either edge. A dot leaves the scenery underneath intact.
export function put(frame: Frame, x: number, y: number) {
  if (x >= 0 && x < 44 && y >= 0 && y < 11) frame[x] |= 1 << y
}

export function stamp(frame: Frame, x: number, y: number, art: string) {
  for (const [dy, row] of art.split('/').entries()) {
    for (let dx = 0; dx < row.length; dx++) {
      if (row[dx] === '#') put(frame, x + dx, y + dy)
    }
  }
}

export function twinkle(frame: Frame, x: number, y: number, time: number) {
  const phase = time % 8
  if (phase === 0) stamp(frame, x - 1, y - 1, '.#./###/.#.')
  else if (phase < 6) put(frame, x, y)
}
