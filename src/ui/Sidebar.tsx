import { useEffect, useRef } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Ellipsis,
  Gamepad2,
  GripVertical,
  LayoutTemplate,
  PencilLine,
  Plus,
  QrCode,
  Radio,
  ScrollText,
  Trash2,
} from 'lucide-react'
import { label, uid } from '../core/project'
import { PROGRAM_LIMIT } from '../core/protocol'
import { Button, Menu, type Ask } from './common'
import { Matrix } from './Matrix'
import type { Editor } from './useEditor'

export function Memory({ size }: { size: number }) {
  const over = size > PROGRAM_LIMIT
  return (
    <div className={'memory' + (over ? ' over' : '')}>
      <div>
        <span>Badge memory</span>
        <span>{size >= 1024 ? (size / 1024).toFixed(1) + ' KB' : size + ' B'} / 8 KB</span>
      </div>
      <div className="meter">
        <i style={{ width: Math.min((size / PROGRAM_LIMIT) * 100, 100) + '%' }} />
      </div>
      {over && (
        <small>
          {(size - PROGRAM_LIMIT).toLocaleString()} bytes over. Send fewer messages or use Long text.
        </small>
      )}
    </div>
  )
}
export function Sidebar({
  ed,
  add,
  showQr,
  showReader,
  showLive,
  showTemplates,
  showPlay,
  ask,
  color,
  select,
}: {
  ed: Editor
  add: () => void
  showQr: () => void
  showReader: () => void
  showLive: () => void
  showTemplates: () => void
  showPlay: () => void
  ask: (a: Ask) => void
  color: string
  select: (i: number) => void
}) {
  const { project, active, compiled, size, edit, remove, move } = ed
  const messages = project.messages
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const rail = list.current,
      slot = rail?.children[active]
    if (!rail || !slot) return
    const child = slot.getBoundingClientRect(),
      box = rail.getBoundingClientRect()
    if (child.right > box.right) rail.scrollLeft += child.right - box.right + 10
    if (child.left < box.left) rail.scrollLeft -= box.left - child.left + 10
    if (child.bottom > box.bottom) rail.scrollTop += child.bottom - box.bottom + 10
    if (child.top < box.top) rail.scrollTop -= box.top - child.top + 10
  }, [active, messages[active].id])
  return (
    <aside className="sidebar">
      <div className="side-title">
        <h2>Messages</h2>
        <span className="slot-count">{messages.length} / 8</span>
      </div>
      <div className="slot-list" ref={list}>
        {messages.map((m, i) => (
          <div
            className={'slot' + (i === active ? ' active' : '')}
            key={m.id}
            draggable
            onDragStart={e => e.dataTransfer.setData('text/x-dotwave-slot', String(i))}
            onDragOver={e => {
              if (e.dataTransfer.types.includes('text/x-dotwave-slot')) e.preventDefault()
            }}
            onDrop={e => {
              const value = e.dataTransfer.getData('text/x-dotwave-slot')
              if (/^[0-7]$/.test(value) && Number(value) < messages.length) {
                e.preventDefault()
                move(Number(value), i)
              }
            }}
          >
            <button
              type="button"
              className="slot-main"
              aria-current={active === i}
              aria-label={'Message ' + (i + 1) + ' · ' + label(m)}
              onClick={() => select(i)}
            >
              <div className="slot-head">
                <GripVertical size={15} />
                <span className="slot-num">0{i + 1}</span>
                <b>{label(m)}</b>
              </div>
              <div className="slot-thumb">
                <Matrix name={label(m)} mini color={color} pixels={compiled[i].frames[0]} />
              </div>
            </button>
            <Menu
              label={'Options for message ' + (i + 1)}
              icon={Ellipsis}
              className="slot-menu"
              options={[
                {
                  text: 'Rename',
                  icon: PencilLine,
                  run: () =>
                    ask({
                      title: 'Rename message',
                      initial: label(m),
                      accept: 'Rename',
                      action: name => {
                        const list = [...messages]
                        list[i] = { ...m, name }
                        edit({ ...project, messages: list })
                      },
                    }),
                },
                {
                  text: 'Duplicate',
                  icon: Copy,
                  disabled: messages.length === 8,
                  run: () => ed.add({ ...m, id: uid(), name: (label(m) + ' copy').slice(0, 80) }),
                },
                { text: 'Move up', icon: ArrowUp, disabled: i === 0, run: () => move(i, i - 1) },
                {
                  text: 'Move down',
                  icon: ArrowDown,
                  disabled: i === messages.length - 1,
                  run: () => move(i, i + 1),
                },
                null,
                {
                  text: 'Remove',
                  icon: Trash2,
                  danger: true,
                  disabled: messages.length === 1,
                  run: () => remove(i),
                },
              ]}
            />
          </div>
        ))}
        <Button
          icon={Plus}
          className="add-slot"
          disabled={messages.length === 8}
          onClick={add}
          label="Add message"
        >
          <span>Add message</span>
        </Button>
      </div>
      <div className="side-actions">
        <Button
          icon={Plus}
          className="add-mobile"
          disabled={messages.length === 8}
          onClick={add}
          label="Add message"
        >
          Add <span>{messages.length}/8</span>
        </Button>
        <Button icon={LayoutTemplate} onClick={showTemplates}>
          Templates
        </Button>
        <Button icon={ScrollText} onClick={showReader}>
          Long text
        </Button>
        <Button icon={QrCode} label="QR codes" onClick={showQr}>
          <span>
            QR<span className="desktop"> codes</span>
          </span>
        </Button>
        <Button icon={Radio} label="Live display" onClick={showLive}>
          <span>Live</span>
        </Button>
        <Button icon={Gamepad2} onClick={showPlay}>
          Play
        </Button>
      </div>
      <Memory size={size} />
    </aside>
  )
}
