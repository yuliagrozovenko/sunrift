import { launchBrowser } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import { fresh, chapter, chapters } from '../src/campaign.js'
import assert from 'node:assert/strict'
const browser = await launchBrowser()
try {
  const page = await browser.newPage({
    viewport: { width: 320, height: 320 },
    hasTouch: true,
    locale: 'en-US',
    reducedMotion: 'reduce',
  })
  const bytes = await readFile('release/Sunrift.html')
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.route('**/*', (r) =>
    r.request().url() === 'https://test.invalid/'
      ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: bytes })
      : r.abort()
  )
  await page.addInitScript(
    (seed) => {
      localStorage.setItem('sunrift_v1:browser:expedition', JSON.stringify(seed))
      let queue = [],
        clock = 0
      window.requestAnimationFrame = (f) => queue.push(f)
      window.tick = () => {
        clock += 90
        let list = queue
        queue = []
        for (const f of list) f(clock)
      }
    },
    { ...fresh(), sound: false, stars: Array.from({ length: 500 }, (_, i) => 1 + (i % 3)), level: 500 }
  )
  await page.goto('https://test.invalid/')
  await page.waitForSelector('#go:enabled')
  await page.evaluate(() => document.fonts.ready)
  // Один синтетический профиль с открытой кампанией. Вход во все бои
  // через реальные кнопки карты без подмены симуляции или WebGL.
  const scans = []
  for (let i = 1; i <= 500; i += 10) {
    const block = await page.evaluate(
      async (rows) => {
        const scan = []
        const el = (s) => document.querySelector(s)
        const act = (s) => el('#modal [data-act="' + s + '"]').click()
        const gl = el('#scene').getContext('webgl2')
        const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
        for (const [level, id, name] of rows) {
          el('#menu').click()
          act('map')
          el('#chapterJump').value = String(id)
          el('#chapterJump').dispatchEvent(new Event('change'))
          const target = el('[data-act="' + level + '"]')
          if (target.disabled || target.scrollWidth > target.clientWidth + 1)
            throw Error('map button ' + level)
          act(level)
          if (el('#modal').open) act('yes')
          if (
            el('#go').disabled ||
            el('#splash').hidden ||
            !el('#zone').textContent.startsWith(name) ||
            !el('#stage').textContent.includes(String(level).padStart(2, '0') + ' ·')
          )
            throw Error('title ' + level)
          el('#go').click()
          window.tick()
          if (el('#hud').hidden || el('#modal').open) throw Error('play ' + level)
          gl.readPixels(
            0,
            0,
            gl.drawingBufferWidth,
            gl.drawingBufferHeight,
            gl.RGBA,
            gl.UNSIGNED_BYTE,
            pixels
          )
          if (gl.isContextLost() || gl.getError() !== 0) throw Error('WebGL ' + level)
          let min = 255,
            max = 0
          for (let j = 0; j < pixels.length; j += 64) {
            min = Math.min(min, pixels[j])
            max = Math.max(max, pixels[j])
          }
          if (max - min < 40) throw Error('flat scene ' + level)
          const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels)))
            .map((v) => v.toString(16).padStart(2, '0'))
            .join('')
          scan.push({ level, id, hash, range: max - min })
        }
        return scan
      },
      Array.from({ length: 10 }, (_, k) => [i + k, chapter(i + k), chapters[chapter(i + k)].name])
    )
    scans.push(...block)
    if (process.argv.includes('--detail')) console.log(JSON.stringify(block))
  }
  assert.deepEqual(errors, [])
  assert.equal(scans.length, 500)
  assert.equal(new Set(scans.map((x) => x.hash)).size, 500)
  assert.equal(new Set(scans.map((x) => x.id)).size, 27)
  console.log(
    JSON.stringify({
      scenes: scans.length,
      chapters: new Set(scans.map((x) => x.id)).size,
      unique: new Set(scans.map((x) => x.hash)).size,
      minimumRange: Math.min(...scans.map((x) => x.range)),
    })
  )
} finally {
  await browser.close()
}
