import { icons, scenes } from '../art'
import { artMessage, textMessage, type Message } from './project'
import type { Mode } from './protocol'
import { token } from './text'

type Words = [en: string, de: string]
type Part = { text: Words; mode?: Mode; blink?: boolean; border?: boolean } | { scene: string }
export type Template = {
  id: string
  group: 'Meet' | 'Party' | 'Seasons' | 'Work' | 'Out and about'
  name: Words
  /** `{text}` in a message is replaced by what the person types. */
  field?: { label: Words; value: Words }
  parts: Part[]
}
const say = (en: string, de = en, more: { mode?: Mode; blink?: boolean; border?: boolean } = {}): Part => ({
  text: [en, de],
  ...more,
})
const show = (scene: string): Part => ({ scene })
const still = { mode: 4 as Mode }

export const templates: Template[] = [
  {
    id: 'name',
    group: 'Meet',
    name: ['Name tag', 'Namensschild'],
    field: { label: ['Your name', 'Dein Name'], value: ['ALEX', 'ALEX'] },
    parts: [say('HI, I’M {text} :smile:', 'HALLO, ICH BIN {text} :smile:'), say('{text}', '{text}', still)],
  },
  {
    id: 'ask',
    group: 'Meet',
    name: ['Ask me about', 'Frag mich'],
    field: { label: ['Topic', 'Thema'], value: ['LINUX', 'LINUX'] },
    parts: [say('ASK ME ABOUT {text} :chat:', 'FRAG MICH ÜBER {text} :chat:')],
  },
  {
    id: 'call',
    group: 'Meet',
    name: ['Call me', 'Ruf mich an'],
    field: { label: ['Number', 'Nummer'], value: ['0123 456', '0123 456'] },
    parts: [say(':phone: CALL ME: {text}', ':phone: RUF AN: {text}')],
  },
  {
    id: 'thanks',
    group: 'Meet',
    name: ['Thank you', 'Danke'],
    parts: [say('THANK YOU :pray:', 'VIELEN DANK :pray:'), show('hearts')],
  },
  {
    id: 'hug',
    group: 'Meet',
    name: ['Free hugs', 'Gratis Umarmung'],
    parts: [say(':hug: FREE HUGS :hug:', ':hug: GRATIS UMARMUNGEN :hug:')],
  },
  {
    id: 'birthday',
    group: 'Party',
    name: ['Birthday', 'Geburtstag'],
    field: { label: ['Name', 'Name'], value: ['MAX', 'MAX'] },
    parts: [say('HAPPY BIRTHDAY {text}! :cake:', 'ALLES GUTE, {text}! :cake:'), show('confetti-rain')],
  },
  {
    id: 'new-year',
    group: 'Party',
    name: ['New Year', 'Silvester'],
    parts: [say('HAPPY NEW YEAR! :clink:', 'PROSIT NEUJAHR! :clink:'), show('finale'), show('champagne')],
  },
  {
    id: 'party',
    group: 'Party',
    name: ['Party mode', 'Partymodus'],
    parts: [
      show('disco'),
      say('PARTY MODE ON :party-face:', 'PARTYMODUS AN :party-face:', { border: true }),
      show('party-people'),
    ],
  },
  {
    id: 'round',
    group: 'Party',
    name: ['Next round', 'Nächste Runde'],
    parts: [say(':beer: NEXT ROUND IS ON ME', ':beer: DIE NÄCHSTE RUNDE GEHT AUF MICH'), show('cheers')],
  },
  {
    id: 'wedding',
    group: 'Party',
    name: ['Wedding', 'Hochzeit'],
    field: { label: ['The couple', 'Das Paar'], value: ['ANNA & TOM', 'ANNA & TOM'] },
    parts: [
      say(':rings: {text} :rings:'),
      say('JUST MARRIED :heart:', 'FRISCH VERHEIRATET :heart:'),
      show('hearts'),
    ],
  },
  {
    id: 'concert',
    group: 'Party',
    name: ['Encore', 'Zugabe'],
    parts: [say('ENCORE! :rock-on:', 'ZUGABE! :rock-on:', { blink: true }), show('beats')],
  },
  {
    id: 'dj',
    group: 'Party',
    name: ['DJ booth', 'DJ-Pult'],
    parts: [say(':vinyl: NO REQUESTS', ':vinyl: KEINE WÜNSCHE'), show('beats')],
  },
  {
    id: 'christmas',
    group: 'Seasons',
    name: ['Christmas', 'Weihnachten'],
    parts: [
      say(':christmas-tree: MERRY CHRISTMAS', ':christmas-tree: FROHE WEIHNACHTEN'),
      show('sleigh'),
      show('winter'),
    ],
  },
  {
    id: 'halloween',
    group: 'Seasons',
    name: ['Halloween', 'Halloween'],
    parts: [say(':pumpkin: TRICK OR TREAT', ':pumpkin: SÜSSES ODER SAURES'), show('haunted')],
  },
  {
    id: 'easter',
    group: 'Seasons',
    name: ['Easter', 'Ostern'],
    parts: [say(':rabbit: HAPPY EASTER :easter-egg:', ':rabbit: FROHE OSTERN :easter-egg:')],
  },
  {
    id: 'valentine',
    group: 'Seasons',
    name: ['Valentine', 'Valentinstag'],
    parts: [say('BE MINE :love:', 'ICH LIEBE DICH :love:'), show('hearts')],
  },
  {
    id: 'oktoberfest',
    group: 'Seasons',
    name: ['Oktoberfest', 'Wiesn'],
    parts: [say(':pretzel: O’ZAPFT IS! :beer:'), show('cheers')],
  },
  {
    id: 'ski',
    group: 'Seasons',
    name: ['Après-ski', 'Après-Ski'],
    parts: [say(':ski: APRÈS-SKI!'), show('chalet')],
  },
  {
    id: 'air',
    group: 'Work',
    name: ['On air', 'Auf Sendung'],
    parts: [say(':mic: ON AIR', ':mic: ON AIR', { border: true })],
  },
  {
    id: 'busy',
    group: 'Work',
    name: ['Do not disturb', 'Nicht stören'],
    parts: [
      say(':no-entry: IN A MEETING', ':no-entry: IM MEETING'),
      say('BACK SOON :clock:', 'BIN GLEICH ZURÜCK :clock:'),
    ],
  },
  {
    id: 'open',
    group: 'Work',
    name: ['Open for you', 'Geöffnet'],
    parts: [show('open'), say('COME IN! :coffee:', 'KOMM HEREIN! :coffee:')],
  },
  {
    id: 'sale',
    group: 'Work',
    name: ['Sale', 'Aktion'],
    field: { label: ['Discount', 'Rabatt'], value: ['20 %', '20 %'] },
    parts: [say(':shopping-bag: SALE −{text}', ':shopping-bag: AKTION −{text}', { border: true })],
  },
  {
    id: 'wifi',
    group: 'Work',
    name: ['Guest Wi-Fi', 'Gäste-WLAN'],
    field: { label: ['Password', 'Passwort'], value: ['guest1234', 'gast1234'] },
    parts: [say(':wifi: PASSWORD: {text}', ':wifi: PASSWORT: {text}')],
  },
  {
    id: 'hacker',
    group: 'Work',
    name: ['Hacker', 'Hacker'],
    parts: [show('code-rain'), say(':terminal: THERE IS NO PLACE LIKE 127.0.0.1')],
  },
  {
    id: 'sleep',
    group: 'Work',
    name: ['404 sleep', '404 Schlaf'],
    parts: [say(':not-found: SLEEP NOT FOUND', ':not-found: SCHLAF NICHT GEFUNDEN'), show('nap')],
  },
  {
    id: 'weekend',
    group: 'Work',
    name: ['Loading weekend', 'Wochenende lädt'],
    parts: [say(':loading: LOADING WEEKEND …', ':loading: WOCHENENDE WIRD GELADEN …')],
  },
  {
    id: 'team',
    group: 'Out and about',
    name: ['Go team', 'Auf geht’s'],
    field: { label: ['Team', 'Team'], value: ['TEAM', 'ÖSTERREICH'] },
    parts: [say(':football: GO {text}!', ':football: AUF GEHT’S, {text}!')],
  },
  {
    id: 'here',
    group: 'Out and about',
    name: ['We are here', 'Wir sind hier'],
    parts: [say(':up: WE ARE HERE :up:', ':up: WIR SIND HIER :up:', { blink: true })],
  },
  {
    id: 'bike',
    group: 'Out and about',
    name: ['Bike light', 'Radlicht'],
    parts: [show('ride'), say('KEEP 1.5 M :bike:', '1,5 M ABSTAND :bike:')],
  },
  {
    id: 'queue',
    group: 'Out and about',
    name: ['Queue here', 'Hier anstellen'],
    parts: [say('QUEUE STARTS HERE :right:', 'HIER ANSTELLEN :right:', { mode: 1 })],
  },
  {
    id: 'gym',
    group: 'Out and about',
    name: ['One more rep', 'Einer geht noch'],
    parts: [say(':muscle: ONE MORE REP', ':muscle: EINER GEHT NOCH')],
  },
  {
    id: 'coffee',
    group: 'Out and about',
    name: ['Coffee first', 'Erst Kaffee'],
    parts: [say(':coffee: BUT FIRST, COFFEE', ':coffee: ERST MAL KAFFEE'), show('cafe')],
  },
]

