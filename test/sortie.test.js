import test from 'node:test'
import assert from 'node:assert/strict'
import { arena, step } from '../src/game.js'
import { KITS, ROUTE, neighbors } from '../src/sortie.js'
import { fieldGuide, guideContent } from '../src/field-guide.js'
import { routeInputs } from './sortie-driver.js'

test('fixed kits on unchanged campaign arenas; invalid routes or kits cannot be equipped', () => {
  assert.deepEqual(ROUTE, [2, 9, 10])
  assert.deepEqual(Object.keys(KITS), ['aegis', 'spark'])
  for (const kit of Object.keys(KITS))
    for (const level of ROUTE) {
      const s = arena(level, kit)
      const original = arena(level)
      assert.deepEqual(s.relics, { kit, ready: false, tally: 0 })
      const { relics, ...rest } = s
      assert.deepEqual(JSON.parse(JSON.stringify(rest)), JSON.parse(JSON.stringify(original)))
      assert.equal(s.rng(), original.rng())
      assert.equal('relics' in original, false)
    }
  assert.throws(() => arena(1, 'spark'), RangeError)
  assert.throws(() => arena(2, 'constructor'), RangeError)
})

test('aegis blocks exactly once after a pulse, keeps normal invincibility, seal recharges pulse only here', () => {
  for (const kit of [null, 'aegis', 'spark']) {
    const s = arena(2, kit)
    const guarded = kit === 'aegis'
    const tick = (input = {}) => step(s, input, 1 / 90)
    tick({ pulse: true })
    const hit = () => {
      s.orbs.push({ ...s.hero, vx: 0, vz: 0 })
      tick()
    }
    assert.equal(!!s.relics?.ready, guarded)
    hit()
    hit()
    assert.equal(s.hp, guarded ? 100 : 87)
    assert.equal(!!s.relics?.ready, false)
    assert.equal(s.relics?.tally ?? 0, Number(guarded))
    tick({ pulse: true })
    assert.equal(!!s.relics?.ready, false)
    while (s.inv) tick()
    hit()
    assert.equal(s.hp, guarded ? 87 : 74)
    Object.assign(s.hero, { x: s.shrine.x, z: s.shrine.z })
    assert.equal(s.shrine.boon, 0)
    for (let i = 0; i < 56; i++) tick()
    assert.equal(s.seals, 1)
    assert.equal(s.pulse === 0, guarded)
    assert.equal(!!s.relics?.ready, false)
  }
})

test('spark survives a miss, hits the two nearest living neighbors once and keeps a longer power buff', () => {
  for (const power of [0, 5]) {
    const s = arena(2, 'spark')
    s.power = power
    s.hero.yaw = Math.PI
    step(s, { dash: true, fire: true, right: 1 }, 1 / 90)
    assert.equal(s.relics.ready, true)
    assert.equal(s.relics.tally, 0)
    s.hero.yaw = 0
    s.cool = 0
    for (const [i, e] of s.enemies.entries()) {
      Object.assign(e, { x: [0, 2, 4, 6, 9][i], z: 2, hp: 10 })
    }
    const [main, a, b, c, d] = s.enemies
    assert.deepEqual(neighbors(s, main), [a, b])
    b.hp = 0
    assert.deepEqual(neighbors(s, main), [a, c])
    b.hp = 10
    const events = []
    step(s, { fire: true }, 1 / 90, (kind) => events.push(kind))
    assert.ok(events.includes('chain'))
    const health = power ? 8 : 9
    assert.deepEqual([main.hp, a.hp, b.hp, c.hp, d.hp], [health, health, health, 10, 10])
    assert.equal(s.relics.tally, 2)
    assert.equal(s.relics.ready, false)
    assert.ok(power ? s.power > 4.9 : s.power === 2)
    step(s, { dash: true }, 1 / 90)
    assert.equal(s.relics.ready, false)
  }
})

test('journal gives kit status instead of a campaign medal target without changing combat', () => {
  const s = arena(9, 'aegis')
  step(s, { pulse: true }, 1 / 90)
  const before = JSON.stringify(s)
  const guide = fieldGuide(s)
  const text = guideContent(guide)
  assert.match(text, /Оплот · Щит/)
  assert.match(text, /Буря/)
  assert.doesNotMatch(text, /· цель 1/)
  guide.relics.ready = false
  assert.equal(JSON.stringify(s), before)
})

test('both play styles clear all three stages through keyboard inputs and with touch auto-aim', () => {
  for (const assist of [false, true])
    for (const kit of Object.keys(KITS)) {
      const all = new Set()
      for (const level of ROUTE) {
        const { events, s } = routeInputs(level, kit, assist)
        assert.ok(s.result?.stars && s.hp > 0, kit + ' / ' + level)
        assert.equal(s.wave, s.waves)
        assert.equal(s.enemies.length, 0)
        for (const effect of events) all.add(effect)
      }
      for (const effect of ['storm', 'titan', 'next', 'wave', kit === 'aegis' ? 'block' : 'chain'])
        assert.ok(all.has(effect))
      assert.ok(!all.has(kit === 'aegis' ? 'dash' : 'pulse'))
    }
})
