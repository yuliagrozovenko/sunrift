import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fresh, readSave, LEVELS } from '../src/campaign.js'
import { arena, step } from '../src/game.js'
import { restore, snapshot } from '../src/android/lifecycle.js'
import { storage } from '../src/android/platform.js'

test('Android: сохранение всех 500 арен через настоящий JSON, следующий такт и генератор', () => {
  for (let level = 1; level <= LEVELS; level++) {
    const before = arena(level)
    assert.equal(restore(before), false)
    for (let i = 0; i < level % 10; ++i) before.rng()
    const input = { assist: true, right: 1, turn: 0.1, pulse: true }
    for (let i = 0; i < 12; i++) step(before, input, 1 / 90)
    const raw = JSON.stringify({ ...fresh(), level, stars: Array(level - 1).fill(1), run: snapshot(before) })
    const after = arena(level)
    assert.ok(restore(after, readSave(raw).run), 'arena ' + level)
    assert.equal(after.rng(), before.rng())
    step(after, input, 1 / 90)
    step(before, input, 1 / 90)
    assert.deepEqual(snapshot(after), snapshot(before))
  }
})
test('Android: не возвращать вылазку, результат, другую арену, повреждённую или устаревшую запись', () => {
  const state = arena(2)
  restore(state)
  const run = snapshot(state)
  assert.equal(restore(arena(1), run), false)
  assert.equal(restore(arena(2), { ...run, v: 2 }), false)
  assert.equal(restore(arena(2), { ...run, body: run.body.slice(0, -1) }), false)
  const sortie = arena(2, 'aegis')
  assert.equal(restore(sortie, run), false)
  assert.equal(snapshot(sortie), null)
  state.result = { stars: 1 }
  assert.equal(snapshot(state), null)
})
test('Android: изолированные профили; не затирать старые или нераспознанные данные', (t) => {
  const db = new Map([
    ['sunrift_v1', 'browser'],
    ['sunrift_v1:browser:expedition', 'keep'],
  ])
  t.after(() => delete globalThis.localStorage)
  globalThis.localStorage = { getItem: (k) => db.get(k) ?? null, setItem: (k, v) => db.set(k, v) }
  const offline = { identity: 'rustore' }
  const demo = { identity: 'rustore-demo' }
  const first = storage(demo)
  first.state.credits = 500
  first.persist()
  assert.equal(storage(demo).state.credits, 500)
  assert.equal(storage(offline).state.credits, 0)
  db.set('sunrift_v1:rustore:expedition', 'broken')
  const corrupt = storage(offline)
  assert.ok(corrupt.blockedLocal)
  corrupt.persist()
  assert.equal(db.get('sunrift_v1:rustore:expedition'), 'broken')
  assert.equal(db.get('sunrift_v1'), 'browser')
  assert.equal(db.get('sunrift_v1:browser:expedition'), 'keep')
})
