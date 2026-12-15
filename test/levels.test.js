import test from 'node:test'
import assert from 'node:assert/strict'
import { arena, step, height, activeShrine } from '../src/game.js'
import { LEVELS, clamp } from '../src/campaign.js'

test('all waves and titans can be cleared with normal movement and attacks', () => {
  const loss = [],
    seen = new Set()
  for (let i = 1; i <= LEVELS; i++) {
    const s = arena(i),
      h = s.hero
    seen.add(JSON.stringify(s.enemies))
    const distance = (e) => Math.hypot(e.x - h.x, e.z - h.z)
    let titan = false
    for (let n = 0; !s.result && n < 90 * 100; n++) {
      const e = s.enemies.reduce((prev, p) => (!prev || distance(p) < distance(prev) ? p : prev), null)
      if (e) {
        if (e.type === 'titan') titan = true
        const a = Math.atan2(e.x - h.x, h.z - e.z) - h.yaw
        h.yaw += clamp(Math.atan2(Math.sin(a), Math.cos(a)), -0.05, 0.05)
        h.pitch = Math.atan2(height(s, e) - 1.7, distance(e))
      }
      step(
        s,
        {
          fire: !!e,
          right: 0.63,
          forward: e && distance(e) > 10 ? 1 : -0.34,
          pulse: s.enemies.filter((p) => distance(p) < 8).length >= 3,
        },
        1 / 90
      )
      assert(Math.hypot(h.x, h.z) <= s.limit + 1e-6)
    }
    if (!s.result?.stars || (i % 5 === 0 && !titan)) loss.push(i)
  }
  assert.deepEqual(loss, [])
  assert.equal(seen.size, LEVELS)
})
test('pulse removes orbs, has a cooldown and does not heal', () => {
  const s = arena(5)
  s.orbs.push({ x: 1, z: 2, vx: 0, vz: 3 })
  step(s, { pulse: true }, 0.01)
  assert.equal(s.orbs.length, 0)
  assert.equal(s.pulse, 7)
  step(s, { pulse: true }, 0.01)
  assert(s.pulse < 7)
  assert.equal(s.hp, 100)
})
test('an unattended game ends in defeat', () => {
  const s = arena(1)
  for (let i = 0; i < 60 * 90 && !s.result; i++) step(s, {}, 1 / 90)
  assert.equal(s.result.stars, 0)
})
test('dash is directional and cannot be chained during cooldown', () => {
  const s = arena(1)
  step(s, { dash: true, right: 1 }, 0.02)
  assert(s.inv > 0 && s.hero.x > 0.4)
  step(s, { dash: true }, 0.02)
  assert(s.dash < 3)
})
test('a storm warns before causing damage and leaving the mark prevents it', () => {
  for (const escape of [true, false]) {
    const s = arena(9)
    s.enemies = s.enemies.slice(0, 1)
    Object.assign(s.enemies[0], { speed: 0, cool: 99 })
    s.stormAt = 0
    step(s, {}, 1 / 90)
    assert.ok(s.mark)
    assert.equal(s.hp, 100)
    for (let i = 0; i < 185; i++) step(s, { right: escape ? 1 : 0 }, 1 / 90)
    assert.equal(s.hp, escape ? 100 : 85)
    assert.equal(s.mark, null)
  }
})

test('one charge per wave with three possible boons, and a reachable altar on every map', () => {
  for (let level = 1; level <= 160; level++) {
    const s = arena(level)
    assert.ok(Math.hypot(s.shrine.x, s.shrine.z) + 2.65 < s.limit)
    assert.ok(s.sealGoal <= s.waves)
    for (const e of s.enemies) {
      e.stun = 5
      e.cool = 5
      e.x = 15
      e.z = 0
    }
    s.hero.x = s.shrine.x
    s.hero.z = s.shrine.z
    s.hp = 60
    s.pulse = 5
    for (let n = 0; n < 100; n++) step(s, {}, 1 / 90)
    assert.equal(s.seals, 1)
    if (s.shrine.boon === 0) assert.equal(s.hp, 78)
    if (s.shrine.boon === 1) assert.equal(s.pulse, 0)
    if (s.shrine.boon === 2) assert.ok(s.power > 0)
  }
})

test('a partially charged shrine fades, retires with its wave and is replaced on the next', () => {
  const s = arena(1)
  const first = activeShrine(s)
  assert.equal(first, s.shrine)
  s.hero.x = first.x
  s.hero.z = first.z
  for (let i = 0; i < 24; ++i) step(s, {}, 1 / 90)
  const charged = first.charge
  assert.ok(charged > 0 && charged < 1)
  s.hero.x += 4
  for (let i = 0; i < 12; ++i) step(s, {}, 1 / 90)
  assert.ok(first.charge > 0 && first.charge < charged)
  s.enemies.length = 0
  step(s, {}, 1 / 90)
  assert.ok(s.wait > 0)
  assert.equal(activeShrine(s), null)
  for (let i = 0; i < 190 && s.wait; ++i) step(s, {}, 1 / 90)
  assert.equal(s.wave, 2)
  const second = activeShrine(s)
  assert.notEqual(second, first)
  assert.equal(second.charge, 0)
  assert.equal(s.seals, 0)
  s.hero.x = second.x
  s.hero.z = second.z
  for (let i = 0; i < 60; ++i) step(s, {}, 1 / 90)
  assert.equal(s.seals, 1)
  assert.equal(activeShrine(s), null)
})

test('all wave breaks preview the correct shrine without giving a head start on its charge', () => {
  for (let level = 1; level <= LEVELS; ++level) {
    const s = arena(level)
    assert.equal(s.nextShrine, null)
    for (let wave = 1; wave < s.waves; ++wave) {
      s.enemies.length = 0
      step(s, {}, 1 / 90)
      const preview = s.nextShrine
      assert.equal(s.wait, 2)
      assert.equal(activeShrine(s), null)
      assert.notEqual(preview, s.shrine)
      assert.equal(preview.boon, (level + wave + 1) % 3)
      assert.ok(Math.hypot(preview.x, preview.z) + 2.65 < s.limit)
      const start = { ...preview }
      s.hero.x = preview.x
      s.hero.z = preview.z
      for (let n = 0; n < 179; ++n) step(s, {}, 1 / 90)
      assert.equal(s.wave, wave)
      assert.equal(activeShrine(s), null)
      assert.deepEqual(s.nextShrine, start)
      for (let n = 0; n < 3 && s.wait; ++n) step(s, {}, 1 / 90)
      assert.equal(s.wave, wave + 1)
      assert.equal(s.nextShrine, null)
      assert.deepEqual(activeShrine(s), start)
      assert.equal(s.seals, wave - 1)
      for (let n = 0; n < 55; ++n) step(s, {}, 1 / 90)
      assert.equal(s.seals, wave)
    }
    s.enemies.length = 0
    step(s, {}, 1 / 90)
    assert.ok(s.result.stars)
    assert.equal(s.nextShrine, null)
  }
})
