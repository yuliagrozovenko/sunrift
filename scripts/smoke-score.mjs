import { launchBrowser } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fresh } from '../src/campaign.js'
import { compileScore } from '../src/score.js'

const browser = await launchBrowser()
const packed = await readFile('release/Sunrift.html')
const seed = { ...fresh(), stars: [2, 2], effects: false }
const target = 'https://test.invalid/'
const expected = (level) =>
  compileScore(level)
    .slots.flat()
    .filter(({ layer }) => layer !== 'boss' && layer !== 'rest')
    .slice(0, 12)
    .map(({ tone }) => tone[1])
const act = (id) => '[data-act="' + id + '"]'
try {
  for (const { width, height, touch } of [
    { width: 320, height: 320, touch: true },
    { width: 960, height: 640, touch: false },
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: touch,
      reducedMotion: 'reduce',
    })
    page.setDefaultTimeout(18000)
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    const press = async (target) => {
      if (touch) await page.tap(target)
      else await page.click(target)
    }
    try {
      await page.route('**/*', (r) =>
        r.request().url() === target
          ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: packed })
          : r.abort()
      )
      await page.addInitScript((data) => {
        localStorage.setItem('sunrift_v1:browser:expedition', JSON.stringify(data))
        window.scoreProbe = { events: [], contexts: [], meter: null }
        const Original = AudioContext
        window.AudioContext = class extends Original {
          constructor(...args) {
            super(...args)
            window.scoreProbe.contexts.push(this)
          }
          createOscillator() {
            const node = super.createOscillator()
            const set = node.frequency.setValueAtTime
            node.frequency.setValueAtTime = function (hz, t) {
              window.scoreProbe.events.push([Math.round(69 + 12 * Math.log2(hz / 440)), t])
              return set.call(this, hz, t)
            }
            return node
          }
        }
        const connect = AudioNode.prototype.connect
        AudioNode.prototype.connect = function (destination, ...args) {
          const result = connect.call(this, destination, ...args)
          if (destination === this.context.destination && !window.scoreProbe.meter) {
            const analyser = this.context.createAnalyser()
            analyser.fftSize = 1024
            connect.call(this, analyser)
            window.scoreProbe.meter = analyser
          }
          return result
        }
        window.scoreEnergy = () => {
          const meter = window.scoreProbe.meter
          if (!meter || meter.context.state !== 'running') return 0
          const samples = new Float32Array(meter.fftSize)
          meter.getFloatTimeDomainData(samples)
          return Math.sqrt(samples.reduce((sum, a) => sum + a * a, 0) / samples.length)
        }
      }, seed)
      await page.goto(target)
      await page.waitForSelector('#go:enabled')
      assert.equal(await page.evaluate(() => window.scoreProbe.contexts.length), 0)
      const intros = []
      for (const [i, level] of [1, 2, 1].entries()) {
        if (i) {
          if (touch) await press('#menu')
          else await page.keyboard.press('p')
          await press(act('map'))
          await press(act(level))
          await press(act('yes'))
          await page.waitForSelector('#go:enabled')
          await page.waitForFunction(() => window.scoreProbe.contexts[0]?.state === 'suspended')
        }
        assert.match(await page.textContent('#stage'), new RegExp('Арена 0?' + level))
        await page.evaluate(() => (window.scoreProbe.events = []))
        await press('#go')
        const start = Date.now()
        try {
          await page.waitForFunction(() => window.scoreProbe.events.length >= 12)
          await page.waitForFunction(() => window.scoreEnergy() > 0.001)
        } catch (error) {
          const state = await page
            .evaluate(() => ({
              stage: document.querySelector('#stage').textContent,
              hud: !document.querySelector('#hud').hidden,
              menu: document.querySelector('#modal').open,
              visibility: document.visibilityState,
              focused: document.hasFocus(),
              locked: Boolean(document.pointerLockElement),
              audio: window.scoreProbe.contexts.map(({ state, currentTime }) => ({ state, currentTime })),
              events: window.scoreProbe.events.length,
              energy: window.scoreEnergy(),
            }))
            .catch(() => null)
          console.error('Score probe failed', {
            level,
            i,
            touch,
            elapsedMs: Date.now() - start,
            state,
            errors,
          })
          throw error
        }
        intros.push(await page.evaluate(() => window.scoreProbe.events.slice(0, 12).map((a) => a[0])))
        assert.deepEqual(intros[i], expected(level))
        if (i === 0) {
          if (touch) await press('#boon')
          else await page.keyboard.press('j')
          await page.waitForSelector('.arena-guide')
          await page.waitForFunction(() => window.scoreProbe.contexts[0]?.state === 'suspended')
          const stopped = await page.evaluate(() => window.scoreProbe.events.length)
          await page.waitForTimeout(300)
          assert.deepEqual(
            await page.evaluate(() => [window.scoreProbe.events.length, window.scoreEnergy()]),
            [stopped, 0]
          )
          await press('.guide-back')
          await page.waitForFunction(
            (count) => window.scoreProbe.events.length > count && window.scoreEnergy() > 0.001,
            stopped
          )
        }
      }
      const relative = (sequence) => sequence.map((n) => n - sequence[0])
      assert.notDeepEqual(relative(intros[0]), relative(intros[1]))
      assert.deepEqual(intros[0], intros[2])
      assert.equal(await page.evaluate(() => window.scoreProbe.contexts.length), 1)
      assert.deepEqual(errors, [])
      console.log(JSON.stringify({ width, height, touch, contexts: 1, arenas: [1, 2, 1], intros }))
    } finally {
      await page.close()
    }
  }
  console.log('The real game plays the correct arena score, restores it, and stays silent in the journal')
} finally {
  await browser.close()
}
