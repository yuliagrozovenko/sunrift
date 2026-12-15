import { launchBrowser } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fresh } from '../src/campaign.js'

const packed = await readFile('release/Sunrift.html')
const browser = await launchBrowser()
const key = 'sunrift_v1:browser:expedition'
const seeded = { ...fresh(), level: 3, stars: [2, 3, 1], medals: [1], sound: false, credits: 170 }
const act = (name) => '[data-act="' + name + '"]'
const host = 'https://atlas.invalid/'
const errors = []
async function run(touch, empty = false) {
  const page = await browser.newPage({
    hasTouch: touch,
    viewport: touch ? { width: 320, height: 320 } : { width: 960, height: 540 },
    reducedMotion: touch ? 'reduce' : 'no-preference',
  })
  page.setDefaultTimeout(22000)
  page.on('pageerror', (e) => errors.push(e.message))
  const press = async (id) => {
    const el = page.locator(id.startsWith('#') ? id : act(id))
    if (touch) await el.tap()
    else {
      await el.focus()
      await page.keyboard.press('Enter')
    }
  }
  const snapshot = () => page.evaluate((key) => localStorage.getItem(key), key)
  const focused = () => page.evaluate(() => document.activeElement?.dataset.act)
  const title = () => page.locator('.atlas-nav h3').textContent()
  try {
    await page.route('**/*', (r) =>
      r.request().url() === host
        ? r.fulfill({ contentType: 'text/html; charset=utf-8', body: packed })
        : r.abort()
    )
    await page.addInitScript(({ key, data }) => localStorage.setItem(key, JSON.stringify(data)), {
      key,
      data: empty ? { ...fresh(), sound: false } : seeded,
    })
    await page.goto(host)
    await page.waitForSelector('#go:enabled')
    if (!empty) {
      await press('#go')
      await page.waitForSelector('#hud:not([hidden])')
    }
    if (touch) await press('#menu')
    else await page.keyboard.press('p')
    const original = await snapshot()
    await press('map')
    await press('atlas')
    await page.waitForSelector('.atlas')
    if (empty) {
      assert.equal(await page.locator(act('open')).count(), 0)
      assert.match(await page.locator('.atlas-empty').textContent(), /первую победу/)
      await press('medals')
      assert.equal(await page.locator(act('open')).count(), 0)
      assert.equal(await snapshot(), original)
      return
    }
    assert.equal(await title(), 'Арена 1')
    assert.equal(await focused(), 'stars')
    assert.match(await page.locator('.atlas-goal').textContent(), /65/)
    if (!touch) {
      await press('newer')
      assert.ok(
        await page.evaluate(
          () => document.querySelector('.constellation').getAnimations({ subtree: true }).length > 0
        )
      )
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await press('older')
    }
    await press('medals')
    assert.equal(await title(), 'Арена 2')
    assert.match(await page.locator('.atlas-goal').textContent(), /печатей/)
    for (const [width, height] of touch
      ? [
          [320, 320],
          [320, 568],
          [360, 640],
          [390, 844],
          [568, 320],
          [640, 360],
          [844, 390],
          [320, 320],
        ]
      : [
          [1280, 720],
          [960, 540],
        ]) {
      await page.setViewportSize({ width, height })
      const issues = await page.evaluate(() => {
        const modal = document.querySelector('#modal')
        const issues = []
        if (modal.scrollWidth > modal.clientWidth + 1) issues.push('horizontal overflow')
        if (modal.getAnimations({ subtree: true }).length) issues.push('motion')
        const buttons = [...modal.querySelectorAll('button')]
        for (const el of buttons) {
          const r = el.getBoundingClientRect()
          if (r.width < 44 || r.height < 44 || el.scrollWidth > el.clientWidth + 1)
            issues.push(el.dataset.act)
          el.scrollIntoView({ block: 'center' })
          const box = el.getBoundingClientRect()
          if (
            document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest('button') !== el
          )
            issues.push('covered ' + el.dataset.act)
        }
        return issues
      })
      assert.deepEqual(issues, [], width + 'x' + height + ' ' + issues.join(','))
    }
    await press('older')
    assert.equal(await title(), 'Арена 3')
    assert.equal(await page.locator(act('open')).textContent(), 'Продолжить бой')
    await press('newer')
    assert.equal(await title(), 'Арена 2')
    await press('open')
    assert.equal(await focused(), 'no')
    if (touch) await press('no')
    else await page.keyboard.press('Escape')
    await page.waitForSelector('.atlas')
    assert.equal(await title(), 'Арена 2')
    assert.equal(await focused(), 'open')
    if (touch) await press('back')
    else await page.keyboard.press('Escape')
    await page.waitForSelector(act('atlas'))
    assert.equal(await focused(), 'atlas')
    assert.equal(await snapshot(), original)
    await press('atlas')
    await press('open')
    await press('yes')
    await page.waitForSelector('#go:enabled')
    assert.match(await page.locator('#stage').textContent(), /Арена 01/)
    const after = JSON.parse(await snapshot())
    for (const field of ['credits', 'stars', 'medals', 'owned']) assert.deepEqual(after[field], seeded[field])
    assert.equal(after.level, 1)
  } finally {
    await page.close()
  }
}
try {
  await run(true, true)
  await run(true)
  await run(false)
  assert.deepEqual(errors, [])
  console.log(
    'Atlas: no locked targets, keyboard and touch, 10 layout checks, reduced motion, cancelled and confirmed replay; rewards intact'
  )
} finally {
  await browser.close()
}
