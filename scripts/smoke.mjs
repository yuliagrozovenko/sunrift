import { launchBrowser } from './browser.mjs'
import { readFile, mkdir } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { fresh } from '../src/campaign.js'

const browser = await launchBrowser()
const errors = []
async function open(
  mode,
  {
    viewport = { width: 1280, height: 720 },
    seed = null,
    client = 'ok',
    hasTouch = true,
    observeAudio = false,
  } = {}
) {
  const page = await browser.newPage({ viewport, hasTouch, reducedMotion: 'reduce' })
  page.setDefaultTimeout(16000)
  if (observeAudio)
    await page.addInitScript(() => {
      const Context = AudioContext
      window.AudioContext = class extends Context {
        constructor(...args) {
          super(...args)
          window.observedAudio = this
        }
      }
    })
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
        if (handler === 'VKWebAppInit') {
          window.postMessage(
            {
              type: 'VKWebAppUpdateConfig',
              data: { insets: { top: 44, bottom: 28, left: 0, right: 0 } },
            },
            '*'
          )
        }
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
      window.calls=[]; window.events={};window.languageReads=[]
      document.documentElement.lang='und'
      window.YaGames={init:async()=>({
        environment:{ i18n: {get lang(){window.languageReads.push([window.calls.length,document.getElementById('stage')?.textContent||'']);return '${mode === 'yandex' ? 'ru' : 'en'}'}}},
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
        adv:{showRewardedVideo:({callbacks:c})=>{if(window.holdAd){window.pendingAd=c;return};if(window.earn)c.onRewarded();c.onClose()}}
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
async function checkTitle(page) {
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [
    [320, 320],
    [360, 360],
    [568, 320],
    [720, 540],
    [800, 600],
    [390, 844],
    [1060, 640],
  ]) {
    await page.setViewportSize({ width, height })
    const overlaps = await page.evaluate(() => {
      // Сам h1 занимает всю ширину. Сравниваем именно наклонные строки с соседними элементами.
      const range = document.createRange()
      range.selectNodeContents(document.querySelector('#splash h1'))
      const lines = [...range.getClientRects()].filter((r) => r.width && r.height)
      if (!lines.length) return ['missing title']
      return ['menu', 'zone', 'stage', 'wave', 'left', 'go', 'controls'].filter((id) => {
        const b = document.getElementById(id).getBoundingClientRect()
        return lines.some((a) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom)
      })
    })
    assert.deepEqual(overlaps, [], 'Title ' + width + '×' + height + ': ' + overlaps.join(', '))
  }
}
async function checkHud(page, level, insets) {
  const options = { level, insets }
  const sizes = insets
    ? [
        [360, 640],
        [320, 320],
        [480, 300],
        [568, 320],
        [640, 360],
      ]
    : [
        [320, 568],
        [568, 320],
        [480, 300],
        [360, 360],
        [350, 360],
        [360, 350],
        [320, 320],
      ]
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    const issues = await page.evaluate(({ level, insets }) => {
      const { top = 0, bottom = 0, left = 0, right = 0 } = insets || {}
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
        if (level % 5 === 0 || insets) {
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
            if (
              Math.abs(box.x + box.width / 2 - innerWidth / 2) > 0.5 ||
              Math.abs(box.y + box.height / 2 - innerHeight / 2) > 0.5
            )
              errors.push('aim center')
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
            a.left < left ||
            a.top < top ||
            a.right > innerWidth - right ||
            a.bottom > innerHeight - bottom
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
    }, options)
    assert.deepEqual(issues, [], 'HUD ' + level + ' ' + width + '×' + height + ': ' + issues.join(', '))
  }
}
async function setInsets(page, insets, type = 'VKWebAppUpdateInsets') {
  await page.evaluate(({ type, insets }) => window.postMessage({ type, data: { insets } }, '*'), {
    type,
    insets,
  })
  await page.waitForFunction((insets) => {
    const style = document.documentElement.style
    return Object.entries(insets).every(([k, n]) => style.getPropertyValue('--inset-' + k) === n + 'px')
  }, insets)
}
async function checkBounds(page, selector, { top, bottom, left = 0, right = 0 }) {
  const box = await page.locator(selector).boundingBox()
  const { width, height } = page.viewportSize()
  assert.ok(
    box &&
      box.y >= top &&
      box.y + box.height <= height - bottom &&
      box.x >= left &&
      box.x + box.width <= width - right,
    selector + ' inside VK insets'
  )
}
async function checkGuidePause(page) {
  const snapshot = () =>
    page.evaluate(() => ({
      hud: ['stage', 'wave', 'left', 'hp', 'cd', 'dash', 'power', 'note'].map(
        (id) => document.getElementById(id).textContent
      ),
      save: Object.entries(localStorage).filter(([key]) => key.startsWith('sunrift_v1')),
    }))
  const before = await snapshot()
  await page.waitForTimeout(380)
  assert.deepEqual(await snapshot(), before, 'Guide must pause the fight and not write progress')
  assert.deepEqual(
    await page.locator('#modal').evaluate((modal) => {
      const rect = modal.getBoundingClientRect()
      const back = modal.querySelector('.guide-back').getBoundingClientRect()
      const gear = modal.querySelector('.guide-gear').getBoundingClientRect()
      return [
        rect.top >= 0 && rect.left >= 0 && rect.bottom <= innerHeight && rect.right <= innerWidth,
        modal.scrollWidth <= modal.clientWidth + 1,
        back.height >= 44 && back.bottom <= rect.bottom,
        innerWidth !== 320 || innerHeight !== 320 || gear.bottom <= rect.bottom,
        modal.getAnimations({ subtree: true }).length,
      ]
    }),
    [true, true, true, true, 0],
    'Guide fits compact screens and does not animate'
  )
}

async function checkGuideKeyboard() {
  const page = await open('yandex-ads', {
    hasTouch: false,
    observeAudio: true,
    viewport: { width: 800, height: 600 },
  })
  try {
    const calls = () => page.evaluate(() => window.calls)
    await page.keyboard.press('j')
    assert.match(await page.textContent('#modal-heading'), /Журнал арены/)
    assert.equal(await page.locator(':focus').textContent(), 'К заставке')
    assert.deepEqual(await calls(), ['ready'])
    await page.keyboard.press('Escape')
    await page.waitForSelector('#modal', { state: 'hidden' })
    assert.equal(await page.isVisible('#splash'), true)
    assert.equal(await page.isVisible('#hud'), false)
    await page.locator('#menu').focus()
    await page.keyboard.press('Enter')
    assert.equal(await page.textContent('#modal-heading'), 'Солнечный разлом')
    assert.deepEqual(await calls(), ['ready'])
    await page.keyboard.press('Escape')
    await page.waitForSelector('#modal', { state: 'hidden' })
    await page.evaluate(() => document.activeElement?.blur())
    await page.keyboard.press('Enter')
    await page.waitForSelector('#hud')
    assert.deepEqual(await calls(), ['ready', 'start'])
    await page.waitForFunction(() => window.observedAudio?.state === 'running')
    await page.locator('#boon').focus()
    await page.keyboard.press('Space')
    assert.match(await page.textContent('#modal-heading'), /Журнал арены/)
    await checkGuidePause(page)
    await page.waitForFunction(() => window.observedAudio?.state === 'suspended')
    assert.deepEqual(await calls(), ['ready', 'start', 'stop'])
    await page.evaluate(() => {
      window.events.game_api_pause()
      window.events.game_api_resume()
    })
    assert.deepEqual(await calls(), ['ready', 'start', 'stop'])
    await page.keyboard.press('Escape')
    await page.waitForSelector('#modal', { state: 'hidden' })
    assert.deepEqual(await calls(), ['ready', 'start', 'stop', 'start'])
    await page.keyboard.press('p')
    await page.waitForSelector('#modal')
    await page.locator(act('guide')).focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    assert.equal(await page.textContent('#modal-heading'), 'Солнечный разлом')
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.act), 'guide')
    assert.deepEqual(await calls(), ['ready', 'start', 'stop', 'start', 'stop'])
    await page.click(act('shop'))
    await page.evaluate(() => (window.holdAd = true))
    await page.click(act('ad'))
    await page.waitForFunction(() => !!window.pendingAd)
    assert.equal(await page.evaluate(() => window.observedAudio?.state), 'suspended')
    await page.evaluate(() => window.pendingAd.onClose())
    await page.waitForFunction(() =>
      document.querySelector('#modal').textContent.includes('Просмотр не завершён')
    )
    assert.equal(await page.evaluate(() => window.observedAudio?.state), 'suspended')
    assert.deepEqual(await calls(), ['ready', 'start', 'stop', 'start', 'stop'])
  } finally {
    await page.close()
  }
}

try {
  await mkdir('release/screens', { recursive: true })
  const page = await open('offline', { viewport: { width: 1060, height: 640 } })
  await checkTitle(page)
  await page.screenshot({ path: 'release/screens/gameplay.jpg', quality: 92 })

  await page.tap('#go')
  await page.waitForSelector('#hud')
  await page.tap('#pulse')
  await page.waitForFunction(
    () =>
      document.querySelector('#cd').textContent.includes('с') &&
      document.querySelector('#left').textContent !== 'Врагов 5'
  )
  await page.setViewportSize({ width: 320, height: 320 })
  assert.equal(await page.locator('#boon').getAttribute('aria-label'), 'Усиление. Открыть журнал арены')
  await page.tap('#boon')
  assert.equal(await page.textContent('#modal-heading'), 'Журнал арены')
  assert.match(await page.textContent('.guide-shrine'), /Двойной урон лучом не менее 4 с/)
  await checkGuidePause(page)
  await page.tap('.guide-back')
  await page.waitForSelector('#modal', { state: 'hidden' })
  // На первой арене автоатака завершает волну без движения героя.
  const preview = await page.waitForFunction(
    () => {
      const boon = document.querySelector('#boon.preview')
      const note = document.querySelector('#note')
      if (!boon || !note.textContent.startsWith('Волна через')) return
      const aim = document.querySelector('#aim')
      const ring = aim.getBoundingClientRect().top + parseFloat(getComputedStyle(aim, '::before').top)
      return [
        boon.textContent,
        document.querySelector('#left').textContent,
        note.getBoundingClientRect().bottom < ring,
      ]
    },
    null,
    { timeout: 45000 }
  )
  assert.deepEqual(await preview.jsonValue(), ['Лечение', 'Врагов 0', true])
  await page.waitForFunction(() => document.querySelector('#wave').textContent === 'Волна 2 / 2')
  assert.equal(await page.textContent('#boon:not(.preview)'), 'Лечение')
  assert.doesNotMatch(await page.textContent('#note'), /Волна через/)
  console.log('Mobile shrine preview and wave transition OK')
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
  assert.equal(await shrine.textContent('#boon'), 'Журнал')
  assert.equal(await shrine.isVisible('#boon'), true)
  await shrine.tap('#boon')
  assert.match(await shrine.textContent('.guide-shrine'), /Печать на этой волне уже получена/)
  await checkGuidePause(shrine)
  await shrine.tap('.guide-back')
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
  const campaign = await open('web', {
    viewport: { width: 320, height: 320 },
    seed: { ...fresh(), level: 160, stars: Array(160).fill(2), medals: [160], credits: 5200 },
  })
  await campaign.click('#menu')
  await campaign.click(act('map'))
  assert.equal(await campaign.locator('.levels button:enabled').count(), 16)
  for (const width of [320, 228]) {
    // Такую же свободную ширину оставляют боковые панели VK/ОК.
    await campaign.setViewportSize({ width, height: 320 })
    const targets = await campaign.evaluate(() => {
      const dialog = document.getElementById('modal')
      const controls = dialog.querySelectorAll('.pages button, .levels button, #chapterJump')
      return [
        dialog.scrollWidth <= dialog.clientWidth + 1,
        controls.length,
        [...controls].every((el) => {
          const box = el.getBoundingClientRect()
          return box.width >= 44 && box.height >= 44 && el.scrollWidth <= el.clientWidth + 1
        }),
      ]
    })
    assert.deepEqual(targets, [true, 19, true], 'Map control size at width ' + width)
  }
  await campaign.setViewportSize({ width: 320, height: 320 })
  await campaign.selectOption('#chapterJump', '26')
  assert.equal(await campaign.locator('#chapterJump option').count(), 27)
  assert.equal(await campaign.locator('.chapterRange').textContent(), 'Арены 481–500')
  assert.equal(await campaign.locator('.levels button:disabled').count(), 20)
  assert.match(await campaign.textContent('#modal'), /Знаки солнца · 1 \/ 500/)
  assert.equal(await campaign.evaluate(() => document.activeElement?.id), 'chapterJump')
  await campaign.selectOption('#chapterJump', '10')
  assert.equal(await campaign.locator('.chapterRange').textContent(), 'Арены 161–180')
  assert.equal(await campaign.locator('.levels button:enabled').count(), 1)
  await campaign.click(act('161'))
  assert.equal(await campaign.textContent('#zone'), 'Соль и лазурь')
  assert.equal(
    await campaign.evaluate(() => JSON.parse(localStorage.getItem('sunrift_v1:browser:expedition')).level),
    161
  )
  assert.equal(
    await campaign.evaluate(() => JSON.parse(localStorage.getItem('sunrift_v1:browser')).level),
    160
  )
  await campaign.reload()
  await campaign.waitForSelector('#go:enabled')
  assert.match(await campaign.textContent('#stage'), /Арена 161/)
  await campaign.evaluate(() => document.fonts.ready)
  const vista = campaign.locator('#scene')
  const staticFrame = await vista.screenshot()
  assert.ok(
    staticFrame.equals(await vista.screenshot()),
    'Expedition decorations move despite reduced motion'
  )
  await campaign.emulateMedia({ reducedMotion: 'no-preference' })
  await campaign.waitForTimeout(180)
  assert.ok(!staticFrame.equals(await vista.screenshot()), 'Expedition animation does not resume')
  await campaign.emulateMedia({ reducedMotion: 'reduce' })
  await campaign.tap('#go')
  await checkHud(campaign, 161)
  await campaign.close()
  console.log('Expedition map, safe legacy import, 161 reload and reduced motion OK')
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
  await checkGuideKeyboard()
  console.log('Field guide keyboard, touch, freeze and SDK pause transitions OK')
  console.log('Offline and web builds OK')
  for (const [mode, client] of [
    ['vk', 'vk'],
    ['vk', 'ok'],
    ['yandex-ads', 'ya'],
    ['yandex-restore', 'ya'],
    ['yandex', 'ya'],
  ]) {
    const p = await open(mode, { client, viewport: { width: 672, height: 384 } })
    const click = (name) => p.click(act(name))
    const insets = client === 'vk' ? { top: 44, bottom: 28 } : { top: 64, bottom: 40 }
    if (mode === 'vk') {
      assert.equal(
        await p.evaluate(() => document.documentElement.style.getPropertyValue('--inset-top')),
        '44px'
      )
      await setInsets(p, insets)
      await checkBounds(p, '#controls', insets)
      await p.tap('#go')
      await checkHud(p, 1, insets)
    }
    await p.click('#menu')
    if (mode === 'vk') {
      await checkBounds(p, '#modal', insets)
      const side = client === 'vk' ? { left: 48, right: 0 } : { left: 0, right: 48 }
      const rotated = { top: 0, bottom: 0, ...side }
      await setInsets(p, rotated)
      await checkBounds(p, '#modal', rotated)
      await checkHud(p, 1, rotated)
      await p.setViewportSize({ width: 360, height: 640 })
      await setInsets(p, insets, 'VKWebAppUpdateConfig')
      await checkBounds(p, '#modal', { ...side, ...insets })
      assert.match(await p.textContent('#who'), client === 'ok' ? /Одноклассники/ : /ВКонтакте/)
      await click('profile')
      await p.waitForFunction(() => document.querySelector('#who')?.textContent.includes('Марина'))
      await click('shop')
      await checkBounds(p, '#modal', { ...side, ...insets })
      await setInsets(p, { top: 0, bottom: 0, left: 0, right: 0 })
      assert.equal(await p.locator('html[data-vk-insets]').count(), 0)
      await click('ad')
      await p.waitForFunction(() => window.vkCalls.includes('VKWebAppStorageSet'))
      const calls = await p.evaluate(() => window.vkCalls)
      for (const method of ['Init', 'StorageGet', 'StorageSet', 'CheckNativeAds', 'ShowNativeAds'])
        assert.ok(calls.includes('VKWebApp' + method), method)
    } else {
      assert.deepEqual(await p.evaluate(() => window.languageReads), [[0, '']])
      assert.equal(await p.getAttribute('html', 'lang'), 'ru')
      assert.ok(await p.evaluate(() => !window.calls.includes('payments')))
      if (mode === 'yandex-restore') await p.evaluate(() => (localStorage.owned = 'yes'))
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
      await p.waitForFunction(() => window.account?.sunrift_v1_x?.credits === 40)
      const calls = await p.evaluate(() => window.calls)
      assert.ok(calls.includes('ready'))
      assert.equal(calls.includes('payments'), mode !== 'yandex-ads')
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
    } else if (mode === 'yandex-restore') {
      assert.equal(await p.locator('#price,[data-cost]').count(), 0)
      await click('restore')
      assert.match(await p.textContent(act(4)), /Выбрать/)
    } else assert.equal(await p.locator(act(4)).count(), 0)
    await p.close()
    console.log(mode, client, 'mock platform OK')
  }
  assert.deepEqual(errors, [])
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
}
