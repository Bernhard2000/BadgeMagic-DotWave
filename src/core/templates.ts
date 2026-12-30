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
    id: 'thanks',
    group: 'Meet',
    name: ['Thank you', 'Danke'],
    parts: [say('THANK YOU :pray:', 'VIELEN DANK :pray:'), show('hearts')],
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

/** Each greeting only comes with icons that suit it. */
const phrases: [...Words, icons: string][] = [
  ['HELLO!', 'HALLO!', 'smile hand star'],
  ['WELCOME', 'WILLKOMMEN', 'smile flower house'],
  ['GOOD MORNING', 'GUTEN MORGEN', 'sun coffee sunrise'],
  ['GOOD NIGHT', 'GUTE NACHT', 'moon owl star'],
  ['HAVE A NICE DAY', 'SCHÖNEN TAG!', 'sun flower clover'],
  ['THANK YOU', 'DANKE', 'heart flower smile'],
  ['GOOD LUCK', 'VIEL GLÜCK', 'clover ladybug horseshoe'],
  ['WELL DONE', 'GUT GEMACHT', 'trophy medal thumb'],
  ['CONGRATULATIONS', 'GRATULATION', 'trophy balloon gift'],
  ['CHEERS!', 'PROST!', 'clink beer wine'],
  ['PARTY TIME', 'PARTYZEIT', 'confetti balloon party-hat'],
  ['COFFEE BREAK', 'KAFFEEPAUSE', 'coffee croissant cookie'],
  ['ENJOY YOUR MEAL', 'GUTEN APPETIT', 'dine pizza burger'],
  ['HAVE A GOOD TRIP', 'GUTE REISE', 'plane train car'],
  ['SEE YOU SOON', 'BIS BALD', 'hand smile heart'],
  ['HAPPY WEEKEND', 'SCHÖNES WOCHENENDE', 'sun palm mountain'],
]
const parades = ['Animals', 'Celebrate', 'Food', 'Music', 'Nature', 'Sea', 'Sky', 'Sport', 'Transport']
/** A random badge message: a loop, a greeting with an icon, or an icon parade. */
export function surprise(german: boolean, random = Math.random): Message {
  const pick = <T>(list: readonly T[]) => list[Math.min(list.length - 1, Math.floor(random() * list.length))]
  const kind = random()
  if (kind < 0.25) {
    const scene = pick(scenes)
    return artMessage(scene.frames, scene.name)
  }
  const motion = { mode: pick([0, 0, 0, 1] as Mode[]), speed: pick([5, 6, 7]), border: random() < 0.2 }
  if (kind < 0.8) {
    const [en, de, suitable] = pick(phrases)
    return { ...textMessage((german ? de : en) + ' ' + token(pick(suitable.split(' ')))), ...motion }
  }
  const category = pick(parades)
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
