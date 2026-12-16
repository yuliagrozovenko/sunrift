import { launchBrowser } from './browser.mjs'
import { unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { fresh } from '../src/campaign.js'
import { KITS, ROUTE } from '../src/sortie.js'
import { routeInputs, TICKS } from '../test/sortie-driver.js'

const browser = await launchBrowser()
const offline = { 'index.html': await readFile('release/Sunrift.html') }
const vk = unzipSync(await readFile('release/vk.zip'))
const host = 'https://sortie.invalid'
const safe = { top: 64, bottom: 40, left: 44, right: 48 }
const errors = []
const act = (id) => '[data-act="' + id + '"]'

async function checkPanel(page, insets, actions) {
  const issues = await page.evaluate(
    ({ insets, actions }) => {
      const m = document.getElementById('modal')
      const box = m.getBoundingClientRect()
      const seen = []
      const issues = []
      const within = (a, b) =>
        a.top >= b.top - 0.1 &&
        a.bottom <= b.bottom + 0.1 &&
        a.left >= b.left - 0.1 &&
        a.right <= b.right + 0.1
      if (
        !within(box, {
          top: insets.top,
          bottom: innerHeight - insets.bottom,
          left: insets.left,
          right: innerWidth - insets.right,
        })
      )
        issues.push('dialog outside safe area')
      if (m.scrollWidth > m.clientWidth + 1 || m.scrollHeight > m.clientHeight + 1)
        issues.push('dialog itself scrolls')
      if (m.getAnimations({ subtree: true }).length) issues.push('dialog animations')
      for (const id of actions) {
        const t = m.querySelector('[data-act="' + id + '"]')
        const a = t.getBoundingClientRect()
        if (a.width < 44 || a.height < 44 || !within(a, box) || t.scrollWidth > t.clientWidth + 1)
          issues.push('clipped or too small: ' + id)
        if (
          seen.some(
            (b) =>
              a.right > b.left + 0.1 &&
              a.left < b.right - 0.1 &&
              a.bottom > b.top + 0.1 &&
              a.top < b.bottom - 0.1
          )
        )
          issues.push('overlap: ' + id)
        if (document.elementFromPoint(a.x + a.width / 2, a.y + a.height / 2)?.closest('button') !== t)
          issues.push('control is covered: ' + id)
        seen.push(a)
      }
      return issues
    },
    { insets, actions }
  )
  assert.deepEqual(issues, [])
}

async function exercise(kit, touch) {
  const files = touch ? vk : offline
  const url = host + '/index.html' + (touch ? '?vk_user_id=23&vk_client=ok' : '')
  const seedKey = touch ? 'sunrift_v1:ok_23:expedition' : 'sunrift_v1:browser'
  const other = kit === 'aegis' ? 'spark' : 'aegis'
  const page = await browser.newPage({
    viewport: touch ? { width: 320, height: 320 } : { width: 640, height: 360 },
    hasTouch: touch,
    reducedMotion: touch ? 'reduce' : 'no-preference',
  })
  page.on('pageerror', (err) => errors.push(err.message))
  page.setDefaultTimeout(15000)
  try {
    await page.route('**/*', (r) => {
      const u = new URL(r.request().url())
      const file = u.pathname.slice(1)
      if (u.origin === host && files[file]) {
        return r.fulfill({
          contentType: {
            html: 'text/html; charset=utf-8',
            js: 'text/javascript',
            css: 'text/css',
            woff2: 'font/woff2',
            webp: 'image/webp',
          }[file.split('.').pop()],
          body: Buffer.from(files[file]),
        })
      }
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
      [seedKey]: JSON.stringify(seed),
      'sunrift_v1:ya:other:expedition': JSON.stringify({ ...fresh(), credits: 23 }),
      'sunrift_v1:browser:wallet': 'unrelated',
    }
    if (touch) {
      saves['sunrift_v1:ok_99:expedition'] = JSON.stringify({ ...seed, credits: 178 })
      await page.addInitScript((insets) => {
        window.vkMethods = []
        window.addEventListener('message', (e) => {
          const { type, handler, params } = e.data
          if (type !== 'vk-connect') return
          window.vkMethods.push(handler)
          if (handler === 'VKWebAppInit')
            window.postMessage(
              {
                type: 'VKWebAppUpdateConfig',
                data: { insets },
              },
              '*'
            )
          window.postMessage(
            {
              type: handler + 'Result',
              data: { request_id: params.request_id, keys: [], result: true },
            },
            '*'
          )
        })
      }, safe)
    }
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
          // После длинного синхронного повтора SwiftShader всё ещё может
          // рисовать сотни кадров. Сначала дожидаемся конца реальной очереди
          // WebGL, иначе следующая проверка DOM истекает в ожидании GPU.
          const gl = document.querySelector('#scene').getContext('webgl2')
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
          if (gl.isContextLost()) throw new Error('Lost WebGL context during sortie')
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
    const countSwitch = () => page.locator(act('switchKit')).count()
    const assertFresh = async (choice) => {
      assert.equal(await page.isVisible('#modal'), false)
      assert.match(await page.textContent('#stage'), /Вылазка 1\/3 · №2/)
      assert.equal(await page.textContent('#hp'), '100')
      assert.equal(await page.textContent('#zone'), KITS[choice].name)
      if (touch) await page.tap('#boon')
      else await page.keyboard.press('j')
      assert.match(await page.textContent('.arena-guide'), new RegExp(KITS[choice].tally + ': 0'))
      assert.equal(await countSwitch(), 0)
      await press('back')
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
      assert.equal(await page.locator('html[data-vk-insets]').count(), 1)
      assert.equal(
        await page.evaluate(() => document.documentElement.style.getPropertyValue('--inset-top')),
        '64px'
      )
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
      for (let i = 0; i < 3; i++) {
        await page.keyboard.down('Escape')
        assert.equal(await page.isVisible('#modal'), true, 'Holding Escape must not resume a sortie')
      }
      await page.keyboard.up('Escape')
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
      assert.match(
        await page.textContent('.stage-list p:last-child span:first-child'),
        new RegExp('Здоровье ' + s.hp + '$')
      )
      assert.deepEqual(
        await page.locator('.relic-count').allTextContents(),
        [...stages.map((stage) => stage.tally), s.relics.tally].map((n) => KITS[kit].tally + ': ' + n)
      )
      assert.ok((await page.textContent('#modal')).includes(KITS[kit].tally + ': ' + tally))
      assert.ok(!(await page.textContent('#modal')).includes(KITS[other].tally))
      assert.equal(await countSwitch(), Number(last))
      if (touch) await checkPanel(page, safe, last ? ['retry', 'switchKit', 'leave'] : ['nextStage', 'leave'])
      assert.deepEqual(await snapshot(), saves)
      stages.push({ level, hp: s.hp, tally: s.relics.tally, seconds: Math.ceil(s.elapsed) })
      const total = stages.reduce((sum, stage) => sum + stage.seconds, 0)
      assert.ok((await page.textContent('#modal')).includes('Всего: ' + total + ' с'))
      if (!last) {
        if (!i) {
          await press('leave')
          assert.equal(await page.textContent('#modal-heading'), 'Завершить вылазку?')
          if (touch) await checkPanel(page, safe, ['back', 'leave'])
          await press('back')
          assert.deepEqual(await page.locator('.relic-count').allTextContents(), [
            KITS[kit].tally + ': ' + s.relics.tally,
          ])
        }
        await press('nextStage')
      }
    }
    assert.equal(
      await page.textContent(act('switchKit')),
      other === 'aegis' ? 'Начать с «Оплотом»' : 'Начать с «Искрой»'
    )
    if (touch) {
      // Laid out against the real VK/OK insets at 320×320, then rotate without dismissing the report.
      const small = await page
        .locator('.sortie-report')
        .evaluate((m) => [m.scrollHeight > m.clientHeight, m.clientHeight])
      assert.ok(small[0] && small[1] > 44, 'report keeps a scrollable window on the square screen')
      await page.locator('.sortie-report').evaluate((m) => (m.scrollTop = m.scrollHeight))
      assert.ok(await page.locator('.sortie-report').evaluate((m) => m.scrollTop > 0))
      await page.setViewportSize({ width: 568, height: 320 })
      await checkPanel(page, safe, ['retry', 'switchKit', 'leave'])
      await page.setViewportSize({ width: 320, height: 320 })
      const setInsets = async (insets) => {
        await page.evaluate((insets) => {
          window.postMessage({ type: 'VKWebAppUpdateInsets', data: { insets } }, '*')
        }, insets)
        await page.waitForFunction(
          (insets) =>
            Object.entries(insets).every(
              ([key, n]) => document.documentElement.style.getPropertyValue('--inset-' + key) === n + 'px'
            ),
          insets,
          { polling: 50 }
        )
      }
      const larger = { ...safe, top: 72, bottom: 56 }
      await setInsets(larger)
      await checkPanel(page, larger, ['retry', 'switchKit', 'leave'])
      assert.ok(await page.locator('.sortie-report').evaluate((m) => m.clientHeight >= 44))
      await setInsets(safe)
      await press('switchKit')
    } else {
      assert.equal(await page.locator(':focus').getAttribute('data-act'), 'retry')
      await page.keyboard.press('Tab')
      assert.equal(await page.locator(':focus').getAttribute('data-act'), 'switchKit')
      await page.keyboard.press('Enter')
    }
    await assertFresh(other)
    const switched = routeInputs(ROUTE[0], other, touch)
    await drive(switched.frames)
    assert.equal(await page.textContent('#modal-heading'), 'Арена пройдена')
    assert.deepEqual(await page.locator('.relic-count').allTextContents(), [
      KITS[other].tally + ': ' + switched.s.relics.tally,
    ])
    assert.equal(await countSwitch(), 0)
    await press('leave')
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
      assert.deepEqual(await page.locator('.relic-count').allTextContents(), [KITS[kit].tally + ': 0'])
      await press('retry')
      await assertFresh(kit)
      const first = routeInputs(ROUTE[0], kit)
      await drive(first.frames)
      await press('nextStage')
      // Используем щит на арене 9, но перестаём атаковать. Разбор поражения
      // должен учитывать отражение и показывать оба боя, а не только победу.
      await drive([{ pulse: true }, ...Array.from({ length: 300 }, () => ({}))])
      assert.equal(await page.textContent('#modal-heading'), 'Вылазка прервана')
      assert.match(await page.textContent('#modal'), /Пройдено 1\/3/)
      assert.deepEqual(await page.locator('.relic-count').allTextContents(), [
        'Ударов отбито: 0',
        'Ударов отбито: 1',
      ])
      assert.match(await page.locator('.stage-list p').last().textContent(), /Поражение/)
      assert.equal(await page.locator('.sortie-tip').count(), 0)
      await press('switchKit')
      await assertFresh(other)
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
    if (touch)
      assert.deepEqual(await page.evaluate(() => [...new Set(window.vkMethods)].sort()), [
        'VKWebAppCheckNativeAds',
        'VKWebAppInit',
        'VKWebAppStorageGet',
      ])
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
