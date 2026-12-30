import { useState } from 'react'
import { CalendarClock, Clock3, PartyPopper, Play, RotateCcw } from 'lucide-react'
import { scenes } from '../art'
import { newYear, partyScenes, partyTarget, phrases, type Party } from '../core/show'
import type { LiveSettings } from '../core/onair'
import { Button, Select, Stepper, Toggle } from './common'
import './party.css'

const languages = [
  ['de', 'German'],
  ['en', 'English'],
  ['both', 'German and English'],
] as const

export function PartyPanel({
  settings,
  change,
  store,
}: {
  settings: LiveSettings
  change: (next: Partial<LiveSettings>) => void
  store: () => void
}) {
  const { party, rehearsal } = settings
  const [more, setMore] = useState(false)
  const set = (next: Partial<Party>) => change({ party: { ...party, ...next }, rehearsal: null })
  const target = partyTarget(party, new Date())
  const rehearse = (ms: number) => change({ rehearsal: Date.now() + ms })
  const usual = phrases(
    { ...party, before: '', after: '' },
    new Date(target ?? newYear(new Date())).getFullYear(),
  )
  const event = party.kind === 'event'
  return (
    <div className="party">
      <div className="party-kind">
        <Button icon={PartyPopper} aria-pressed={!event} onClick={() => set({ kind: 'newyear' })}>
          Midnight, 31 December
        </Button>
        <Button icon={CalendarClock} aria-pressed={event} onClick={() => set({ kind: 'event' })}>
          Other date
        </Button>
        <span className="spacer" />
        {rehearsal ? (
          <Button icon={RotateCcw} className="outline" onClick={() => change({ rehearsal: null })}>
            Back to real time
          </Button>
        ) : (
          <>
            <Button icon={Play} className="outline" onClick={() => rehearse(15_500)}>
              Rehearse midnight
            </Button>
            <Button className="outline" onClick={() => rehearse(65_500)}>
              Last minute
            </Button>
          </>
        )}
      </div>
      {event && (
        <div className="party-row">
          <label>
            Date and time
            <input
              type="datetime-local"
              className="field"
              value={party.date}
              onChange={e => set({ date: e.target.value })}
            />
          </label>
          <label>
            Text at zero
            <input
              className="field"
              value={party.title}
              maxLength={40}
              placeholder="Happy birthday!"
              onChange={e => set({ title: e.target.value })}
            />
          </label>
        </div>
      )}
      <div className="party-row">
        <label>
          Language
          <Select
            label="Show language"
            value={party.language}
            options={languages}
            change={language => set({ language })}
          />
        </label>
        <label>
          Countdown between breaks
          <Select
            label="Countdown between breaks"
            value={party.every}
            options={[10, 20, 30, 60, 120].map(n => [n, n + ' seconds'] as const)}
            change={every => set({ every })}
          />
        </label>
        <label>
          Keep celebrating
          <Select
            label="Keep celebrating"
            value={party.minutes}
            options={[15, 30, 60, 120, 240].map(n => [n, n < 60 ? n + ' minutes' : n / 60 + ' h'] as const)}
            change={minutes => set({ minutes })}
          />
        </label>
      </div>
      <div className="party-toggles">
        <Toggle
          label="Show the current time often"
          active={party.clock}
          change={() => set({ clock: !party.clock })}
        />
        {!event && (
          <Toggle
            label="World tour: name places reaching midnight"
            active={party.tour}
            change={() => set({ tour: !party.tour })}
          />
        )}
      </div>
      <fieldset>
        <legend>Animations in between</legend>
        <div className="party-scenes">
          {partyScenes.map(id => {
            const on = party.scenes.includes(id)
            return (
              <button
                key={id}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  set({ scenes: on ? party.scenes.filter(s => s !== id) : [...party.scenes, id] })
                }
              >
                {scenes.find(s => s.id === id)?.name}
              </button>
            )
          })}
        </div>
      </fieldset>
      <Button className="party-more" aria-expanded={more} onClick={() => setMore(!more)}>
        {more ? 'Hide own texts and timing' : 'Own texts and timing'}
      </Button>
      {more && (
        <>
          <div className="party-row texts">
            {(['before', 'after'] as const).map(key => (
              <label key={key}>
                {key === 'before' ? 'Texts before midnight' : 'Texts afterwards'}
                <textarea
                  className="field"
                  rows={3}
                  value={party[key]}
                  maxLength={1200}
                  placeholder={usual[key].join('\n') || 'One text per line'}
                  onChange={e => set({ [key]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <p className="party-hint">
            One text per line. {'{year}'} becomes the new year. Shortcuts such as :wine: insert clipart.
          </p>
          <div className="party-delay">
            <span>
              <Clock3 size={16} /> Show everything earlier, to make up for a Bluetooth delay
            </span>
            <Stepper
              label="lead in tenths of a second"
              value={party.offset}
              min={-20}
              max={20}
              onChange={offset => set({ offset })}
            />
          </div>
        </>
      )}
      <div className="party-stock">
        <div>
          <b>Stock badge without live mode?</b>
          <p>
            Create six stored messages instead. Send them over USB or Bluetooth, then press the badge button
            until the countdown starts. Do that at 23:59:50.
          </p>
        </div>
        <Button className="outline" onClick={store}>
          Create stored set
        </Button>
      </div>
    </div>
  )
}
