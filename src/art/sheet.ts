import { columns } from './bitmap'
import type { Icon } from './icons'

export type Drawn = Icon & { emoji?: string; words: string }
/**
 * Read a sheet of drawings. "@Name" starts a category. "id|Name|emoji|search words"
 * starts an icon. A trailing "|m" marks a mirrored drawing: rows hold the left half
 * including the center column.
 */
export function sheet(text: string): Drawn[] {
  const result: Drawn[] = []
  let category = ''
  let head: string[] | undefined
  let rows: string[] = []
  const finish = () => {
    if (!head) return
    const [id, name, emoji, words, half] = head
    const full = half === 'm' ? rows.map(row => row + [...row].reverse().join('').slice(1)) : rows
    try {
      result.push({ id, name, category, emoji: emoji || undefined, words, pixels: columns(full) })
    } catch (e) {
      throw new Error(id + ': ' + (e instanceof Error ? e.message : e))
    }
    head = undefined
    rows = []
  }
  for (const line of text.split('\n').map(line => line.trim())) {
    if (!line) continue
    if (line[0] === '@' || line.includes('|')) finish()
    if (line[0] === '@') category = line.slice(1)
    else if (line.includes('|')) head = line.split('|')
    else rows.push(line)
  }
  finish()
  return result
}
