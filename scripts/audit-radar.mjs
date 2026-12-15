import { launchBrowser } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { fresh } from '../src/campaign.js'

const base = process.argv[2] ?? '6da31bf938cd343d856d677151b213cca8088aec'
assert.match(base, /^[a-f0-9]{7,40}$/)
const prior = execFileSync('git', ['show', base + ':release/Sunrift.html'], { maxBuffer: 8 * 1024 * 1024 })
const current = await readFile('release/Sunrift.html')
const browser = await launchBrowser()
const seed = { ...fresh(), level: 241, stars: Array(240).fill(2), sound: false }
async function run(bytes) {
  const page = await browser.newPage({
    viewport: { width: 360, height: 640 },
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  try {
    await page.route('**/*', (r) =>
      r.request().url() === 'https://test.invalid/'
        ? r.fulfill({
            contentType: 'text/html; charset=utf-8',
            body: bytes,
          })
        : r.abort()
    )
    await page.addInitScript((profile) => {
      localStorage.setItem('sunrift_v1:browser:expedition', JSON.stringify(profile))
      const queue = new Map()
      let clock = 0,
        id = 0
      window.requestAnimationFrame = (f) => {
        queue.set(++id, f)
        return id
      }
      window.cancelAnimationFrame = (n) => queue.delete(n)
      window.tick = () => {
        clock += 90
        const work = [...queue.values()]
        queue.clear()
        for (const f of work) f(clock)
      }
      window.radarOps = 0
      const proto = CanvasRenderingContext2D.prototype
      for (const method of [
        'setTransform',
        'clearRect',
        'drawImage',
        'beginPath',
        'arc',
        'moveTo',
        'lineTo',
        'stroke',
        'fill',
        'save',
        'restore',
        'clip',
        'setLineDash',
      ]) {
        const original = proto[method]
        proto[method] = function (...args) {
          if (this.canvas.id === 'radar') window.radarOps++
          return original.apply(this, args)
        }
      }
      for (const key of ['lineWidth', 'strokeStyle', 'fillStyle']) {
        const original = Object.getOwnPropertyDescriptor(proto, key)
        Object.defineProperty(proto, key, {
          ...original,
          set(value) {
            if (this.canvas.id === 'radar') window.radarOps++
            original.set.call(this, value)
          },
        })
      }
    }, seed)
    await page.goto('https://test.invalid/')
    await page.waitForSelector('#go:enabled')
    await page.evaluate(() => {
      window.tick()
      window.tick()
    })
    await page.tap('#go')
    const rounds = []
    for (let n = 0; n < 3; n++) {
      const row = await page.evaluate(() => {
        const pixels = [],
          hints = []
        const radar = document.querySelector('#radar')
        const ctx = radar.getContext('2d')
        window.radarOps = 0
        for (let frame = 0; frame < 30; frame++) {
          window.tick()
          if (frame % 10 === 9) {
            pixels.push(Array.from(ctx.getImageData(0, 0, radar.width, radar.height).data))
            hints.push(document.querySelector('#note').textContent)
          }
        }
        return { steps: window.radarOps, pixels, hints }
      })
      rounds.push({
        steps: row.steps,
        hints: row.hints,
        frames: row.pixels.map((data) => createHash('sha256').update(Buffer.from(data)).digest('hex')),
      })
    }
    return rounds
  } finally {
    await page.close()
  }
}
try {
  const before = await run(prior)
  const after = await run(current)
  const rows = before.map((row, i) => {
    assert.deepEqual(row.hints, after[i].hints)
    assert.deepEqual(row.frames, after[i].frames, 'Radar pixels at identical deterministic frames')
    assert.equal(row.steps - after[i].steps, 330, '11 fewer 2D calls/property writes per frame')
    return { frames: 30, prior: row.steps, current: after[i].steps, sameFrames: 3, hints: row.hints }
  })
  assert.ok(rows.some((r) => r.hints.includes('Покиньте кольцо')))
  console.log(JSON.stringify({ base, arena: 241, steps: rows }, null, 2))
} finally {
  await browser.close()
}
