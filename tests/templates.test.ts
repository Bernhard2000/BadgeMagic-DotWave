import { strict as assert } from 'node:assert'
import test from 'node:test'
import { icons } from '../src/art'
import { compile } from '../src/core/project'
import { encode } from '../src/core/protocol'
import { build, surprise, templates } from '../src/core/templates'

test('every template renders without missing characters and fits a stock badge', () => {
  assert.ok(templates.length >= 24)
  assert.equal(new Set(templates.map(t => t.id)).size, templates.length)
  for (const template of templates)
    for (const german of [false, true]) {
      const messages = build(template, german, template.field ? 'ÄÖ 12' : '')
      const compiled = messages.map(m => compile(m, 48))
      for (const c of compiled) {
        assert.deepEqual(c.missing, [], template.id)
        assert.ok(c.frames.length <= 42 && c.slot.columns.length <= 2040, template.id)
      }
      assert.ok(
        encode(
          compiled.map(c => c.slot),
          100,
        ).length <= 8192,
        template.id,
      )
      if (template.field) assert.ok(JSON.stringify(messages).includes('ÄÖ 12'), template.id)
      assert.ok(!JSON.stringify(messages).includes('{text}'), template.id)
    }
})
test('surprises are always valid messages', () => {
  let seed = 1
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const seen = new Set<string>()
  const known = new Set(icons.map(icon => icon.id))
  for (let i = 0; i < 300; i++) {
    const message = surprise(i % 2 === 0, random)
    const c = compile(message, 48)
    assert.deepEqual(c.missing, [])
    assert.ok(encode([c.slot], 100).length <= 8192)
    if (message.content.kind === 'text')
      for (const [, id] of message.content.text.matchAll(/:([a-z0-9-]+):/g)) assert.ok(known.has(id), id)
    seen.add(message.name + JSON.stringify(message.content).slice(0, 90))
  }
  assert.ok(seen.size > 90)
  surprise(true, () => 1)
})
