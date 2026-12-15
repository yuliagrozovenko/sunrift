import test from 'node:test'
import assert from 'node:assert/strict'
import { createAudio, cueTones, FX_VOICES, MUSIC_VOICES, scoreTones, soundScene } from '../src/sound.js'
import { compileScore, createScoreCache } from '../src/score.js'

test('original frequent cues vary; rewards and shrine effects have separate phrases', () => {
  for (const kind of ['light', 'burst', 'orb', 'hurt']) assert.notDeepEqual(cueTones(kind), cueTones(kind, 1))
  assert.equal(
    new Set(
      ['seal0', 'seal1', 'seal2', 'heal', 'power', 'hazard', 'warn', 'wave'].map((k) =>
        JSON.stringify(cueTones(k))
      )
    ).size,
    8
  )
  const score = (mode) =>
    new Set(
      Array.from({ length: 8 }, (_, beat) => scoreTones(compileScore(1), beat, mode))
        .flat()
        .map((n) => n.layer)
    )
  assert.deepEqual(score('rest'), new Set(['air', 'lead', 'rest']))
  assert.ok(score('battle').has('battle'))
  assert.ok(score('wave').has('wave'))
  assert.ok(score('boss').has('boss'))
  assert.deepEqual(
    [soundScene(1, true, 0), soundScene(0, true, 1), soundScene(0, false, 1), soundScene(0, false, 6)],
    ['rest', 'boss', 'wave', 'battle']
  )
})

function fakeContext() {
  let state = 'suspended'
  const param = () => ({
    value: 1,
    setValueAtTime(value) {
      this.value = value
    },
    setTargetAtTime(value) {
      this.value = value
    },
    cancelScheduledValues() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
  })
  const created = new Set()
  let voicesMade = 0
  return {
    currentTime: 1,
    destination: {},
    created,
    get voicesMade() {
      return voicesMade
    },
    get state() {
      return state
    },
    async resume() {
      state = 'running'
    },
    async suspend() {
      state = 'suspended'
    },
    createGain() {
      return {
        gain: param(),
        connect(destination) {
          return destination
        },
        disconnect() {},
      }
    },
    createOscillator() {
      const osc = {
        frequency: param(),
        connect(destination) {
          return destination
        },
        disconnect() {
          created.delete(osc)
        },
        start() {
          created.add(osc)
          voicesMade++
        },
        stop() {},
      }
      return osc
    },
  }
}
const turn = () => new Promise((resolve) => setImmediate(resolve))

test('a gesture and active arena are both required, voices are limited, paused cues never leak', async () => {
  const context = fakeContext()
  let opened = 0
  const audio = createAudio(() => {
    opened++
    return context
  })
  audio.sync(true, { sound: true })
  audio.cue('start')
  assert.equal(opened, 0)
  audio.sync(false, { sound: true })
  audio.gesture()
  assert.equal(opened, 0, 'a gesture while viewing a menu must not start audio')
  audio.sync(true, { sound: true })
  await turn()
  assert.equal(context.state, 'running')
  audio.frame('wave')
  for (let n = 0; n < 100; ++n) audio.cue('light')
  audio.cue('seal2')
  assert.ok(context.created.size > FX_VOICES)
  assert.ok(context.created.size <= FX_VOICES + MUSIC_VOICES)
  const previous = context.voicesMade
  audio.sync(false, { sound: true })
  audio.cue('wave')
  audio.frame('boss')
  await turn()
  assert.equal(context.voicesMade, previous)
  assert.equal(context.created.size, 0)
  assert.equal(context.state, 'suspended')
  audio.sync(true, { sound: false })
  await turn()
  assert.equal(context.state, 'suspended')
})

test('the two buses are independent and an old muted save stays silent', async () => {
  const ctx = fakeContext()
  const audio = createAudio(() => ctx)
  audio.gesture()
  audio.sync(true, { sound: false })
  await turn()
  assert.equal(ctx.state, 'suspended')
  audio.sync(true, { sound: true, music: false })
  await turn()
  audio.frame('boss')
  assert.equal(ctx.created.size, 0)
  audio.cue('pulse')
  assert.equal(ctx.created.size, 2)
  audio.sync(true, { sound: true, effects: false })
  audio.cue('seal1')
  assert.equal(ctx.created.size, 0)
  audio.frame('rest')
  assert.ok(ctx.created.size > 0)
})

test('a late unlock cannot resume a paused or hidden arena', async () => {
  const ctx = fakeContext()
  let complete
  const resume = ctx.resume.bind(ctx)
  ctx.resume = () =>
    new Promise((done) => {
      complete = () => {
        void resume()
        done()
      }
    })
  const audio = createAudio(() => ctx)
  audio.gesture()
  audio.sync(true, { sound: true })
  audio.cue('start')
  assert.ok(ctx.created.size)
  audio.sync(false, { sound: true })
  complete()
  await turn()
  assert.equal(ctx.state, 'suspended')
  assert.equal(ctx.created.size, 0)
})

test('the arena selector compiles once, phases and pause preserve it, and map change clears older voices', async () => {
  const ctx = fakeContext()
  const compiled = []
  const cache = createScoreCache((level) => {
    compiled.push(level)
    return compileScore(level)
  })
  const a = createAudio(() => ctx, cache)
  a.reset(1)
  a.sync(false, { sound: true })
  a.gesture()
  a.frame('wave')
  assert.deepEqual(compiled, [], 'No composition work before combat')
  a.sync(true, { sound: true })
  await turn()
  for (const voice of ['wave', 'battle', 'boss', 'rest']) {
    ctx.currentTime += 1
    a.frame(voice)
  }
  assert.deepEqual(compiled, [1])
  assert.ok(ctx.created.size > 0)
  a.sync(false, { sound: true })
  await turn()
  assert.equal(ctx.created.size, 0)
  a.sync(true, { sound: true })
  await turn()
  a.frame('battle')
  a.reset(241)
  assert.equal(ctx.created.size, 0, 'No previous arena notes survive a map switch')
  a.frame('battle')
  a.reset(1)
  a.frame('wave')
  assert.deepEqual(compiled, [1, 241])
  assert.equal(cache.size, 2)
})
