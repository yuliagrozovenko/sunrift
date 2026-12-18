import { launchBrowser } from './browser.mjs'
import { readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fresh, chapter, chapters } from '../src/campaign.js'

// Каждый номер меняет арену и настольное окно, но не критерии приёмки.
const pass = Number(process.env.SUNRIFT_PASS || 1)
assert.ok(Number.isInteger(pass) && pass > 0)
const level = 1 + (((pass - 1) * 73) % 500),
  key = 'sunrift_v1:browser:expedition',
  url = 'https://camp.invalid/'
const html = await readFile('release/Sunrift.html'),
  browser = await launchBrowser()
const evidence = process.env.SUNRIFT_SCREEN_DIR
if (evidence) await mkdir(evidence, { recursive: true })
try {
  for (const [width, height, touch] of [
    [320, 320, true],
    [640, 420, true],
    [390, 844, true],
    [1024 + (pass % 8) * 32, 680 + (pass % 5) * 20, false],
  ]) {
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: touch,
      reducedMotion: 'reduce',
    })
    const errors = [],
      unexpected = []
    try {
      page.setDefaultTimeout(20000)
      page.on('pageerror', (err) => errors.push(err.message))
      await page.route('**/*', (r) => {
        if (r.request().url() === url)
          return r.fulfill({ contentType: 'text/html; charset=utf-8', body: html })
        unexpected.push(r.request().url())
        return r.abort()
      })
      await page.addInitScript(({ key, seed }) => localStorage.setItem(key, JSON.stringify(seed)), {
        key,
        seed: { ...fresh(), level, stars: Array.from({ length: level - 1 }, () => 2), sound: false },
      })
      await page.goto(url)
      await page.waitForSelector('#go:enabled')
      await page.evaluate(() => document.fonts.ready)
      const act = (id) => page.locator('[data-act="' + id + '"]'),
        press = (el) => (touch ? el.tap() : el.click())
      const focus = () => page.evaluate(() => document.activeElement?.dataset.act)
      const shot = async (label) => {
        if (evidence && width === 640)
          await page.screenshot({
            path: evidence + '/' + label + '.jpg',
            quality: 92,
            animations: 'disabled',
          })
      }
      await press(page.locator('#menu'))
      assert.equal(
        await page.textContent('.camp-location'),
        'Арена ' + level + ' · ' + chapters[chapter(level)].name
      )
      const geometry = await page.locator('#modal').evaluate((d) => {
        const rects = [...d.querySelectorAll('button')].map((e) => {
          const b = e.getBoundingClientRect()
          return [e.dataset.act, b.x, b.y, b.width, b.height, e.scrollWidth, e.clientWidth]
        })
        return { overflow: d.scrollWidth - d.clientWidth, rects }
      })
      assert.ok(geometry.overflow <= 1)
      for (const [id, x, y, w, h, scroll, client] of geometry.rects) {
        assert.ok(
          w >= 44 && h >= 44 && scroll <= client + 1,
          id + ' ' + JSON.stringify([w, h, scroll, client])
        )
        for (const [other, ox, oy, ow, oh] of geometry.rects)
          if (other !== id)
            assert.ok(
              x + w <= ox + 1 || ox + ow <= x + 1 || y + h <= oy + 1 || oy + oh <= y + 1,
              id + ' / ' + other
            )
      }
      await shot('camp')
      await press(act('help'))
      assert.equal(await page.locator('.field-manual dt').count(), 3)
      assert.equal(await page.evaluate(() => document.activeElement.className), 'field-manual')
      await shot('controls')
      for (const summary of await page.locator('.field-manual summary').all()) {
        await press(summary)
        assert.ok(
          await summary.evaluate(
            (s) =>
              s.parentElement.open && s.parentElement.querySelector('p').getBoundingClientRect().height > 0
          )
        )
        await press(summary)
      }
      await page.keyboard.press('Escape')
      assert.equal(await focus(), 'help')
      await press(act('sound'))
      assert.equal(await focus(), 'sound')
      assert.match(await act('sound').innerText(), /включён/)
      await press(act('sound'))
      assert.match(await act('sound').innerText(), /выключен/)
      await press(act('play'))
      await press(page.locator('#go'))
      await page.waitForSelector('#hud:not([hidden])')
      await page.keyboard.press('p')
      await press(act('restart'))
      assert.equal(await focus(), 'stay')
      await page.keyboard.press('Escape')
      assert.equal(await focus(), 'restart')
      await press(act('play'))
      assert.equal(await page.locator('#modal').isVisible(), false)
      await page.waitForSelector('#hud:not([hidden])')
      await page.keyboard.press('p')
      await press(act('restart'))
      await press(act('again'))
      await page.waitForSelector('#go:enabled')
      const saved = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key)
      assert.equal(saved.level, level)
      assert.equal(saved.run, null)
      assert.equal(saved.stars.filter(Boolean).length, level - 1)
      assert.deepEqual(errors, [])
      assert.deepEqual(unexpected, [])
      console.log(
        JSON.stringify({
          pass,
          level,
          width,
          height,
          touch,
          campButtons: geometry.rects.length,
          status: 'PASS',
        })
      )
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
