import { glyph } from './fonts'
import type { Drawn } from './sheet'

/** Short words as lit signs with dark letters. */
export const banners: Drawn[] = (
  [
    ['ok', 'OK', '🆗', 'okay passt'],
    ['no', 'NO', '', 'nein nicht'],
    ['yes', 'YES', '', 'ja jawohl'],
    ['ja', 'JA', '', 'yes'],
    ['hi', 'HI', '', 'hallo servus'],
    ['bye', 'BYE', '', 'tschüss ciao'],
    ['lol', 'LOL', '', 'lachen haha'],
    ['hot', 'HOT', '', 'heiß'],
    ['vip', 'VIP', '', 'wichtig'],
    ['boo', 'BOO', '', 'buh halloween'],
    ['sos', 'SOS', '🆘', 'hilfe notruf help'],
    ['pro', 'PRO', '', 'profi'],
    ['hundred', '100', '💯', 'hundert volle punktzahl'],
    ['top', 'TOP', '', 'spitze super'],
  ] as const
).map(([id, text, emoji, words]) => {
  const letters = [...text].flatMap((char, i) => [...(i ? [0] : []), ...glyph(char, 'mini')!])
  // A band of 9 rows with the text cut out of it.
  const band = 0b01111111110
  const pixels = [0, ...letters, 0].map(column => band & ~column)
  const edge = 0b00111111100
  pixels[0] = pixels[pixels.length - 1] = edge
  return {
    id: 'sign-' + id,
    name: 'Sign ' + text,
    category: 'Banners',
    emoji: emoji || undefined,
    words,
    pixels,
  }
})
