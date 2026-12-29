// The badge stores each column vertically, starting at its least significant bit.
export function columns(rows: string[], top = Math.floor((11 - rows.length) / 2)): number[] {
  const result = Array<number>(rows[0].length).fill(0)
  for (const [y, row] of rows.entries()) {
    if (row.length !== result.length || !/^[.#]+$/.test(row) || top + y > 10 || top < 0) {
      throw new Error(`Invalid pixel art at row ${y}: ${row} in ${rows.join('/')}`)
    }
    for (let x = 0; x < row.length; x++) {
      if (row[x] === '#') result[x] |= 1 << (top + y)
    }
  }
  return result
}
