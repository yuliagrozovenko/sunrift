import { launchBrowser } from './browser.mjs'
import { unzipSync, strFromU8 } from 'fflate'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const tablet = process.argv.includes('--tablet')
const shots = tablet ? 'promo/rustore/tablet/' : 'promo/rustore/'
if (tablet) {
  assert.ok(process.argv.includes('--apk') && process.argv.includes('--screens'))
  await mkdir(shots, { recursive: true })
}
const browser = await launchBrowser()
const fromApk = process.argv.includes('--apk')
const screens = process.argv.includes('--screens')
const origin = 'https://appassets.androidplatform.net/'
async function scenario(demo) {
  const mode = demo ? 'rustore-demo' : 'rustore'
  const fromAsset = await readFile('dist/android/' + mode + '/index.html', 'utf8')
  const html = fromApk
    ? strFromU8(
        unzipSync(await readFile('dist/rustore/sunrift-' + (demo ? 'demo' : 'preview') + '.apk'))[
          'assets/index.html'
        ]
      )
    : fromAsset
  assert.equal(html === fromAsset, true)
  const page = await browser.newPage({
    viewport:
      screens && !demo
        ? tablet
          ? { width: 1280, height: 800 }
          : { width: 1120, height: 630 }
        : { width: 800, height: 450 },
    hasTouch: true,
    deviceScaleFactor: 1.6,
    reducedMotion: 'reduce',
  })
  const issues = []
  page.on('pageerror', (err) => issues.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') issues.push(msg.text())
  })
  await page.route('**/*', (route) => {
    if (route.request().url() === origin && route.request().isNavigationRequest())
      return route.fulfill({ contentType: 'text/html; charset=UTF-8', body: html })
    issues.push(route.request().url().slice(0, 100))
    return route.abort()
  })
  const tap = async (id) => page.locator('[data-act="' + id + '"]').tap()
  const save = async () =>
    page.evaluate((k) => JSON.parse(localStorage.getItem(k)), 'sunrift_v1:' + mode + ':expedition')
  const back = async () => page.evaluate(() => window.sunriftBack())
  const shot = async (n) => {
    if (screens && !demo) await page.screenshot({ path: shots + n + '.jpg', quality: 92 })
  }
  const go = async () => {
    await page.goto(origin)
    await page.waitForSelector('#go:enabled')
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await page.locator('#game.touch').isVisible())
  }
  await go()
  assert.equal(await back(), false)
  await shot('01-start')
  await page.tap('#go')
  await page.waitForSelector('#hud:not([hidden])')
  await page.tap('#pulse')
  await page.waitForFunction(() => /^[0-9]+ с$/.test(document.querySelector('#cd').textContent))
  await shot('02-arena')
  assert.equal(await back(), true)
  await tap('map')
  await page.waitForSelector('#chapterJump')
  await shot('03-campaign')
  assert.equal(await back(), true)
  await tap('shop')
  if (!demo) {
    assert.equal(
      await page.locator('[data-act="4"], [data-act="reward"], [data-act="login"], [data-act="ad"]').count(),
      0
    )
    await tap('1')
    assert.ok((await page.locator('#modal').textContent()).includes('Нужно ещё'))
  } else {
    await tap('sunrift_500')
    await tap('cancel')
    assert.equal((await save()).credits, 0)
    await tap('reward')
    assert.equal(await back(), true)
    assert.equal((await save()).credits, 0)
    await tap('sunrift_100')
    await tap('accept')
    await tap('reward')
    await tap('accept')
    assert.equal(await page.locator('[data-act="reward"]').count(), 0)
    await tap('4')
    await tap('accept')
    await tap('effect')
    await tap('accept')
    await tap('toggle')
    const current = await save()
    assert.equal(current.credits, 140)
    assert.equal(current.skin, 4)
    assert.ok(current.hideEffect && current.demo.effect)
  }
  await back()
  await tap('play')
  await page.evaluate(() => window.sunriftPause())
  await page.waitForSelector('#modal[open]')
  const saved = await save()
  assert.ok(JSON.parse(saved.run.body).value.elapsed > 0)
  await go()
  assert.match(await page.locator('#go').innerText(), /Продолжить бой/i)
  await page.tap('#go')
  assert.equal(await back(), true)
  await tap('shop')
  assert.equal(await page.locator('[data-act="toggle"]').count(), demo ? 1 : 0)
  assert.equal((await save()).credits, saved.credits)
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), [
    'sunrift_v1:' + mode + ':expedition',
  ])
  assert.deepEqual(issues, [])
  console.log(
    mode,
    fromApk ? 'APK asset' : 'HTML',
    'PASS: offline start, touch, arena, map, pause, Back, shop, reload, no external requests'
  )
  await page.close()
}
try {
  await scenario(false)
  await scenario(true)
} finally {
  await browser.close()
}
