import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { launchBrowser } from './browser.mjs'

const html = await readFile('release/Sunrift.html')
const browser = await launchBrowser()
const dimensions = [
  [360, 640],
  [640, 360],
  [768, 1024],
  [1440, 900],
]
try {
  for (const [dpr, reducedMotion] of [
    [1, 'no-preference'],
    [2, 'reduce'],
  ]) {
    const page = await browser.newPage({
      viewport: { width: 360, height: 640 },
      deviceScaleFactor: dpr,
      hasTouch: true,
      reducedMotion,
    })
    page.setDefaultTimeout(45000)
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.route('**/*', (r) =>
      r.request().url() === 'https://display.invalid/'
        ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
        : r.abort()
    )
    await page.goto('https://display.invalid/')
    await page.tap('#go:enabled')
    for (const [width, height] of dimensions) {
      // Меняем размеры уже во время боя: запуск четырёх независимых вкладок
      // не обнаружил бы устаревший буфер WebGL после поворота устройства.
      await page.setViewportSize({ width, height })
      await page.waitForFunction(() => {
        const c = document.querySelector('#scene')
        const scale = Math.min(1.7, devicePixelRatio, Math.sqrt(1650000 / (c.clientHeight * c.clientWidth)))
        return (
          c.clientWidth === innerWidth &&
          c.clientHeight === innerHeight &&
          Math.abs(c.width - c.clientWidth * scale) < 1.01 &&
          Math.abs(c.height - c.clientHeight * scale) < 1.01
        )
      })
      const canvas = page.locator('#scene')
      assert.equal(await page.locator('#hud').isVisible(), true)
      const gl = await canvas.evaluate((el) => {
        const ctx = el.getContext('webgl2')
        return [ctx.drawingBufferWidth, ctx.drawingBufferHeight, ctx.isContextLost(), ctx.getError()]
      })
      assert.ok(gl[0] * gl[1] <= 1650000, 'GPU pixel budget')
      assert.deepEqual(gl.slice(2), [false, 0])
      assert.deepEqual(
        await page.locator('#menu').evaluate((el) => {
          const b = el.getBoundingClientRect()
          return [
            b.left >= 0 && b.right <= innerWidth,
            b.top >= 0 && b.bottom <= innerHeight,
            el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)),
          ]
        }),
        [true, true, true]
      )
    }
    await page.tap('#menu')
    assert.ok(await page.locator('#modal').isVisible())
    await page.tap('[data-act="play"]')
    assert.ok(await page.locator('#hud').isVisible())
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log('Live WebGL resize: 8 viewport/DPR/motion states, touch pause/resume OK')
} finally {
  await browser.close()
}
