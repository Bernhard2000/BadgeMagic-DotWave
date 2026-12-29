import { strict as assert } from 'node:assert'
import test from 'node:test'
import { newProject } from '../src/core/project'
import { cleanName, pack, parseLibrary, parseProject } from '../src/core/files'
import { blank } from '../src/core/matrix'
import { bytes64 } from '../src/core/host'

test('project import retains every frame, refreshes IDs and rejects invalid settings', () => {
  const project = newProject(true)
  project.library = [{id:'test',name:'test',frames:[blank()]}]
  const parsed = parseProject(JSON.parse(JSON.stringify(project)))
  assert.deepEqual(parsed.messages.map(x=>x.content),project.messages.map(x=>x.content))
  assert.notEqual(parsed.library[0].id,'test')
  for (const invalid of [{brightness:1},{version:2},{stride:11},{messages:[]},{library:[{}]}])
    assert.throws(()=>parseProject({...project,...invalid}))
  for (const frame of [[],blank(43),blank(44).fill(-1),blank().fill(2048),blank().fill(1.25)])
    assert.throws(()=>parseProject({...project,library:[{name:'bad',frames:[frame]}]}))
})
test('clipart packs round-trip and files get a safe basename', async () => {
  const clips = [{name:'★ Starlight',id:'a',frames:[blank(),blank().fill(7)]}]
  const restored = parseLibrary(JSON.parse(await pack(clips).text()))
  assert.deepEqual(restored[0].frames,clips[0].frames)
  assert.equal(cleanName('../../Tést!'),'Tést')
  assert.equal(cleanName('...'), 'dotwave')
})
test('native bridge encoding retains binary beyond single-argument limits', () => {
  const data = Uint8Array.from({length:190000},(_,i)=>i%256)
  assert.equal(bytes64(data), Buffer.from(data).toString('base64'))
})
