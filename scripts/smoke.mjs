import { launchBrowser } from './browser.mjs'
import { readFile, mkdir } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { fresh } from '../src/campaign.js'

const browser = await launchBrowser()
const errors = []
async function open(mode, { viewport = { width: 1280, height: 720 }, seed = null, client = 'ok' } = {}) {
  const page = await browser.newPage({ viewport, hasTouch: true, reducedMotion: 'reduce' })
  page.setDefaultTimeout(16000)
  page.on('pageerror', (e) => errors.push(mode + ' ' + e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(mode + ' ' + m.text().slice(0, 200))
  })
  if (seed)
    await page.addInitScript((s) => localStorage.setItem('sunrift_v1:browser', JSON.stringify(s)), seed)
  const offline = mode === 'offline'
  const zip = offline
    ? { 'index.html': await readFile('release/Sunrift.html') }
    : unzipSync(await readFile('release/' + mode + '.zip'))
  if (!offline) assert.ok('index.html' in zip)
  if (mode === 'vk')
    await page.addInitScript(() => {
      window.vkCalls = []
      window.addEventListener('message', (e) => {
        const { handler, params, type } = e.data
        if (type !== 'vk-connect') return
        window.vkCalls.push(handler)
        window.postMessage(
          {
            type: handler + 'Result',
            data: { request_id: params.request_id, keys: [], first_name: 'Марина', result: true },
          },
          '*'
        )
      })
    })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    const file = url.pathname.slice(1)
    if (mode.startsWith('yandex') && file === 'sdk.js')
      return route.fulfill({
        contentType: 'text/javascript',
        body: `
      window.calls=[]; window.events={}
      window.YaGames={init:async()=>({
        on:(k,fn)=>window.events[k]=fn,
        features:{LoadingAPI:{ready:()=>calls.push('ready')},GameplayAPI:{start:()=>calls.push('start'),stop:()=>calls.push('stop')}},
        auth:{openAuthDialog:async()=>{if(window.cancelLogin)throw new Error('Cancel');localStorage.auth='true'}},
        getPlayer:async()=>({getUniqueID:()=>localStorage.auth?'123':'guest',getName:()=>'Кира',
          isAuthorized:()=>!!localStorage.auth,
          getData:async()=>localStorage.auth?structuredClone(window.account||{}):{},
          setData:async(snapshot)=>{
            if(localStorage.auth)window.account={...window.account,...structuredClone(snapshot)}
            calls.push('save')
          }}),
        getPayments:async()=>{calls.push('payments');return {
          getCatalog:async()=>[{id:'sunfire',price:'75 ЯН'}],
          getPurchases:async()=>localStorage.owned?[{productID:'sunfire'}]:[],
          purchase:async({id})=>{localStorage.owned='yes';return {productID:id}}
        }},
        adv:{showRewardedVideo:({callbacks:c})=>{if(window.earn)c.onRewarded();c.onClose()}}
      })}
    `,
      })
    if (url.hostname === 'test.invalid' && zip[file])
      return route.fulfill({
        body: Buffer.from(zip[file]),
        contentType: {
          html: 'text/html; charset=utf-8',
          js: 'text/javascript',
          css: 'text/css',
          webp: 'image/webp',
          woff2: 'font/woff2',
          svg: 'image/svg+xml',
        }[file.split('.').pop()],
      })
    errors.push('Unexpected request: ' + url.href.slice(0, 150))
    return route.abort()
  })
  await page.goto('https://test.invalid/index.html?vk_user_id=23&vk_client=' + client)
  await page.waitForSelector('#go:enabled')
  return page
}
const act = (name) => '[data-act="' + name + '"]'
async function checkHud(page, level) {
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [480, 300],
    [360, 360],
    [350, 360],
    [360, 350],
    [320, 320],
  ]) {
    await page.setViewportSize({ width, height })
    const issues = await page.evaluate((level) => {
      // Примеряем длинные подписи на копии HUD, не трогая состояние боя.
      const game = document.querySelector('#game').cloneNode(true)
      game.style.visibility = 'hidden'
      document.body.append(game)
      const get = (id) => game.querySelector('#' + id)
      try {
        const ids = [
          'menu',
          'zone',
          'stage',
          'wave',
          'left',
          'life',
          'compass',
          'dash',
          'pulse',
          'stick',
          'aim',
          'note',
        ]
        const errors = []
        if (!get('stage').textContent.includes(String(level).padStart(2, '0'))) errors.push('arena')
        get('note').textContent = 'Печать · Импульс готов'
        if (level % 5 === 0) {
          ids.push('boss', 'power')
          get('boss').hidden = false
          get('boss').querySelector('span').textContent = 'Ярость титана'
          get('power').textContent = 'Сила ×2 · 6'
          get('dash').textContent = 'Рывок · 3 с'
          get('boon').textContent = 'Усиление'
        }
        const boxes = ids.map((id) => {
          const el = get(id)
          if (id === 'aim') {
            const box = el.getBoundingClientRect()
            const ring = -parseFloat(getComputedStyle(el, '::before').top)
            return new DOMRect(box.x - ring, box.y - ring, box.width + 2 * ring, box.height + 2 * ring)
          }
          if (id !== 'note') return el.getBoundingClientRect()
          const text = document.createRange()
          text.selectNodeContents(el)
          return text.getBoundingClientRect()
        })
        boxes.forEach((a, i) => {
          if (
            !a.width ||
            !a.height ||
            a.left < 0 ||
            a.top < 0 ||
            a.right > innerWidth ||
            a.bottom > innerHeight
          )
            errors.push(ids[i])
          for (let j = 0; j < i; j++) {
            const b = boxes[j]
            if (a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom)
              errors.push(ids[i] + ' / ' + ids[j])
          }
        })
        return errors
      } finally {
        game.remove()
      }
    }, level)
    assert.deepEqual(issues, [], 'HUD ' + level + ' ' + width + '×' + height + ': ' + issues.join(', '))
  }
}
try {
  await mkdir('release/screens', { recursive: true })
  const page = await open('offline', { viewport: { width: 1060, height: 640 } })
  await page.screenshot({ path: 'release/screens/gameplay.jpg', quality: 92 })

  await page.tap('#go')
  await page.waitForSelector('#hud')
  await page.tap('#pulse')
  await page.waitForFunction(
    () =>
      document.querySelector('#cd').textContent.includes('с') &&
      document.querySelector('#left').textContent !== 'Врагов 5'
  )
  await page.click('#menu')
  await page.click(act('map'))
  assert.equal(await page.locator('.levels button:enabled').count(), 1)
  await page.click(act('back'))
  await page.click(act('play'))
  await page.close()
  // На третьей арене герой начинает внутри святилища.
  const shrine = await open('web', {
    viewport: { width: 390, height: 844 },
    seed: { ...fresh(), level: 3, stars: [1, 1] },
  })
  await shrine.evaluate(() => document.fonts.ready)
  const scene = shrine.locator('#scene')
  const still = await scene.screenshot()
  await shrine.waitForTimeout(240)
  assert.ok(still.equals(await scene.screenshot()), 'Reduced motion: idle arena should be still')
  await shrine.emulateMedia({ reducedMotion: 'no-preference' })
  await shrine.waitForTimeout(240)
  assert.ok(!still.equals(await scene.screenshot()), 'Idle animation should resume')
  await shrine.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await shrine.textContent('#boon'), 'Импульс')
  await shrine.setViewportSize({ width: 360, height: 360 })
  await shrine.tap('#go')
  const claim = await shrine.waitForFunction(() => {
    const note = document.querySelector('#note')
    if (note.textContent !== 'Печать · Импульс готов') return
    const aim = document.querySelector('#aim')
    const ringTop = aim.getBoundingClientRect().top + parseFloat(getComputedStyle(aim, '::before').top)
    return { bottom: note.getBoundingClientRect().bottom, ringTop }
  })
  const { bottom, ringTop } = await claim.jsonValue()
  assert.ok(bottom < ringTop, 'Shrine message overlaps the reticle at 360×360')
  await shrine.waitForFunction(() => document.getElementById('stage').textContent.includes('◆ 1/1'))
  assert.equal(await shrine.textContent('#boon'), '')
  assert.equal(await shrine.isVisible('#boon'), false)
  await checkHud(shrine, 3)
  await shrine.close()
  for (const level of [75, 150]) {
    const arena = await open('web', {
      viewport: { width: 320, height: 568 },
      seed: { ...fresh(), level, stars: Array(level - 1).fill(3) },
    })
    await arena.tap('#go')
    await arena.evaluate(() => document.fonts.ready)
    assert.match(await arena.textContent('#zone'), /Буря/)
    await checkHud(arena, level)
    await arena.close()
  }
  console.log('Shrine hint and claim, mobile HUD and reduced motion OK')
  const late = await open('web', {
    viewport: { width: 390, height: 844 },
    seed: { ...fresh(), level: 160, stars: Array(159).fill(3) },
  })
  assert.match(await late.textContent('#stage'), /160/)
  await late.tap('#go')
  await late.waitForTimeout(360)
  await late.screenshot({ path: 'release/screens/mobile.jpg', quality: 88 })
  await late.close()
  console.log('Offline and web builds OK')
  for (const [mode, client] of [
    ['vk', 'vk'],
    ['vk', 'ok'],
    ['yandex-ads', 'ya'],
    ['yandex', 'ya'],
  ]) {
    const p = await open(mode, { client, viewport: { width: 672, height: 384 } })
    const click = (name) => p.click(act(name))
    await p.click('#menu')
    if (mode === 'vk') {
      assert.match(await p.textContent('#who'), client === 'ok' ? /Одноклассники/ : /ВКонтакте/)
      await click('profile')
      await p.waitForFunction(() => document.querySelector('#who')?.textContent.includes('Марина'))
      await click('shop')
      await click('ad')
      await p.waitForFunction(() => window.vkCalls.includes('VKWebAppStorageSet'))
      const calls = await p.evaluate(() => window.vkCalls)
      for (const method of ['Init', 'StorageGet', 'StorageSet', 'CheckNativeAds', 'ShowNativeAds'])
        assert.ok(calls.includes('VKWebApp' + method), method)
    } else {
      await click('login')
      await p.waitForSelector('dialog', { state: 'hidden' })
      await p.click('#menu')
      assert.match(await p.textContent('#who'), /Кира/)
      await click('shop')
      await click('ad')
      await p.waitForFunction(() =>
        document.querySelector('dialog').textContent.includes('Просмотр не завершён')
      )
      assert.match(await p.textContent('dialog p'), /^0 /)
      await p.evaluate(() => (window.earn = true))
      await click('ad')
      await p.waitForFunction(() => window.account?.sunrift_v1?.credits === 40)
      const calls = await p.evaluate(() => window.calls)
      assert.ok(calls.includes('ready'))
      assert.equal(calls.includes('payments'), mode === 'yandex')
    }
    await p.waitForFunction(() => document.querySelector('dialog p')?.textContent.startsWith('40 '))
    if (mode === 'yandex') {
      await click(4)
      await p.waitForFunction(() => localStorage.owned)
      await p.reload()
      await p.waitForSelector('#go:enabled')
      await p.click('#menu')
      await click('shop')
      assert.match(await p.textContent(act(4)), /Выбрано/)
    } else assert.equal(await p.locator(act(4)).count(), 0)
    await p.close()
    console.log(mode, client, 'mock platform OK')
  }
  assert.deepEqual(errors, [])
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
}
