import assert from 'node:assert/strict'
import test from 'node:test'
import { atlas, atlasContent } from '../src/atlas.js'
import { arena, replayGoals, step } from '../src/game.js'
import { fresh, LEVELS } from '../src/campaign.js'

test('the two routes use only beaten arenas without changing the save', () => {
  const data = { ...fresh(), level: 5, stars: [3, 2, 3, 1], medals: [2, 2, 3] }
  const before = structuredClone(data)
  const route = atlas(data)
  assert.deepEqual(
    [route.level, route.stars, route.medals, route.next, route.previous, route.signs, route.earned],
    [2, 2, 2, 4, 4, 2, 9]
  )
  assert.equal(route.signed, true)
  assert.equal(atlas(data, 'stars', 3).level, 4)
  assert.equal(atlas(data, 'medals', 3).next, 1)
  assert.equal(atlas(data, 'medals', 2).level, 4)
  assert.equal(atlas(data, 'medals', 2).signed, false)
  assert.deepEqual(data, before)
  assert.equal(atlas(fresh()).level, undefined)
  const legacy = { ...fresh(), stars: [3] }
  assert.equal(atlas(legacy).level, undefined)
  assert.equal(atlas(legacy, 'medals').level, 1)
  assert.equal(atlas(legacy, 'medals').next, 1)
  const full = {
    ...fresh(),
    stars: Array(LEVELS).fill(3),
    medals: Array.from({ length: LEVELS }, (_, i) => i + 1),
  }
  for (const filter of ['stars', 'medals']) {
    assert.equal(atlas(full, filter).level, undefined)
    assert.match(atlasContent(atlas(full, filter), ''), /Все 500 арен/)
  }
  full.stars[LEVELS - 1] = 2
  assert.equal(atlas(full).level, LEVELS)
  assert.equal(atlas(full).index, 1)
  assert.equal(atlas(full).total, 1)
})

test('500 replay cards match spawned waves, seals and actual star boundaries including fractional limits', () => {
  const dt = 1 / 90
  for (let n = 1; n <= LEVELS; n++) {
    const s = arena(n)
    const goal = replayGoals(n)
    assert.deepEqual([goal.waves, goal.seals], [s.waves, s.sealGoal])
    while (true) {
      s.kills += s.enemies.length
      s.enemies.length = 0
      if (s.wave === s.waves) break
      step(s, {}, dt)
      while (s.wait) step(s, {}, dt)
    }
    const expected = s.plan
      ? Math.ceil(
          (s.waves - 1) * 2 +
            (s.plan.finale ? 6.5 : 2.5) +
            s.kills * (s.plan.chapter < 11 ? 0.65 : 0.59) +
            s.waves * 1.1
        )
      : Math.floor(s.kills * 2.6 + 10)
    assert.equal(goal.seconds, expected, 'arena ' + n)
    for (const [hp, offset, stars] of [
      [65, -0.001, 3],
      [64, -0.001, 2],
      [65, 0.001, 2],
      [64, 0.001, 1],
    ]) {
      const check = { ...s, hp, elapsed: goal.seconds - dt + offset }
      step(check, {}, dt)
      assert.equal(check.result.stars, stars, 'arena ' + n)
    }
  }
})
