import { launchBrowser } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fresh } from '../src/campaign.js'
import { KITS, ROUTE } from '../src/sortie.js'
import { routeInputs, TICKS } from '../test/sortie-driver.js'

const browser = await launchBrowser()
const packed = await readFile('release/Sunrift.html')
const url = 'https://sortie.invalid/'
const errors = []
const act = (id) => '[data-act="' + id + '"]'

async function exercise(kit, touch) {
  const page = await browser.newPage({
    viewport: touch ? { width: 320, height: 320 } : { width: 640, height: 360 },
    hasTouch: touch,
    reducedMotion: touch ? 'reduce' : 'no-preference',
  })
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(15000)
  try {
    await page.route('**/*', (r) => {
      if (r.request().url() === url)
        return r.fulfill({ contentType: 'text/html; charset=utf-8', body: packed })
      errors.push(r.request().url())
      return r.abort()
    })
    const seed = {
      ...fresh(),
      sound: false,
      stars: [2, 3],
      level: 3,
      credits: 127,
      medals: [1],
      skin: 2,
      owned: [0, 2],
      run: { legacy: 42 },
    }
    const saves = {
      'sunrift_v1:browser': JSON.stringify(seed),
      'sunrift_v1:ya:other:expedition': JSON.stringify({ ...fresh(), credits: 23 }),
      'sunrift_v1:browser:wallet': 'unrelated',
    }
    if (touch) saves['sunrift_v1:browser:expedition'] = JSON.stringify({ ...seed, credits: 178 })
    await page.addInitScript(
      ({ saves, ticks }) => {
        if (!localStorage.length) Object.assign(localStorage, saves)
        // Управляем только временем браузера и вводом. Нет доступа к состоянию модуля:
        // пакет, переходы, урон и результаты те же, что при ручном запуске HTML.
        let scheduled = []
        let clock = 0
        window.requestAnimationFrame = (fn) => scheduled.push(fn)
        window.drive = (frames) => {
          const bosses = new Set()
          let warning = false
          for (const input of frames) {
            const codes = []
            if (input.fire) codes.push('Space')
            if (input.turn) codes.push(input.turn > 0 ? 'ArrowRight' : 'ArrowLeft')
            if (input.forward) codes.push(input.forward > 0 ? 'KeyW' : 'KeyS')
            if (input.right) codes.push('KeyD')
            if (input.pulse) codes.push('KeyQ')
            if (input.dash) codes.push('ShiftLeft')
            const send = (event) =>
              codes.forEach((code) =>
                document.activeElement.dispatchEvent(
                  new KeyboardEvent(event, { code, bubbles: true, cancelable: true })
                )
              )
            send('keydown')
            clock += ((ticks + 0.0001) * 1000) / 90
            const current = scheduled
            scheduled = []
            for (const fn of current) fn(clock)
            send('keyup')
            const boss = document.getElementById('boss')
            if (!boss.hidden) bosses.add(boss.textContent.trim())
            if (document.getElementById('note').textContent.includes('Выйдите из круга')) warning = true
          }
          return { bosses: [...bosses], warning }
        }
      },
      { saves, ticks: TICKS }
    )
    const load = async () => {
      await page.goto(url)
      await page.waitForFunction(() => !document.querySelector('#go')?.disabled, undefined, { polling: 50 })
      assert.match(await page.textContent('#stage'), /Арена 03/)
    }
    const press = async (id) => {
      if (touch) return page.tap(act(id))
      await page.locator(act(id)).focus()
      return page.keyboard.press('Enter')
    }
    const pause = () => (touch ? page.tap('#menu') : page.keyboard.press('p'))
    const drive = (frames) => page.evaluate((frames) => window.drive(frames), frames)
    const snapshot = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)))
    const hud = () =>
      page.evaluate(() =>
        ['zone', 'stage', 'wave', 'left', 'hp', 'boon', 'note', 'cd', 'dash', 'power'].map(
          (id) => document.getElementById(id).textContent
        )
      )
    await load()
    assert.deepEqual(await snapshot(), saves)
    if (touch) {
      await page.tap('#go')
      await drive([{ pulse: true }, {}, {}])
    }
    const campaign = await hud()
    await pause()
    await press('sortie')
    assert.deepEqual(
      await page.evaluate(() => {
        const m = document.getElementById('modal')
        return [
          m.scrollWidth <= m.clientWidth + 1,
          m.querySelectorAll('.kit').length,
          m.getAnimations({ subtree: true }).length,
        ]
      }),
      [true, 2, 0]
    )
    await page.keyboard.press('Escape')
    await press('sortie')
    await press(kit)
    await page.waitForSelector('#hud')
    if (touch) {
      await page.keyboard.press('Escape')
      assert.equal(await page.isVisible('#modal'), true)
      assert.match(await page.textContent('#modal-heading'), /Вылазка · 1\/3/)
      await page.keyboard.press('Escape')
      assert.equal(await page.isVisible('#modal'), false)
      await page.tap('#boon')
    } else await page.keyboard.press('j')
    assert.match(await page.textContent('.arena-guide'), new RegExp(KITS[kit].name))
    await press('back')
    await pause()
    assert.equal(
      await page
        .locator('dialog [data-act="shop"],dialog [data-act="login"],dialog [data-act="map"]')
        .count(),
      0
    )
    await press('leave')
    await press('back')
    await press('play')
    const stages = []
    let tally = 0
    for (const [i, level] of ROUTE.entries()) {
      assert.match(await page.textContent('#stage'), new RegExp('Вылазка ' + (i + 1) + '/3 · №' + level))
      assert.equal(await page.textContent('#hp'), '100')
      const { frames, s } = routeInputs(level, kit, touch)
      const { bosses, warning } = await drive(frames)
      if (level === 9) assert.ok(warning)
      if (level === 10) assert.deepEqual(bosses, ['Титан', 'Ярость титана'])
      const last = i === ROUTE.length - 1
      tally += s.relics.tally
      assert.equal(await page.textContent('#modal-heading'), last ? 'Вылазка пройдена' : 'Арена пройдена')
      assert.equal(await page.locator('.stage-list p').count(), i + 1)
      assert.match(await page.textContent('.stage-list p:last-child'), new RegExp('Здоровье ' + s.hp + '$'))
      assert.ok((await page.textContent('#modal')).includes(KITS[kit].tally + ': ' + tally))
      assert.deepEqual(await snapshot(), saves)
      stages.push({ level, hp: s.hp, tally: s.relics.tally, seconds: Math.ceil(s.elapsed) })
      const total = stages.reduce((sum, stage) => sum + stage.seconds, 0)
      assert.ok((await page.textContent('#modal')).includes('Всего: ' + total + ' с'))
      if (!last) {
        if (!i) {
          await press('leave')
          await press('back')
        }
        await press('nextStage')
      }
    }
    await press('leave')
    assert.deepEqual(await hud(), campaign)
    assert.equal(await page.isVisible('#splash'), !touch)
    if (touch) {
      await press('play')
      await drive([{}])
      await pause()
    } else await pause()
    await press('sortie')
    await press(kit)
    if (!touch) {
      await drive(Array.from({ length: 300 }, () => ({})))
      assert.equal(await page.textContent('#modal-heading'), 'Вылазка прервана')
      assert.match(await page.textContent('#modal'), /Пройдено 0\/3/)
      await press('retry')
      assert.equal(await page.textContent('#hp'), '100')
      assert.match(await page.textContent('#stage'), /Вылазка 1\/3/)
      assert.equal(await page.textContent('#zone'), KITS[kit].name)
    }
    await pause()
    await press('leave')
    await press('leave')
    if (!touch) await pause()
    await press('sortie')
    await press(kit)
    await load()
    assert.equal(await page.isVisible('#splash'), true)
    assert.deepEqual(await snapshot(), saves)
    console.log(JSON.stringify({ touch, kit, stages }))
  } finally {
    await page.close()
  }
}
try {
  await exercise('aegis', false)
  await exercise('spark', true)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
