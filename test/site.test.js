import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { request } from 'node:http'
import { createHash } from 'node:crypto'
import { application } from '../server/http.js'
import { createService, digest } from '../server/service.js'
import { site } from '../server/web.js'
import { fresh } from '../src/campaign.js'

const settings = {
  VK_DATABASE: ':memory:',
  WEB_ENABLE: '1',
  WEB_LOGIN: '1',
  WEB_ORIGIN: 'https://test.invalid',
  WEB_VK_ID: '123',
  WEB_OK_LOGIN: '1',
  WEB_YANDEX_ID: '9'.repeat(32),
  WEB_YANDEX_SECRET: 'local-fixture',
  WEB_SELLER: 'Студия <тест>',
  WEB_SUPPORT: 'help@example.invalid',
}
async function fixture(t, overrides = {}) {
  let now = 1800000000000,
    challenge = '',
    uid = '54'
  const server = application(
    { ...settings, ...overrides },
    {
      clock: () => now,
      providerFetch: async (url, init) => {
        if (url === 'https://login.yandex.ru/info?format=json') {
          assert.equal(init.headers.authorization, 'OAuth synthetic')
          return Response.json({ psuid: uid, client_id: settings.WEB_YANDEX_ID })
        }
        const body = init.body
        assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'), challenge)
        assert.equal(body.get('grant_type'), 'authorization_code')
        if (url === 'https://id.vk.ru/oauth2/auth') {
          assert.equal(body.get('device_id'), 'trial-device')
          assert.equal(body.get('client_id'), settings.WEB_VK_ID)
          return Response.json({ user_id: uid, access_token: 'synthetic', state: body.get('state') })
        }
        assert.equal(url, 'https://oauth.yandex.ru/token')
        assert.equal(body.get('client_secret'), settings.WEB_YANDEX_SECRET)
        return Response.json({ access_token: 'synthetic' })
      },
    }
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  function call(path, body, token, cookie = '', origin = settings.WEB_ORIGIN) {
    const headers = { host: 'test.invalid', origin, cookie, 'content-type': 'application/json' }
    if (token) headers.authorization = 'Bearer ' + token
    return new Promise((resolve, reject) => {
      const req = request(
        { hostname: '127.0.0.1', port: server.address().port, path, method: body ? 'POST' : 'GET', headers },
        (res) => {
          let result = ''
          res.setEncoding('utf8')
          res.on('data', (data) => (result += data))
          res.on('end', () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              location: res.headers.location,
              body: result.startsWith('{') ? JSON.parse(result) : result,
            })
          )
        }
      )
      req.on('error', reject)
      req.end(body ? JSON.stringify(body) : undefined)
    })
  }
  async function begin(provider, existing) {
    const a = await call(
      '/api/game/web-start',
      { provider, consent: true, action: existing ? 'link' : 'login', key: existing?.key },
      existing?.token
    )
    assert.equal(a.status, 200)
    const cookie = a.headers['set-cookie'][0]
    assert.match(cookie, /Secure; HttpOnly; SameSite=Lax/)
    const u = new URL(a.body.url)
    assert.equal(u.origin, provider === 'yandex' ? 'https://oauth.yandex.ru' : 'https://id.vk.ru')
    const p = u.searchParams
    assert.equal(p.get('provider'), provider === 'ok' ? 'ok_ru' : null)
    assert.equal(p.get('code_challenge_method'), 'S256')
    challenge = p.get('code_challenge')
    const path =
      new URL(p.get('redirect_uri')).pathname + '?code=trial&device_id=trial-device&state=' + p.get('state')
    const finish = (c = cookie.split(';')[0]) => call(path, null, null, c)
    return finish
  }
  const create = async () =>
    (await call('/api/game/web-session', { create: true, initial: { ...fresh(), credits: 56 } })).body
  return { call, create, begin, expire: () => (now += 600001), change: () => (uid = '900') }
}
test('Сайт: код → привязка без переноса игровых аккаунтов → повторный вход у другого клиента → выход', async (t) => {
  const { create, call, begin } = await fixture(t)
  const account = await create()
  assert.equal(account.profile.credits, 56)
  for (const provider of ['yandex', 'vk']) {
    const finish = await begin(provider, account)
    assert.equal((await finish()).location, '/#linked')
    assert.equal((await finish()).location, '/#login-failed')
  }
  for (const provider of ['yandex', 'ok', 'vk']) {
    const result = await (await begin(provider))()
    assert.equal(result.location, '/#signed-in')
    const cookie = result.headers['set-cookie'][1].split(';')[0]
    const session = (await call('/api/game/web-options', {}, null, cookie)).body.session
    assert.equal(session.profile.credits, 56)
    assert.equal(session.profileId, account.profileId)
    assert.deepEqual(session.linked, ['vk', 'yandex'])
    assert.equal(session.key, undefined)
    assert.equal((await call('/api/game/web-logout', {}, session.token, cookie)).status, 200)
    assert.equal((await call('/api/game/web-options', {}, null, cookie)).body.session, null)
    assert.equal((await call('/api/game/state', {}, session.token)).status, 401)
  }
  assert.equal((await call('/api/game/web-session', { key: account.key })).body.profile.credits, 56)
})
test('Сайт: неподтверждённая привязка, конфликт, другой браузер и истёкшая попытка не меняют профиль', async (t) => {
  const { call, begin, create, expire, change } = await fixture(t)
  const a = await create(),
    b = await create()
  const finish = await begin('vk', a)
  assert.equal((await finish('')).location, '/#login-failed')
  assert.equal((await finish()).location, '/#linked')
  assert.equal((await (await begin('ok', b))()).location, '/#login-failed')
  const expired = await begin('yandex', b)
  expire()
  assert.equal((await expired()).location, '/#login-failed')
  assert.equal((await call('/api/game/web-session', { key: b.key })).body.linked.length, 0)
  assert.equal(
    (
      await call(
        '/api/game/web-start',
        { provider: 'vk', action: 'link', consent: false, key: a.key },
        a.token
      )
    ).status,
    400
  )
  change()
  assert.equal((await (await begin('vk', a))()).location, '/#login-failed')
  assert.equal((await (await begin('vk'))()).location, '/#login-failed')
})
test('Витрина сайта открывается без сессии, не выдаёт личные параметры и не обещает работающий магазин', async (t) => {
  const { call } = await fixture(t)
  const page = await call('/shop')
  assert.equal(page.status, 200)
  assert.match(page.body, /Студия &lt;тест&gt;/)
  assert.match(page.body, /Новые продажи отключены/)
  assert.ok(!page.body.includes(settings.WEB_YANDEX_SECRET))
  assert.equal(page.headers['cache-control'], 'no-store')
})
test('Сайт: приостановка продаж не отменяет поздний ResultURL, повтор и восстановление покупки', (t) => {
  const cfg = {
    ...settings,
    RK_MODE: 'test',
    RK_LOGIN: 'test',
    RK_PRICES: '{"sunfire":99,"void_crown":80}',
    RK_TEST_PROFILE: 'a'.repeat(64),
    RK_TEST_PASSWORD1: 'fixture-1',
    RK_TEST_PASSWORD2: 'fixture-2',
  }
  const web = site(cfg)
  assert.throws(() => site({ ...cfg, RK_MODE: 'live' }))
  const s = createService(cfg, { web })
  t.after(() => s.close())
  const a = s.api('web-session', { create: true })
  cfg.RK_TEST_PROFILE = digest(a.key)
  const body = {
    price: 99,
    sku: 'sunfire',
    recoverySaved: true,
    consent: true,
    email: 'local@example.invalid',
  }
  const { InvId, Shp_order } = s.api('checkout', body, a.token).form
  web.offers = site({ ...cfg, RK_PAUSE_SALES: '1' }).offers
  assert.throws(() => s.api('checkout', { ...body, sku: 'void_crown', price: 80 }, a.token))
  const result = (OutSum) =>
    s.webResult({
      InvId,
      Shp_order,
      OutSum,
      IsTest: '1',
      SignatureValue: digest([OutSum, InvId, cfg.RK_TEST_PASSWORD2, 'Shp_order=' + Shp_order].join(':')),
    })
  assert.throws(() => result('99.000001'))
  assert.equal(result('99.00'), 'OK' + InvId)
  assert.equal(result('99.000000'), 'OK' + InvId)
  const state = s.api('web-session', { key: a.key }).state
  assert.deepEqual(state.owned, ['sunfire'])
  assert.deepEqual(state.prices, {})
  const row = {
    network: 'web',
    scope: 'test',
    merchant: 'test',
    sku: 'sunfire',
    item: Shp_order,
    transactionId: InvId,
    price: 99,
  }
  assert.throws(() => s.recordRefund({ ...row, merchant: 'other' }))
  assert.throws(() => s.recordRefund({ ...row, scope: 'live' }))
  assert.throws(() => s.api('recordRefund', row, a.token))
  for (let i = 0; i < 2; ++i) s.recordRefund(row)
  assert.throws(() => result('99.00'))
  assert.deepEqual(s.api('web-session', { key: a.key }).state.owned, [])
})

