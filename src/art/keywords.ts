/** Search words for the first icon collection: German names, synonyms and occasions. */
const list = `
heart: herz liebe love
smile: lächeln glücklich happy
wink: zwinkern
cool: sonnenbrille
ghost: geist gespenst halloween
alien: außerirdischer ufo
robot: roboter android
skull: totenkopf schädel pirat
pepe: frog frosch meme
bee: bumblebee honeybee biene
cat: katze kater
paw: pfote tatze
fish: fisch
butterfly: schmetterling
flower: blume blüte
tree: baum
mountain: berg gipfel alpen
star: stern
sparkle: funkeln glitzer
bolt: blitz strom lightning
sun: sonne sommer
moon: mond nacht
planet: saturn weltraum
cloud: wolke
snow: schnee schneeflocke winter
bike: fahrrad rad
rocket: rakete weltraum
coffee: espresso cappuccino mug kaffee
cake: kuchen torte geburtstag
gift: geschenk
camera: kamera foto
music: musik note
pad: gamepad controller zocken
check: haken häkchen ja
cross: kreuz nein
warning: warnung achtung
right: rechts pfeil
left: links pfeil
wifi: wireless wlan network
peace: frieden
flag: flagge fahne
radioactive: radioactivity nuclear radiation hazard radioaktivität
badge: ausweis namensschild
chat: sprechblase nachricht
mic: mikrofon mikro
ticket: eintrittskarte
stage: bühne
people: leute menschen team
hand: hand stopp hallo
briefcase: aktentasche koffer arbeit
info: information auskunft
mail: brief post email
laptop: computer notebook
code: programmieren html
chip: prozessor cpu elektronik
usb: stick
battery: akku batterie
terminal: konsole shell linux
disk: diskette speichern save
phone: handy telefon smartphone
gear: zahnrad einstellungen settings
bug: käfer fehler
headphones: kopfhörer
guitar: gitarre
piano: klavier
vinyl: schallplatte platte dj
drum: trommel schlagzeug
speaker: lautsprecher
volume: lautstärke laut
eq: equalizer
play: abspielen wiedergabe
cassette: kassette tape
rider: radfahrer rennrad
run: laufen läufer rennen
football: fußball soccer
basket: basketball
trophy: pokal sieg gewinner
medal: medaille
barbell: hantel fitness gym
tennis: tennisball
swim: schwimmen
ski: skifahren skifahrer
car: auto
bus: autobus
train: zug bahn
plane: flugzeug fliegen
sail: segelboot segeln
scooter: roller tretroller
truck: lkw lastwagen
tram: straßenbahn bim
helicopter: hubschrauber
wheel: riesenrad prater
pin: ort standort marker
compass: kompass
globe: welt erde weltkugel
tent: zelt camping
luggage: koffer reise
castle: burg schloss
bridge: brücke
map: karte landkarte
beach: strand urlaub
film: kino movie
dog: hund
rabbit: hase kaninchen ostern
owl: eule
penguin: pinguin linux
duck: ente
turtle: schildkröte
dino: dinosaurier
whale: wal
fox: fuchs
snail: schnecke
chicken: hen rooster huhn
pizza: italien
burger: hamburger
fries: pommes
icecream: eis
apple: apfel
cherry: kirsche
beer: pint bier
wine: wein
donut: krapfen
dine: essen besteck restaurant
dice: würfel
sword: schwert
shield: schild schutz
gem: diamant edelstein
crown: krone könig königin
joystick: arcade
potion: trank zaubertrank
bonus: überraschung
maze: labyrinth
chess: schach
rain: regen
umbrella: regenschirm schirm
storm: gewitter sturm
wind: windig
mist: nebel
tornado: wirbelsturm
sunrise: sonnenaufgang
temperature: temperatur thermometer
drops: tropfen wasser
surf: welle surfen
fire: feuer flamme
balloon: luftballon party
confetti: konfetti party feiern
bell: glocke klingel
stocking: strumpf nikolaus weihnachten
snowman: schneemann winter
bat: fledermaus halloween
pumpkin: kürbis halloween
candle: kerze advent
rings: ringe hochzeit
up: hoch oben pfeil
down: runter unten pfeil
diagonal: schräg pfeil
enter: eingabe
refresh: neu laden aktualisieren
fast: vorspulen schnell
repeat: wiederholen
shuffle: zufall mischen
switch: tauschen
target: ziel darts
love: verliebt
broken: herzschmerz gebrochen
thumb: daumen hoch like super
wow: staunen
sad: traurig
rage: wütend sauer
sunglass: brille
hug: umarmung
idea: idee glühbirne licht
question: frage fragezeichen
clock: uhr zeit
house: haus zuhause
book: buch lesen
key: schlüssel
lock: schloss sicher
calendar: kalender termin
bed: bett schlafen
cart: einkaufswagen
shirt: t-shirt hemd
watch: armbanduhr
wrench: schraubenschlüssel werkzeug
hammer: werkzeug
scissors: schere
pencil: bleistift stift
brush: pinsel malen
palette: farbe kunst
ruler: lineal
bolt-nut: schraube mutter
magnet: anziehung
search: suche lupe
leaf: blatt
sprout: keimling pflanze
cactus: kaktus
mushroom: pilz
tulip: tulpe
clover: klee kleeblatt glück glücksbringer silvester
palm: palme urlaub
rose: blume liebe
wheat: weizen getreide
acorn: eichel herbst
`
export const keywords = new Map(
  list
    .trim()
    .split('\n')
    .map(line => {
      const [id, words] = line.split(': ')
      return [id, words] as [string, string]
    }),
)
