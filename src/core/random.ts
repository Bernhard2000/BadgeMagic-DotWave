export type Random = () => number
/** A repeatable random source, for loops that must look the same every time. */
export function seeded(seed: number): Random {
  let state = (seed * 2654435761) >>> 0 || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    state >>>= 0
    return state / 4294967296
  }
}
export const pick = <T>(list: readonly T[], random: Random) =>
  list[Math.min(list.length - 1, Math.floor(random() * list.length))]
export function shuffle<T>(list: readonly T[], random: Random): T[] {
  const result = [...list]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}