test('Публичные документы: нет заглушек до подтверждения и нет сеанса, утечки разметки или записи по POST', async (t) => {
  const empty = await fixture(t)
  assert.equal((await empty.call('/privacy')).status, 404)
  assert.doesNotMatch((await empty.call('/shop')).body, /href="\/terms"/)
  const approved = {
    WEB_DOCUMENTS: 'confirmed',
    WEB_PRIVACY_TEXT: 'Документ А <script>1</script>',
    WEB_TERMS_TEXT: 'Документ Б',
  }
  assert.throws(() => site({ ...settings, ...approved, WEB_DOCUMENTS: '' }))
  assert.throws(() => site({ ...settings, ...approved, WEB_TERMS_TEXT: '  ' }))
  assert.throws(() => site({ ...settings, ...approved, WEB_PRIVACY_TEXT: 'Черновик документа' }))
  const { call } = await fixture(t, approved)
  const shop = (await call('/shop')).body
  for (const path of ['/privacy', '/terms']) {
    assert.ok(shop.includes('href="' + path + '"'))
    const res = await call(path)
    assert.equal(res.status, 200)
    assert.equal(res.headers['set-cookie'], undefined)
    assert.equal(res.headers['cache-control'], 'no-store')
    assert.match(res.headers['content-security-policy'], /default-src 'none'/)
    assert.match(res.body, path === '/privacy' ? /Документ А &lt;script&gt;/ : /Документ Б/)
    assert.equal((await call(path, {})).status, 405)
  }
})
