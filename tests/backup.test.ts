import { strict as assert } from 'node:assert'
import test from 'node:test'
import { essence, merge, newArt, parseBackup, type Art } from '../src/core/backup'
import { blank } from '../src/core/matrix'
import { newProject, type Clip } from '../src/core/project'

const clip = (name: string, n: number): Clip => ({ id: name, name, frames: [blank().fill(n)] })

test('art is added once, keeps its order and does not return after deletion', () => {
  const old: Art[] = [{ ...clip('gone', 3), group: '', date: 5, trashed: 6 }]
  const added = newArt(old, [clip('a', 1), clip('b', 2), clip('a again', 1), clip('c', 3)], 'Party', 100)
  assert.deepEqual(
    added.map(a => [a.name, a.group, a.date]),
    [
      ['a', 'Party', 100],
      ['b', 'Party', 99],
    ],
  )
  assert.notEqual(added[0].id, 'a')
})
test('a backup merges by age and never drops a document', () => {
  const project = newProject(true)
  const same = structuredClone(project)
  same.messages[0].id = 'other'
  assert.equal(essence(project), essence(same))
  const changed = { ...project, name: 'Changed' }
  const saved = (project: ReturnType<typeof newProject>, date: number) => ({
    id: 'x',
    name: '',
    date,
    project,
  })
  assert.equal(merge(undefined, saved(project, 1)), 'add')
  assert.equal(merge(saved(project, 1), saved(same, 9)), 'skip')
  assert.equal(merge(saved(project, 1), saved(changed, 9)), 'replace')
  assert.equal(merge(saved(project, 9), saved(changed, 1)), 'version')
})
test('backups are validated like any other file', () => {
  const good = {
    format: 'dotwave-backup',
    version: 1,
    date: 1,
    projects: [{ id: 'abc-1', date: 7, project: newProject(true) }],
    art: [{ ...clip('a', 1), group: 'Cats', date: 8 }],
    favorites: ['bee', 4],
  }
  const backup = parseBackup(JSON.parse(JSON.stringify(good)))
  assert.equal(backup.projects[0].name, 'My first badge')
  assert.deepEqual([backup.art[0].group, backup.art[0].date], ['Cats', 8])
  assert.deepEqual(backup.favorites, ['bee'])
  for (const bad of [
    { version: 2 },
    { projects: {} },
    { projects: [{ id: '../x', project: newProject() }] },
    { projects: [{ id: 'x', project: {} }] },
    { art: [{ name: 'x', frames: [[1]] }] },
  ])
    assert.throws(() => parseBackup({ ...good, ...bad }))
})
