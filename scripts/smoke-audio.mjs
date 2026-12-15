import { launchBrowser } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const browser = await launchBrowser()
const game = await readFile('release/Sunrift.html')
const modules = new Map(
  await Promise.all(
    ['sound', 'score', 'campaign', 'expedition'].map(async (name) => [
      '/' + name + '.js',
      await readFile('src/' + name + '.js'),
    ])
  )
)
const page = await browser.newPage({ viewport: { width: 390, height: 640 }, hasTouch: false })
page.setDefaultTimeout(16000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const act = (id) => '[data-act="' + id + '"]'
await page.route('https://test.invalid/**', (r) => {
  const content = modules.get(new URL(r.request().url()).pathname)
  return content
    ? r.fulfill({ contentType: 'application/javascript', body: content })
    : r.fulfill({ contentType: 'text/html; charset=utf-8', body: game })
})
await page.addInitScript(() => {
  const Native = AudioContext
  window.audioContexts = []
  window.AudioContext = class extends Native {
    constructor(...args) {
      super(...args)
      window.audioContexts.push(this)
    }
  }
  const link = AudioNode.prototype.connect
  AudioNode.prototype.connect = function (destination, ...args) {
    const result = link.call(this, destination, ...args)
    if (destination === this.context.destination && this.context instanceof window.AudioContext) {
      const meter = this.context.createAnalyser()
      meter.fftSize = 1024
      link.call(this, meter)
      this.context.meter = meter
    }
    return result
  }
  window.audible = () => {
    const ctx = window.audioContexts[0]
    if (ctx?.state !== 'running' || !ctx.meter) return 0
    const values = new Float32Array(ctx.meter.fftSize)
    ctx.meter.getFloatTimeDomainData(values)
    return Math.sqrt(values.reduce((sum, v) => sum + v * v, 0) / values.length)
  }
})
try {
  await page.goto('https://test.invalid/')
  await page.waitForSelector('#go:enabled')
  const contexts = () => page.evaluate(() => window.audioContexts.length)
  const silent = () =>
    page.waitForFunction(() => window.audioContexts[0]?.state === 'suspended' && !window.audible())
  const playing = () => page.waitForFunction(() => window.audible() > 0.001)
  assert.equal(await contexts(), 0)
  await page.keyboard.press('j')
  await page.waitForSelector('.arena-guide')
  assert.equal(await contexts(), 0)
  await page.keyboard.press('Escape')
  await page.click('#go')
  await playing()
  assert.equal(await contexts(), 1)
  await page.keyboard.press('j')
  await page.waitForSelector('.arena-guide')
  await silent()
  await page.keyboard.press('Escape')
  await playing()
  await page.click('#menu')
  await page.click(act('mix'))
  await page.click(act('music'))
  assert.equal(await page.locator(act('music')).getAttribute('aria-pressed'), 'false')
  assert.equal(await page.locator(act('effects')).getAttribute('aria-pressed'), 'true')
  await silent()
  await page.click(act('back'))
  await page.click(act('play'))
  await page.waitForFunction(() => window.audioContexts[0]?.state === 'running')
  await page.waitForFunction(() => window.audible() < 0.001)
  await page.click('#pulse')
  await playing()
  await page.click('#menu')
  await page.click(act('mix'))
  await page.click(act('music'))
  await page.click(act('effects'))
  assert.equal(await page.locator(act('effects')).getAttribute('aria-pressed'), 'false')
  await page.click(act('back'))
  await page.click(act('play'))
  await playing()
  await page.keyboard.press('m')
  await silent()
  await page.keyboard.press('m')
  await playing()
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await silent()
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.waitForSelector('#modal')
  await silent()
  assert.deepEqual(
    await page.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('sunrift_v1:browser:expedition'))
      return { sound: s.sound, music: s.music, effects: s.effects }
    }),
    { sound: true, music: true, effects: false }
  )
  const pcm = await page.evaluate(async () => {
    const { cueTones, scheduleTone, scoreTones } = await import('/sound.js')
    const { compileScore } = await import('/score.js')
    async function render(tones, seconds) {
      const ctx = new OfflineAudioContext(1, Math.ceil(seconds * 16000), 16000)
      for (const { tone, start = 0 } of tones) scheduleTone(ctx, ctx.destination, tone, start)
      const row = (await ctx.startRendering()).getChannelData(0)
      let energy = 0,
        peak = 0
      for (const v of row) {
        energy += v * v
        peak = Math.max(peak, Math.abs(v))
      }
      return { peak, rms: Math.sqrt(energy / row.length) }
    }
    const cues = []
    for (const [kind, variation] of [
      ['light', 0],
      ['light', 1],
      ['seal0', 0],
      ['seal1', 0],
      ['seal2', 0],
      ['hazard', 0],
      ['heal', 0],
      ['wave', 0],
    ]) {
      cues.push({
        kind,
        variation,
        ...(await render(
          cueTones(kind, variation).map((tone) => ({ tone })),
          1.1
        )),
      })
    }
    const score = []
    for (const level of [1, 241, 500]) {
      const chart = compileScore(level)
      for (const section of [0, 1])
        for (const mode of ['battle', 'wave', 'boss', 'rest']) {
          const notes = Array.from({ length: chart.barSlots * 2 }, (_, beat) =>
            scoreTones(chart, section * chart.slots.length + beat, mode).map(({ tone, level }) => {
              const weighted = [...tone]
              weighted[3] *= level
              return { tone: weighted, start: beat * chart.slotSeconds }
            })
          ).flat()
          score.push({
            arena: level,
            section,
            mode,
            ...(await render(notes, chart.barSlots * 2 * chart.slotSeconds)),
          })
        }
    }
    return { cues, score }
  })
  for (const row of [...pcm.cues, ...pcm.score])
    assert.ok(row.rms > 0.002 && row.peak < 0.6, JSON.stringify(row))
  for (const arena of [1, 241, 500])
    for (const section of [0, 1]) {
      const rows = pcm.score.filter((row) => row.arena === arena && row.section === section)
      assert.equal(rows.length, 4)
      assert.equal(new Set(rows.map((n) => n.rms.toFixed(5))).size, 4)
      const rms = Object.fromEntries(rows.map((row) => [row.mode, row.rms]))
      assert.ok(rms.rest < rms.battle && rms.rest < rms.wave && rms.rest < rms.boss, JSON.stringify(rows))
    }
  assert.notEqual(pcm.cues[0].rms.toFixed(5), pcm.cues[1].rms.toFixed(5))
  assert.deepEqual(errors, [])
  console.log(JSON.stringify(pcm))
  console.log(
    'Audio gesture, separate buses, guide and visibility pause, old mute, persisted options and rendered PCM OK'
  )
} finally {
  await browser.close()
}
