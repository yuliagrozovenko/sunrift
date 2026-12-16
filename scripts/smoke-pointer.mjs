import { launchBrowser } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

// Пользователь успевает закрыть журнал до доставки события pointerlockchange.
// Эмулируем только очередь браузера, не состояние игры или её переходы.
const browser = await launchBrowser()
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  const bytes = await readFile('release/Sunrift.html')
  await page.route('**/*', (r) =>
    r.request().url() === 'https://test.invalid/'
      ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: bytes })
      : r.abort()
  )
  await page.addInitScript(() => {
    let owner = null
    Object.defineProperty(document, 'pointerLockElement', { get: () => owner })
    window.deliverLockChange = () => document.dispatchEvent(new Event('pointerlockchange'))
    Element.prototype.requestPointerLock = function () {
      owner = this
      window.deliverLockChange()
      return Promise.resolve()
    }
    document.exitPointerLock = () => {
      owner = null
    }
  })
  await page.goto('https://test.invalid/')
  await page.click('#go:enabled')
  const locked = () => page.evaluate(() => document.pointerLockElement?.id === 'scene')
  assert.equal(await locked(), true)
  await page.keyboard.press('j')
  await page.waitForSelector('.arena-guide')
  assert.equal(await locked(), false)
  await page.click('.guide-back')
  await page.evaluate(() => window.deliverLockChange())
  assert.equal(
    await page.isVisible('#modal'),
    false,
    'A delayed voluntary unlock must not pause the game again'
  )
  await page.click('#scene', { position: { x: 318, y: 180 } })
  assert.equal(await locked(), true)
  await page.evaluate(() => {
    document.exitPointerLock()
    window.deliverLockChange()
  })
  assert.equal(await page.isVisible('#modal'), true, 'An unexpected lock loss must still pause gameplay')
  await page.click('[data-act="play"]')
  await page.keyboard.press('j')
  await page.evaluate(() => document.getElementById('scene').requestPointerLock())
  assert.equal(await locked(), false, 'A late pointer acquisition must release the pointer in the journal')
  assert.equal(await page.isVisible('.arena-guide'), true)
  assert.deepEqual(errors, [])
  console.log('Late pointer release, external loss and late acquisition OK')
} finally {
  await browser.close()
}
