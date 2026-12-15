import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { createAudio } from '../src/sound.js'
import { compileScore, createScoreCache, SCORE_CACHE_LIMIT } from '../src/score.js'

const base = process.argv[2] ?? '58f38d39c13b1e54730af5f744373a795dd50e0b'
assert.match(base, /^[a-f0-9]{7,40}$/)
const source = execFileSync('git', ['show', base + ':src/sound.js']).toString()
const marker = 'export function scoreTones(step, mode) {'
assert.ok(source.includes(marker))
globalThis.scoreRebuilds = 0
const prior = await import(
  'data:text/javascript;base64,' +
    Buffer.from(source.replace(marker, marker + '\nglobalThis.scoreRebuilds++;')).toString('base64')
)
function clock() {
  const sources = new Set()
  const amp = () => ({
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    setTargetAtTime() {},
    exponentialRampToValueAtTime() {},
    cancelScheduledValues() {},
  })
  return {
    state: 'suspended',
    currentTime: 0,
    destination: {},
    async resume() {
      this.state = 'running'
    },
    async suspend() {
      this.state = 'suspended'
    },
    createGain() {
      return { gain: amp(), connect: (dest) => dest, disconnect() {} }
    },
    createOscillator() {
      const o = {
        frequency: amp(),
        connect: (dest) => dest,
        start() {
          sources.add(o)
        },
        stop(at = 0) {
          o.end = at
        },
        disconnect() {
          sources.delete(o)
        },
      }
      return o
    },
    advance() {
      this.currentTime += 0.05
      for (const o of sources) if (o.end <= this.currentTime) o.onended?.()
    },
  }
}
let reads = 0
const built = []
const watchSlots = (slots) =>
  new Proxy(slots, {
    get(rows, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) ++reads
      return Reflect.get(rows, key)
    },
  })
const cache = createScoreCache((id) => {
  built.push(id)
  const score = compileScore(id)
  return {
    ...score,
    slots: watchSlots(score.slots),
    replySlots: watchSlots(score.replySlots),
  }
})
let maxCache = 0
async function exercise(create, cache) {
  const c = clock()
  const player = create(() => c, cache)
  const arenas = [1, 241, 500, 1]
  player.gesture()
  for (const level of arenas) {
    player.sync(false, { sound: true })
    await Promise.resolve()
    player.reset(level)
    player.sync(true, { sound: true })
    await Promise.resolve()
    for (let frame = 0; frame < 600; frame++) {
      c.advance()
      player.frame(['wave', 'battle', 'boss', 'rest'][Math.floor(frame / 50) % 4])
      if (cache) maxCache = Math.max(maxCache, cache.size)
    }
  }
}
await exercise(prior.createAudio)
await exercise(createAudio, cache)
assert.deepEqual(built, [1, 241, 500])
assert.equal(maxCache, 3)
assert.ok(reads > 600 && globalThis.scoreRebuilds > 300)
console.log(
  JSON.stringify(
    {
      base,
      frames: 2400,
      virtualSeconds: 120,
      arenas: [1, 241, 500, 1],
      phaseChangesPerArena: 11,
      oldLiveEventArrayBuilds: globalThis.scoreRebuilds,
      newLiveEventArrayBuilds: 0,
      cachedSlotReads: reads,
      compiledArenas: built,
      maxResidentScores: maxCache,
      cacheLimit: SCORE_CACHE_LIMIT,
    },
    null,
    2
  )
)
