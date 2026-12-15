import { launchBrowser } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { fresh } from '../src/campaign.js'

const base = process.argv[2] ?? '169bffd8b54bc77075c646b8303a81732b0e9c25'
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
      window.draws = 0
      const gl = WebGL2RenderingContext.prototype
      for (const method of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
        const original = gl[method]
        gl[method] = function (...args) {
          if (this.canvas.id === 'scene') window.draws++
          return original.apply(this, args)
        }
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
        const scene = document.querySelector('#scene')
        const gl = scene.getContext('webgl2')
        const samples = []
        window.draws = 0
        for (let frame = 0; frame < 30; frame++) {
          window.tick()
          if (frame % 10 === 9) {
            const data = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
            gl.readPixels(
              0,
              0,
              gl.drawingBufferWidth,
              gl.drawingBufferHeight,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              data
            )
            let bin = ''
            for (let j = 0; j < data.length; j += 8192)
              bin += String.fromCharCode(...data.subarray(j, j + 8192))
            samples.push(btoa(bin))
            pixels.push(Array.from(ctx.getImageData(0, 0, radar.width, radar.height).data))
            hints.push(document.querySelector('#note').textContent)
          }
        }
        return { steps: window.draws, pixels, hints, samples }
      })
      rounds.push({
        steps: row.steps,
        samples: row.samples.map((x) => Buffer.from(x, 'base64')),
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

    assert.ok(row.steps > after[i].steps)
    const differences = row.samples.map((rgb, j) => {
      const other = after[i].samples[j]
      assert.equal(rgb.length, other.length)
      assert.ok(rgb.some((c) => c > 0))
      let changed = 0
      for (let k = 0; k < rgb.length; k += 4)
        if (rgb[k] !== other[k] || rgb[k + 1] !== other[k + 1] || rgb[k + 2] !== other[k + 2]) changed++
      const fraction = changed / (rgb.length / 4)
      assert.ok(fraction < 0.005, 'Scene diverged: ' + fraction)
      return changed
    })
    return {
      frames: 30,
      prior: row.steps,
      current: after[i].steps,
      equalRadars: 3,
      changedScenePixels: differences,
      pixelsPerFrame: row.samples[0].length / 4,
      hints: row.hints,
    }
  })
  assert.ok(rows.some((r) => r.hints.includes('Покиньте кольцо')))
  console.log(JSON.stringify({ base, arena: 241, steps: rows }, null, 2))
} finally {
  await browser.close()
}
