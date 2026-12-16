import { launchBrowser } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { createService, digest } from '../server/service.js'
import { identity } from '../server/identity.js'
import { site } from '../server/web.js'

// Перехват всех адресов до открытия страницы. Провайдер, касса и БД исключительно учебные.
const cfg = {
  VK_DATABASE: ':memory:',
  WEB_ENABLE: '1',
  WEB_LOGIN: '1',
  WEB_ORIGIN: 'https://test.invalid',
  WEB_YANDEX_ID: 'd'.repeat(32),
  WEB_YANDEX_SECRET: 'demo-client',
  WEB_OK_LOGIN: '1',
  WEB_VK_ID: '345',
  RK_MODE: 'test',
  RK_LOGIN: 'example',
  RK_TEST_PASSWORD1: 'demo-one',
  RK_TEST_PASSWORD2: 'demo-two',
  RK_TEST_PROFILE: 'a'.repeat(64),
  RK_PRICES: '{"sunfire":99,"void_crown":80}',
}
const files = unzipSync(await readFile('release/site.zip'))
const service = createService(cfg, { web: site(cfg) })
const auth = identity(cfg, service, {
  providerFetch: async (url) => {
    if (url === 'https://oauth.yandex.ru/token') return Response.json({ access_token: 'demo' })
    assert.equal(url, 'https://login.yandex.ru/info?format=json')
    return Response.json({ client_id: cfg.WEB_YANDEX_ID, psuid: 'user-1' })
  },
})
const browser = await launchBrowser()
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(16000)
  page.on('pageerror', (err) => errors.push(err.message))
  let cookie = '',
    form,
    flows = 0,
    calls = 0
  const headers = () => ({
    headers: { origin: cfg.WEB_ORIGIN, host: 'test.invalid', cookie },
    method: 'POST',
  })
  const out = {
    setHeader(name, value) {
      if (name === 'Set-Cookie')
        cookie = [value]
          .flat()
          .map((x) => x.split(';')[0])
          .join('; ')
    },
  }
  await page.route('**/*', async (r) => {
    const req = r.request(),
      url = new URL(req.url()),
      path = url.pathname.slice(1) || 'index.html'
    try {
      if (url.origin === 'https://oauth.yandex.ru') {
        assert.equal(path, 'authorize')
        assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
        const hash = await auth.callback(
          { ...headers(), method: 'GET' },
          out,
          'yandex',
          new URLSearchParams({ state: url.searchParams.get('state'), code: 'local' })
        )
        flows++
        return r.fulfill({
          body:
            '<!doctype html><meta http-equiv="refresh" content="0;url=' + cfg.WEB_ORIGIN + '/' + hash + '">',
          contentType: 'text/html',
        })
      }
      if (url.origin === 'https://auth.robokassa.ru') {
        assert.equal(req.method(), 'POST')
        form = Object.fromEntries(new URLSearchParams(req.postData()))
        return r.fulfill({ body: '<!doctype html><title>demo checkout</title>', contentType: 'text/html' })
      }
      assert.equal(url.origin, cfg.WEB_ORIGIN)
      if (path.startsWith('api/game/')) {
        calls++
        const body = req.postDataJSON(),
          method = path.slice(9),
          token = req.headers().authorization?.slice(7)
        const result = auth.api(headers(), out, method, body, token) ?? service.api(method, body, token)
        if (body.create) cfg.RK_TEST_PROFILE = digest(result.key)
        return r.fulfill({ json: result })
      }
      assert.ok(files[path], path)
      return r.fulfill({
        body: Buffer.from(files[path]),
        contentType: {
          html: 'text/html; charset=utf-8',
          js: 'text/javascript',
          css: 'text/css',
          woff2: 'font/woff2',
          svg: 'image/svg+xml',
          png: 'image/png',
        }[path.split('.').pop()],
      })
    } catch (e) {
      errors.push(path + ' ' + e.message)
      return r.abort()
    }
  })
  const click = (key) => page.click('[data-act="' + key + '"]')
  const shop = async () => {
    await page.waitForSelector('#go:enabled')
    await page.click('#menu')
    await click('shop')
  }
  const screen = async () => {
    await page.evaluate(() => document.fonts.ready)
    assert.ok(await page.locator('dialog').evaluate((n) => n.scrollWidth <= n.clientWidth + 1))
  }
  await page.goto(cfg.WEB_ORIGIN + '/?vk_client=ok')
  await shop()
  assert.equal(calls, 0)
  assert.equal(await page.locator('#enter-code').count(), 0)
  await page.goto(cfg.WEB_ORIGIN)
  const preview = await page.evaluate(async () => {
    const result = []
    for (const selector of ['link[rel=icon]', 'link[rel=apple-touch-icon]', 'meta[property="og:image"]']) {
      const tag = document.querySelector(selector)
      const image = new Image()
      image.src = tag.href || tag.content
      await image.decode()
      result.push([new URL(image.src).origin, image.naturalWidth, image.naturalHeight])
    }
    return result
  })
  assert.deepEqual(preview, [
    [cfg.WEB_ORIGIN, 32, 32],
    [cfg.WEB_ORIGIN, 512, 512],
    [cfg.WEB_ORIGIN, 1120, 630],
  ])
  assert.equal(
    await page.locator('meta[name=description]').getAttribute('content'),
    JSON.parse(await readFile('promo/listing.ru.json', 'utf8')).short
  )
  await shop()
  await screen()
  await click('id-yandex')
  await page.getByText('Сначала подтвердите согласие на вход', { exact: true }).waitFor()
  assert.equal(flows, 0)
  await click('create')
  await page.waitForSelector('#receipt-mail')
  await screen()
  await page.fill('#receipt-mail', 'abc@example.invalid')
  await page.check('#receipt-consent')
  await click('effect')
  await page.getByText('Сначала сохраните личный код или привяжите способ входа', { exact: true }).waitFor()
  assert.equal(form, undefined)
  await page.check('#login-confirm')
  await click('id-yandex')
  await page.getByText('Подключено: Яндекс ID', { exact: true }).waitFor()
  await click('effect')
  await page.getByText('Укажите почту для чека и подтвердите отправку', { exact: true }).waitFor()
  assert.equal(form, undefined)
  await page.fill('#receipt-mail', 'abc@example.invalid')
  await page.check('#receipt-consent')
  await Promise.all([page.waitForURL('https://auth.robokassa.ru/**'), click('effect')])
  const { InvId, Shp_order, OutSum, IsTest, Email, Receipt } = form
  assert.deepEqual([OutSum, IsTest, Email], ['80.00', '1', 'abc@example.invalid'])
  assert.equal(JSON.parse(decodeURIComponent(Receipt)).items[0].sum, 80)
  await page.goto(cfg.WEB_ORIGIN + '/#store')
  await page.waitForSelector('[data-cost="void_crown"]')
  const SignatureValue = digest([OutSum, InvId, cfg.RK_TEST_PASSWORD2, 'Shp_order=' + Shp_order].join(':'))
  const result = { InvId, OutSum, Shp_order, IsTest, SignatureValue }
  for (let n = 0; n < 2; n++) assert.equal(service.webResult(result), 'OK' + InvId)
  await click('restore')
  await page.getByText('Выключить эффект', { exact: true }).waitFor()
  await Promise.all([page.waitForEvent('load'), click('logout')])
  await shop()
  await page.waitForSelector('#enter-code')
  assert.equal(await page.locator('[data-act=effect]').count(), 0)
  await page.check('#login-confirm')
  await click('id-yandex')
  await page.getByText('Выключить эффект', { exact: true }).waitFor()
  assert.equal(await page.locator('[data-act=reveal]').count(), 0)
  assert.equal(flows, 2)
  await screen()
  assert.deepEqual(errors, [])
  console.log(
    'Site ZIP: social isolation, opt-in, link, test form, return before ResultURL, retry, restore via ID, 320px OK'
  )
} finally {
  if (errors.length) console.error(errors)
  service.close()
  await browser.close()
}
