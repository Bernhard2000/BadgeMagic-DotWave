import { strict as assert } from 'node:assert'
import test from 'node:test'
import { newProject } from '../src/core/project'
import { cleanName, pack, parseLibrary, parseProject } from '../src/core/files'
import { blank } from '../src/core/matrix'
import { bytes64 } from '../src/core/host'

test('project import retains every frame, refreshes IDs and rejects invalid settings', () => {
  const project = newProject(true)
  project.library = [{ id: 'test', name: 'test', frames: [blank()] }]
  const parsed = parseProject(JSON.parse(JSON.stringify(project)))
  assert.deepEqual(
    parsed.messages.map(x => x.content),
    project.messages.map(x => x.content),
  )
  assert.notEqual(parsed.library[0].id, 'test')
  for (const invalid of [
    { brightness: 1 },
    { version: 2 },
    { stride: 11 },
    { messages: [] },
    { library: [{}] },
  ])
    assert.throws(() => parseProject({ ...project, ...invalid }))
  for (const frame of [[], blank(43), blank(44).fill(-1), blank().fill(2048), blank().fill(1.25)])
    assert.throws(() => parseProject({ ...project, library: [{ name: 'bad', frames: [frame] }] }))
})
test('clipart packs round-trip and files get a safe basename', async () => {
  const clips = [{ name: '★ Starlight', id: 'a', frames: [blank(), blank().fill(7)] }]
  const restored = parseLibrary(JSON.parse(await pack(clips).text()))
  assert.deepEqual(restored[0].frames, clips[0].frames)
  assert.equal(cleanName('../../Tést!'), 'Tést')
  assert.equal(cleanName('...'), 'dotwave')
})
test('native bridge encoding retains binary beyond single-argument limits', () => {
  const data = Uint8Array.from({ length: 190000 }, (_, i) => i % 256)
  assert.equal(bytes64(data), Buffer.from(data).toString('base64'))
})

test('custom inline artwork survives reload without the original library entry', async () => {
  const { attachStamp, textPixels, defaults, paginate } = await import('../src/core/text')
  const a = attachStamp(undefined, 'Käfer', [0, 0, 1, 123, 0])
  assert.equal(a.id, 'my-kafer')
  const b = attachStamp(a.stamps, 'Käfer', [0, 4, 0])
  assert.equal(b.id, 'my-kafer-2')
  assert.equal(attachStamp(b.stamps, 'Käfer', [4]).id, b.id)
  assert.throws(() => attachStamp({}, 'Empty', blank()), /lit pixel/)
  const p = newProject()
  p.messages[0].content = { ...defaults, kind: 'text', text: ':my-kafer: :my-kafer-2:', stamps: b.stamps }
  const parsed = parseProject(JSON.parse(JSON.stringify(p))).messages[0].content
  if (parsed.kind !== 'text') throw new Error('Expected editable text')
  assert.deepEqual(textPixels(parsed.text, parsed).columns, [1, 123, 0, 0, 0, 0, 0, 4])
  assert.equal(paginate(parsed.text, parsed).width, 8)
  for (const stamps of [
    { untrusted: [123] },
    { 'my-bad': [] },
    { 'my-bad': [2048] },
    { 'my-wide': blank(45) },
  ]) {
    assert.throws(() =>
      parseProject({ ...p, messages: [{ ...p.messages[0], content: { ...parsed, stamps } }] }),
    )
  }
})
