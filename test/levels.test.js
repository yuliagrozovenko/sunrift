import test from 'node:test'
import assert from 'node:assert/strict'
import { arena, step, height } from '../src/game.js'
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
