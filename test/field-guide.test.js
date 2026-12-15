import test from 'node:test'
import assert from 'node:assert/strict'
import { arena, step, SHRINE } from '../src/game.js'
import { BOONS, fieldGuide, guideContent } from '../src/field-guide.js'

test('the field guide reports current effects and charge without advancing a run or its RNG', () => {
  const s = arena(3)
  s.shrine.charge = 0.41
  s.pulse = 4.2
  s.power = 2.3
  const original = JSON.stringify(s)
  const info = fieldGuide(s)
  assert.deepEqual(info.shrine, { boon: 1, status: 'active', charge: 41 })
  assert.equal(info.pulse, 5)
  assert.equal(info.power, 3)
  assert.equal(info.goal, 1)
  assert.match(guideContent(info), /Заряд 41%/)
  assert.match(guideContent(info), /Ещё 5 с/)
  assert.match(guideContent(info), /Урон ×2 · 3 с/)
  assert.match(BOONS[0].tip, new RegExp(String(SHRINE.heal)))
  assert.equal(JSON.stringify(s), original)
  assert.equal(s.rng(), arena(3).rng())
})

test('the field guide separates a future shrine from an already collected seal', () => {
  const s = arena(1)
  s.shrine.used = true
  s.seals = 1
  assert.deepEqual(fieldGuide(s).shrine, { boon: 2, status: 'claimed', charge: 0 })
  s.enemies.length = 0
  step(s, {}, 1 / 90)
  const preview = fieldGuide(s)
  assert.deepEqual(preview.shrine, { boon: 0, status: 'next', charge: 0 })
  assert.equal(preview.seals, 1)
  assert.equal(preview.wave, 1)
  assert.match(guideContent(preview), /заряд начнётся с новой волной/)
  assert.equal(s.nextShrine.used, false)
  assert.equal(s.nextShrine.charge, 0)
})

test('the guide shows the correct arena hazard and only live opposition', () => {
  assert.deepEqual(fieldGuide(arena(9)).hazards, ['storm'])
  const s = arena(241)
  assert.equal(s.enemies[0].type, 'lance')
  const before = fieldGuide(s)
  assert.deepEqual(before.hazards, ['halo'])
  assert.ok(before.enemies.includes('lance'))
  const content = guideContent(before)
  assert.match(content, /Огненное кольцо/)
  assert.match(content, /Копейщик/)
  assert.match(content, /2,25 с/)
  assert.doesNotMatch(content, /Буря|Титан/)
  for (const e of s.enemies) if (e.type === 'lance') e.hp = 0
  assert.equal(fieldGuide(s).enemies.includes('lance'), false)
})