export function build(template: Template, german: boolean, value = ''): Message[] {
  const lang = german ? 1 : 0
  const fill = value.trim() || template.field?.value[lang] || ''
  return template.parts.map(part => {
    if ('scene' in part) {
      const scene = scenes.find(item => item.id === part.scene)!
      return artMessage(scene.frames, scene.name)
    }
    const { text, mode = 0, blink = false, border = false } = part
    const message = textMessage(text[lang].replaceAll('{text}', fill))
    return { ...message, mode, blink, border }
  })
}

const phrases: Words[] = [
  ['BEEP BOOP', 'PIEP PIEP'],
  ['I PAUSED MY GAME FOR THIS', 'DAFÜR HAB ICH MEIN SPIEL PAUSIERT'],
  ['POWERED BY SNACKS', 'LÄUFT MIT SNACKS'],
  ['PLEASE PET', 'BITTE STREICHELN'],
  ['100 % HUMAN. PROBABLY.', '100 % MENSCH. VERMUTLICH.'],
  ['LOADING PERSONALITY …', 'PERSÖNLICHKEIT LÄDT …'],
  ['WARNING: CONTAINS JOKES', 'ACHTUNG: ENTHÄLT WITZE'],
  ['THIS IS MY SERIOUS FACE', 'DAS IST MEIN ERNSTES GESICHT'],
  ['TODAY’S MOOD:', 'HEUTIGE STIMMUNG:'],
  ['FOLLOW ME, I’M LOST TOO', 'FOLGE MIR, ICH BIN AUCH VERLOREN'],
  ['CERTIFIED LEGEND', 'ZERTIFIZIERTE LEGENDE'],
  ['SEND PIZZA', 'SCHICK PIZZA'],
  ['OUT OF OFFICE. FOREVER.', 'NICHT IM BÜRO. NIE WIEDER.'],
  ['SECRET AGENT', 'GEHEIMAGENT'],
  ['HOLD MY DRINK', 'HALT MAL MEIN GETRÄNK'],
  ['NOTHING TO SEE HERE', 'HIER GIBT’S NICHTS ZU SEHEN'],
]
/** A random badge message: a loop, a phrase with an icon, or an icon parade. */
export function surprise(german: boolean, random = Math.random): Message {
  const pick = <T>(list: readonly T[]) => list[Math.min(list.length - 1, Math.floor(random() * list.length))]
  const kind = random()
  if (kind < 0.25) {
    const scene = pick(scenes)
    return artMessage(scene.frames, scene.name)
  }
  const motion = { mode: pick([0, 0, 0, 1] as Mode[]), speed: pick([5, 6, 7]), border: random() < 0.2 }
  if (kind < 0.8) {
    const phrase = pick(phrases)[german ? 1 : 0]
    return { ...textMessage(phrase + ' ' + token(pick(icons).id)), ...motion }
  }
  const category = pick([...new Set(icons.map(icon => icon.category))])
  const parade = icons.filter(icon => icon.category === category).sort(() => random() - 0.5)
  return {
    ...textMessage(
      parade
        .slice(0, 9)
        .map(icon => token(icon.id))
        .join(' '),
    ),
    ...motion,
    name: category,
  }
}
