import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, Dices, LayoutTemplate, Plus, Replace } from 'lucide-react'
import { compile, label, newProject, type Message, type Project } from '../core/project'
import { period, playback } from '../core/motion'
import { build, surprise, templates, type Template } from '../core/templates'
import { Button, Dialog, type Notify } from './common'
import { Matrix } from './Matrix'
import { readSetting, writeSetting, type Editor } from './useEditor'
import './templates.css'

const groups = [...new Set(templates.map(t => t.group))]

/** Plays every message of a set in turn. */
function Player({ messages, stride, color }: { messages: Message[]; stride: 44 | 48; color: string }) {
  const compiled = useMemo(() => messages.map(m => compile(m, stride)), [messages, stride])
  const [time, setTime] = useState(0)
  useEffect(() => {
    // Skip the empty screen before scrolling text comes in.
    const lead = compiled[0].slot.mode <= 1 ? 1200 : 0
    const start = performance.now() - lead
    setTime(lead)
    const id = setInterval(() => setTime(performance.now() - start), 40)
    return () => clearInterval(id)
  }, [compiled])
  const lengths = compiled.map(period)
  let ms = time % lengths.reduce((a, b) => a + b, 0)
  let index = 0
  while (ms >= lengths[index] && index < lengths.length - 1) ms -= lengths[index++]
  return <Matrix pixels={playback(compiled[index], ms)} color={color} name={label(messages[index])} />
}

export function Templates({
  ed,
  color,
  close,
  replace,
  notify,
}: {
  ed: Editor
  color: string
  close: () => void
  replace: (project: Project) => void
  notify: Notify
}) {
  const [german, setGerman] = useState(
    () => readSetting('templates', navigator.language.toLowerCase().startsWith('de') ? 'de' : 'en') === 'de',
  )
  const lang = german ? 1 : 0
  const [chosen, choose] = useState<Template | null>(null)
  const [value, setValue] = useState('')
  const [idea, setIdea] = useState<Message | null>(null)
  const covers = useMemo(
    () => new Map(templates.map(t => [t.id, compile(build(t, german)[0], 44).frames[0]])),
    [german],
  )
  const messages = useMemo(
    () => (chosen ? build(chosen, german, value) : idea ? [idea] : null),
    [chosen, idea, german, value],
  )
  const free = 8 - ed.project.messages.length
  const { stride, brightness, messages: current } = ed.project
  const back = () => {
    choose(null)
    setIdea(null)
  }
  function use(whole: boolean) {
    if (!messages) return
    if (whole)
      replace({
        ...newProject(),
        name: chosen?.name[lang] ?? label(messages[0]),
        stride,
        brightness,
        messages,
      })
    else ed.edit({ ...ed.project, messages: [...current, ...messages] }, '', current.length, 0)
    close()
    notify(whole ? 'New badge ready · Undo brings back your messages' : 'Added to your badge')
  }
  return (
    <Dialog wide title="Templates" icon={LayoutTemplate} close={close} className="templates">
      <section>
        <div className="template-bar">
          <div className="reader-modes">
            {(['English', 'Deutsch'] as const).map((name, i) => (
              <Button
                key={name}
                aria-pressed={lang === i}
                onClick={() => {
                  setGerman(!!i)
                  writeSetting('templates', i ? 'de' : 'en')
                }}
              >
                {name}
              </Button>
            ))}
          </div>
          <span className="spacer" />
          <Button
            icon={Dices}
            className="outline"
            onClick={() => {
              choose(null)
              setIdea(surprise(german))
            }}
          >
            {idea ? 'Another one' : 'Surprise me'}
          </Button>
        </div>
        {messages ? (
          <div className="template-detail">
            <div className="reader-display">
              <Player messages={messages} stride={stride} color={color} />
            </div>
            <h3>{chosen?.name[lang] ?? 'How about this?'}</h3>
            {chosen?.field && (
              <label>
                {chosen.field.label[lang]}
                <input
                  className="field"
                  autoFocus
                  maxLength={80}
                  value={value}
                  placeholder={chosen.field.value[lang]}
                  onChange={e => setValue(e.target.value)}
                />
              </label>
            )}
            <p>
              {messages.length === 1 ? 'One message' : messages.length + ' messages'}. Everything stays
              editable afterwards.
              {free < messages.length && ' Your badge has ' + (free || 'no') + ' free slots left.'}
            </p>
          </div>
        ) : (
          groups.map(group => (
            <div key={group} className="template-group">
              <h3>{group}</h3>
              <div>
                {templates
                  .filter(t => t.group === group)
                  .map(t => (
                    <button
                      type="button"
                      key={t.id}
                      onClick={() => {
                        setValue('')
                        choose(t)
                      }}
                    >
                      <Matrix mini pixels={covers.get(t.id)!} color={color} name="" />
                      <span>{t.name[lang]}</span>
                    </button>
                  ))}
              </div>
            </div>
          ))
        )}
      </section>
      {messages && (
        <footer>
          <Button icon={ArrowLeft} onClick={back}>
            Back
          </Button>
          <span className="spacer" />
          <Button icon={Replace} className="outline" onClick={() => use(true)}>
            New badge
          </Button>
          <Button
            icon={Plus}
            className="primary"
            disabled={free < messages.length}
            onClick={() => use(false)}
          >
            Add
          </Button>
        </footer>
      )}
    </Dialog>
  )
}
