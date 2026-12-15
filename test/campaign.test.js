import test from 'node:test'
import assert from 'node:assert/strict'
import { fresh, readSave, win, LEVELS, LEGACY_LEVELS, chapter, chapters } from '../src/campaign.js'

test('progress is sequential and rewards only improvements plus first milestone wins', () => {
  const s = fresh()
  assert.equal(readSave({ ...s, level: 2 }), null)
  assert.equal(readSave('not a save'), null)
  for (let level = 1; level <= LEVELS; level++) {
    s.level = level
    assert.equal(win(s, 2), level % 8 === 0 ? 60 : 20)
    assert.equal(win(s, 1), 0)
    assert.equal(win(s, 3), 10)
    assert.deepEqual(readSave(JSON.stringify(s)), s)
  }
  assert.equal(s.credits, 17480)
  assert.equal(readSave({ ...s, level: 501 }), null)
})

test('boundaries match the map and stale cosmetic selection keeps progress', () => {
  assert.equal(LEVELS, 500)
  assert.equal(chapters.length, 27)
  assert.equal(chapters.at(-1).last, LEVELS)
  for (let i = 0; i < chapters.length; i++) {
    const { first, last } = chapters[i]
    assert.equal(first, (chapters[i - 1]?.last ?? 0) + 1)
    assert.equal(chapter(first), i)
    assert.equal(chapter(last), i)
  }
  const s = { ...fresh(), skin: 2, credits: 30 }
  assert.deepEqual(readSave(s), { ...s, skin: 0 })
  assert.equal(readSave({ ...s, skin: 4 }).skin, 4)
})

test('an original save opens the expedition without changing progress, rewards or equipment', () => {
  const legacy = {
    ...fresh(),
    updated: 1700000000000,
    level: LEGACY_LEVELS,
    stars: Array(LEGACY_LEVELS).fill(2),
    medals: [1, 150, 160],
    sound: false,
    credits: 5200,
    skin: 1,
    owned: [0, 1],
  }
  const carried = readSave(JSON.stringify(legacy))
  assert.deepEqual(carried, legacy)
  assert.equal(chapters[chapter(carried.level)].name, 'Око вечности')
  carried.level++
  assert.equal(chapters[chapter(carried.level)].first, 161)
  assert.equal(win(carried, 1), 10)
  assert.equal(readSave(carried).credits, 5210)
  assert.equal(readSave(carried).stars.length, 161)
  assert.equal(readSave(carried).skin, 1)
})

test('additional goal pays once, including on a replay', async () => {
  const { fresh, win, contract, readSave } = await import('../src/campaign.js')
  const s = fresh()
  assert.equal(contract(s, true), 0)
  win(s, 1)
  assert.equal(contract(s, false), 0)
  assert.equal(contract(s, true), 20)
  assert.equal(contract(readSave(JSON.stringify(s)), true), 0)
  assert.equal(s.credits, 30)
})
