import test from 'node:test'
import assert from 'node:assert/strict'
import { chapter, chapters, LEVELS } from '../src/campaign.js'
import { compileScore, createScoreCache, SCORE_CACHE_LIMIT } from '../src/score.js'

test('all 500 arena scores have different melodic and rhythmic structure before tuning and tempo', () => {
  const melodies = new Set(),
    rhythms = new Set(),
    introductions = new Set()
  const portions = new Set()
  for (let level = 1; level <= LEVELS; ++level) {
    const s = compileScore(level)
    assert.deepEqual(s, compileScore(level))
    assert.equal(s.chapter, chapter(level))
    portions.add(s.chapter)
    assert.equal(s.slots.length, s.barSlots * 4)
    const tonic = s.phrase[0].pitch
    melodies.add(JSON.stringify(s.phrase.map(({ pitch }) => pitch - tonic)))
    rhythms.add(JSON.stringify(s.phrase.map(({ slot, length }) => [slot / s.barSlots, length / s.barSlots])))
    introductions.add(
      JSON.stringify(
        s.phrase
          .slice(0, 12)
          .map(({ slot, pitch, length }) => [slot / s.barSlots, pitch - tonic, length / s.barSlots])
      )
    )
    assert.equal(s.phrase.length, 24)
    assert.equal(s.phrase.at(-1).degree, 0)
    assert.equal(new Set(s.phrase.map(({ slot }) => slot)).size, s.phrase.length)
    for (const [i, event] of s.phrase.entries()) {
      assert.ok(i === 0 || event.slot > s.phrase[i - 1].slot)
      assert.ok(event.slot >= 0 && event.slot < s.slots.length)
      assert.ok(event.length > 0 && event.pitch >= 45 && event.pitch <= 99)
      assert.ok(s.slots[event.slot].some((row) => row.layer === 'lead' && row.tone[1] === event.pitch))
    }
    for (const { tone } of s.slots.flat()) {
      assert.ok(tone[2] > (tone[6] ?? 0.012))
      assert.ok(tone[3] > 0 && tone[3] <= 0.1)
    }
  }
  assert.equal(portions.size, chapters.length)
  assert.equal(melodies.size, 500)
  assert.equal(rhythms.size, 500)
  assert.equal(introductions.size, 500)
})

test('the cache is bounded, refreshes the most recently played arena, and proves repeat scores are stable', () => {
  const compiled = []
  const cache = createScoreCache((level) => {
    compiled.push(level)
    return compileScore(level)
  })
  const first = cache.get(1)
  for (let level = 2; level <= SCORE_CACHE_LIMIT; ++level) cache.get(level)
  assert.equal(cache.get(1), first)
  cache.get(500)
  assert.equal(cache.size, SCORE_CACHE_LIMIT)
  assert.equal(cache.get(1), first)
  assert.deepEqual(cache.get(2), compileScore(2))
  assert.deepEqual(compiled, [1, 2, 3, 4, 500, 2])
  assert.throws(() => compileScore(501), RangeError)
})

test('500 distinct reply motifs close on the tonic, preserve the backing and loop into A', async () => {
  const { scoreTones } = await import('../src/sound.js')
  const melodies = new Set()
  for (let n = 1; n <= LEVELS; n++) {
    const chart = compileScore(n)
    const { slots, replySlots } = chart
    assert.equal(replySlots.length, slots.length)
    const lead = replySlots
      .flat()
      .filter(({ layer }) => layer === 'lead')
      .map(({ tone }) => tone[1])
    assert.equal(lead.length, 20)
    assert.equal(lead.at(-1), chart.phrase.at(-1).pitch)
    melodies.add(JSON.stringify(lead.map((n) => n - lead.at(-1))))
    for (const [i, notes] of replySlots.entries()) {
      assert.ok(Object.isFrozen(notes))
      for (const row of notes) {
        const { tone, layer } = row
        assert.ok(Object.isFrozen(tone))
        assert.ok(tone[2] > (tone[6] ?? 0.012))
        assert.ok(tone[3] > 0 && tone[3] <= 0.1)
        if (['air', 'battle', 'boss'].includes(layer)) assert.ok(slots[i].includes(row))
      }
      const score = (step) => scoreTones(chart, step, 'wave').map(({ tone }) => tone)
      assert.deepEqual(
        score(slots.length + i),
        notes.filter(({ layer }) => layer !== 'boss' && layer !== 'rest').map(({ tone }) => tone)
      )
      assert.deepEqual(score(2 * slots.length + i), score(i))
    }
  }
  assert.equal(melodies.size, LEVELS)
})
