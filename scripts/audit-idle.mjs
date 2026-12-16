import { launchBrowser } from './browser.mjs'
import { fresh } from '../src/campaign.js'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const base = process.argv[2] ?? '44f8f1367f497ebc04e9e35b80f24a1fbc95333e'
assert.match(base, /^[a-f0-9]{7,40}$/)
const prior = execFileSync('git', ['show', base + ':release/Sunrift.html'], { maxBuffer: 8 * 1024 * 1024 })
const browser = await launchBrowser()
async function probe(bytes) {
  const page = await browser.newPage({
    viewport: { width: 360, height: 640 },
    hasTouch: true,
    reducedMotion: 'reduce',
  })
  try {
    await page.route('**/*', (r) =>
      r.request().url() === 'https://test.invalid/'
        ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: bytes })
        : r.abort()
    )
    await page.addInitScript(
      (profile) => {
        localStorage.setItem('sunrift_v1:browser:expedition', JSON.stringify(profile))
        let time = 0,
          queue = []
        const gl = WebGL2RenderingContext.prototype
        let draws = 0
        for (const key of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
          const original = gl[key]
          gl[key] = function (...args) {
            if (this.canvas.id === 'scene') draws++
            return original.apply(this, args)
          }
        }
        window.requestAnimationFrame = (f) => queue.push(f)
        window.advance = (n) => {
          const observer = new MutationObserver(() => {})
          observer.observe(document.querySelector('#boss'), {
            attributes: true,
            subtree: true,
            childList: true,
          })
          draws = 0
          for (let i = 0; i < n; ++i) {
            time += 90
            const current = queue
            queue = []
            for (const f of current) f(time)
          }
          const changes = observer.takeRecords().length
          observer.disconnect()
          return { draws, changes }
        }
      },
      { ...fresh(), level: 241, stars: Array(240).fill(2), sound: false }
    )
    await page.goto('https://test.invalid/')
    await page.waitForSelector('#go:enabled')
    const tick = (n) => page.evaluate((n) => window.advance(n), n)
    const capture = async () =>
      createHash('sha256')
        .update(await page.locator('#scene').screenshot())
        .digest('hex')
    await page.evaluate(() => document.fonts.ready)
    await tick(2)
    const image = await capture()
    await tick(2)
    const idle = await tick(30)
    assert.equal(await capture(), image)
    await page.setViewportSize({ width: 640, height: 360 })
    await page.waitForFunction(() => document.querySelector('#scene').width === 640, undefined, {
      polling: 25,
    })
    const rotation = await tick(1)
    assert.ok(rotation.draws > 0)
    const rotated = await capture()
    assert.notEqual(rotated, image)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    const motion = await tick(3)
    assert.ok(motion.draws > 0)
    assert.notEqual(await capture(), rotated)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await tick(2)
    assert.equal(await capture(), rotated)
    await page.tap('#go')
    const action = await tick(30)
    assert.ok(action.draws > 0)
    const battle = await capture()
    assert.notEqual(battle, rotated)
    return { idle, rotation, motion, action, images: [image, rotated, battle] }
  } finally {
    await page.close()
  }
}
try {
  const before = await probe(prior),
    after = await probe(await readFile('release/Sunrift.html'))
  console.log(JSON.stringify({ base, chromium: browser.version(), arena: 241, frames: 30, before, after }))
  assert.deepEqual(after.images, before.images)
  assert.equal(after.idle.draws, 0)
  assert.ok(before.idle.draws > 0)
  assert.equal(after.action.draws, before.action.draws)
  assert.ok(after.action.changes < before.action.changes)
} finally {
  await browser.close()
}
