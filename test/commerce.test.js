import test from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createHash, createHmac } from 'node:crypto'
import { once } from 'node:events'
import { application } from '../server/http.js'
import { createOrders } from '../server/orders.js'
import { createService } from '../server/service.js'
import { digest } from '../server/service.js'
import { site } from '../server/web.js'
import { connectYandexStore } from '../src/market.js'
import { host } from '../src/host.js'
import { ids, PRODUCT, EFFECT, BALANCE } from '../src/product.js'
import { fresh, readSave } from '../src/campaign.js'

const now = 1800000000000
const env = {
  VK_DATABASE: ':memory:',
  VK_APP_ID: '123',
  VK_SECRET: 'fixture-local-vk',
  VK_MODE: 'test',
  VK_TESTERS: 'vk:42,ok:42',
  OK_APP_ID: '234',
  OK_APP_SECRET: 'fixture-local-ok',
  OK_APP_KEY: 'public-fixture',
  VK_PRICES_VK: JSON.stringify(Object.fromEntries(ids.map((id, i) => [id, i + 1]))),
  VK_PRICES_OK: JSON.stringify(Object.fromEntries(ids.map((id, i) => [id, 7 * (i + 1)]))),
}
function launch(network = 'vk', uid = '42', ts = network === 'ok' ? now : now / 1000) {
  const p = { vk_app_id: '123', vk_client: network, vk_ts: String(ts), vk_user_id: uid }
  if (network === 'ok') Object.assign(p, { vk_ok_user_id: '91', vk_ok_app_id: '234' })
  const text = new URLSearchParams(Object.entries(p).sort()).toString()
  return text + '&sign=' + createHmac('sha256', env.VK_SECRET).update(text).digest('base64url')
}
function signed(p, ok = false) {
  const text = Object.keys(p)
    .sort()
    .map((k) => k + '=' + p[k])
    .join('')
  return {
    ...p,
    sig: createHash('md5')
      .update(text + (ok ? env.OK_APP_SECRET : env.VK_SECRET))
      .digest('hex'),
  }
}
function setup(t, settings = env, web) {
  let time = now
  const s = createService(settings, { clock: () => time, web })
  t.after(() => s.close())
  const enter = (...args) => s.api('session', { launch: launch(...args) })
  const vk = enter(),
    ok = enter('ok')
  return { s, vk, ok, enter, tick: (n) => (time += n) }
}
function vkNotice(item, extra = {}) {
  return signed({
    app_id: '123',
    user_id: '42',
    receiver_id: '42',
    item,
    order_id: '101',
    notification_type: 'get_item_test',
    ...extra,
  })
}
const okQuote = (item) =>
  signed({ notification_type: 'get_item', site: 'ok', app_id: '234', user_id: '91', receiver_id: '91', item })
const okNotice = (product_code, extra = {}) =>
  signed(
    {
      method: 'callbacks.payment',
      application_key: env.OK_APP_KEY,
      transaction_time: '2026-12-01 10:00:00',
      transaction_id: '9876543212345678910',
      uid: '91',
      product_code,
      amount: '21',
      currency: 'OK',
      ...extra,
    },
    true
  )
test('signed sessions separate networks, refuse stale launches and reject stale save revisions', (t) => {
  const { s, vk, ok, enter, tick } = setup(t)
  assert.throws(() => s.api('session', { launch: launch() + '&vk_user_id=42' }))
  assert.throws(() => enter('vk', '42', now / 1000 - 601))
  assert.throws(() => s.api('session', { launch: launch().replace('42', '43') }))
  assert.deepEqual(enter('vk', '88').state.prices, {})
  assert.throws(() => s.api('save', { revision: 0, profile: {} }, vk.token))
  const data = { profile: fresh(), revision: 0 }
  assert.equal(s.api('save', data, vk.token).revision, 1)
  assert.throws(() => s.api('save', data, vk.token), { status: 409 })
  assert.deepEqual(enter().profile, fresh())
  assert.equal(enter('ok').profile, null)
  assert.throws(() => s.api('checkout', { sku: PRODUCT, price: 7 }, vk.token))
  assert.equal(ok.state.network, 'ok')
  tick(43200001)
  assert.throws(() => s.api('state', {}, vk.token), { status: 401 })
})
test('VK confirmation, repeat delivery, transfer and refund are idempotent', (t) => {
  const { s, vk, enter } = setup(t)
  const { item } = s.api('checkout', { sku: ids[2], price: 3 }, vk.token)
  const status = (extra = {}) =>
    vkNotice(item, {
      notification_type: 'order_status_change_test',
      item_id: ids[2],
      item_price: '3',
      status: 'chargeable',
      ...extra,
    })
  assert.throws(() => s.vkCallback(status()))
  assert.throws(() => s.vkCallback(vkNotice(item, { notification_type: 'get_item' })))
  assert.equal(s.vkCallback(vkNotice(item)).response.price, 3)
  for (const extra of [{ item_price: '2' }, { item_id: EFFECT }, { order_id: '102' }, { receiver_id: '3' }])
    assert.throws(() => s.vkCallback(status(extra)))
  const paid = s.vkCallback(status())
  assert.deepEqual(s.vkCallback(status()), paid)
  assert.equal(enter().state.reserve, 100)
  const body = { profile: fresh(), revision: 0, request: 'one-unique-transfer' }
  const r = s.api('withdraw', body, vk.token)
  assert.equal(r.profile[BALANCE], fresh()[BALANCE] + 100)
  assert.deepEqual(s.api('withdraw', body, vk.token), r)
  assert.equal(enter().state.reserve, 0)
  assert.throws(() => s.api('withdraw', { ...body, request: 'two-unique-transfer', revision: 1 }, vk.token))
  const refund = status({ status: 'refunded' })
  s.vkCallback(refund)
  s.vkCallback(refund)
  assert.throws(() => s.vkCallback(status()))
  assert.equal(enter().state.reserve, -100)
})
test('OK quote cannot grant goods. Only separate callback with the correct payer and amount can', (t) => {
  const { s, ok, enter } = setup(t)
  const create = () => s.api('checkout', { sku: ids[2], price: 21 }, ok.token).item
  const item = create()
  assert.throws(() => s.okCallback(okNotice(item)))
  assert.equal(s.vkCallback(okQuote(item)).response.item_id, item)
  assert.equal(enter('ok').state.reserve, 0)
  assert.throws(() =>
    s.vkCallback(
      vkNotice(item, {
        notification_type: 'order_status_change_test',
        item_price: '21',
        status: 'chargeable',
        item_id: item,
      })
    )
  )
  for (const extra of [{ uid: '42' }, { amount: '20' }, { application_key: 'invalid' }, { currency: 'RUB' }])
    assert.throws(() => s.okCallback(okNotice(item, extra)))
  assert.throws(() => s.okCallback({ ...okNotice(item), sig: 'bad' }), { status: 401 })
  assert.equal(s.okCallback(okNotice(item)), true)
  assert.equal(s.okCallback(okNotice(item)), true)
  assert.throws(() => s.okCallback(okNotice(item, { transaction_id: '1' })))
  const other = create()
  s.vkCallback(okQuote(other))
  assert.throws(() => s.okCallback(okNotice(other)))
  assert.equal(enter('ok').state.reserve, 100)
  assert.equal(enter().state.reserve, 0)
})
test('HTTP and Bridge wait for the signed OK callback and restore the permanent purchase', async (t) => {
  const server = application(env, { clock: () => now })
  t.after(() => server.close())
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = 'http://127.0.0.1:' + server.address().port
  const original = global.fetch
  global.fetch = (url, options) => original(address + url, options)
  t.after(() => (global.fetch = original))
  const query = new URLSearchParams(launch('ok'))
  const post = (body) => fetch('/api/vk/callback', { method: 'POST', body: new URLSearchParams(body) })
  const pay = (p) => fetch('/api/ok/callback?' + new URLSearchParams(p))
  let sale
  const p = {}
  await host(
    p,
    {
      supportsAsync: async () => true,
      send: async (method, { item }) => {
        assert.equal(method, 'VKWebAppShowOrderBox')
        sale = item
        assert.equal((await (await post(okQuote(item))).json()).response.price, 14)
        return { status: 'cancel' }
      },
    },
    query,
    readSave
  )
  assert.equal(await p.buy(EFFECT), false)
  assert.equal(p.effect, false)
  const wrong = await pay({ ...okNotice(sale), sig: 'bad' })
  assert.equal(wrong.headers.get('Invocation-error'), '104')
  assert.equal(await (await pay(okNotice(sale, { amount: '14' }))).json(), true)
  assert.equal(await p.restore(), true)
  assert.equal(p.effect, true)
  assert.equal(p.offers[EFFECT], undefined)
  const a = await post(vkNotice('fake'))
  assert.ok((await a.json()).error)
})
test('OK without an order capability keeps profile and old purchases without opening new orders', async (t) => {
  const { s, ok, enter } = setup(t)
  const { item } = s.api('checkout', { sku: EFFECT, price: 14 }, ok.token)
  s.vkCallback(okQuote(item))
  assert.equal(s.okCallback(okNotice(item, { amount: '14' })), true)
  const profile = { ...fresh(), [BALANCE]: 73 }
  s.api('save', { revision: ok.revision, profile }, ok.token)
  let balance = profile[BALANCE]
  const calls = []
  const original = global.fetch
  global.fetch = async (url, options) => {
    const route = url.split('/').at(-1)
    calls.push(route)
    assert.ok(['session', 'save', 'state'].includes(route), 'Only profile operations are allowed')
    return Response.json(s.api(route, JSON.parse(options.body), options.headers.authorization?.slice(7)))
  }
  t.after(() => (global.fetch = original))
  for (const result of ['missing', 'throws', 'invalid']) {
    const client = { identity: 'test-ok' }
    const bridgeCalls = []
    await host(
      client,
      {
        supportsAsync: async (method) => {
          bridgeCalls.push(['supportsAsync', method])
          if (result === 'throws') throw Error('Bridge unavailable')
          return result === 'invalid' ? 'false' : false
        },
        send: async (method) => bridgeCalls.push(['send', method]),
      },
      new URLSearchParams(launch('ok')),
      readSave
    )
    assert.equal(client.remote[BALANCE], balance)
    assert.equal(client.effect, true)
    assert.deepEqual(client.offers, {})
    const before = calls.length
    assert.equal(await client.buy(ids[2]), false)
    assert.equal(calls.length, before)
    assert.equal(await client.restore(), true)
    assert.equal(client.effect, true)
    assert.deepEqual(client.offers, {})
    balance++
    await client.write({ ...profile, [BALANCE]: balance })
    assert.deepEqual(bridgeCalls, [['supportsAsync', 'VKWebAppShowOrderBox']])
  }
  assert.equal(enter('ok').profile[BALANCE], 76)
  assert.deepEqual(calls, Array(3).fill(['session', 'state', 'save']).flat())
})
function yandexFixture() {
  const client = { authorized: true, write() {} },
    data = {},
    calls = [],
    products = ids.map((id) => ({ id, price: '10 ЯН' })),
    receipts = []
  const player = {
    getData: async () => structuredClone(data),
    setData: async (value, flush) => {
      assert.equal(flush, true)
      Object.assign(data, structuredClone(value))
    },
  }
  const pay = {
    getCatalog: async () => products,
    getPurchases: async () => structuredClone(receipts),
    purchase: async ({ id, developerPayload }) => {
      calls.push(id)
      const row = { productID: id, purchaseToken: 'test-' + calls.length, developerPayload }
      receipts.push(row)
      return row
    },
    consumePurchase: async (token) => {
      const i = receipts.findIndex((r) => r.purchaseToken === token)
      assert.notEqual(i, -1)
      receipts.splice(i, 1)
    },
  }
  const connect = (target = client) => connectYandexStore(target, pay, player, 's', (x) => x)
  return { client, data, calls, products, receipts, pay, player, connect }
}

test('Yandex: failed recovery cannot unlock a second order or spend an unsettled reserve', async () => {
  const { client, data, calls, receipts, pay, connect } = yandexFixture()
  receipts.push({ productID: EFFECT, purchaseToken: 'owned' })
  const { consumePurchase, getPurchases } = pay
  const offline = async () => {
    throw Error('offline')
  }
  pay.consumePurchase = offline
  await connect()
  assert.equal(await client.buy(ids[2]), false)
  assert.equal(client.pending, true)
  assert.equal(data.s_reserve.balance, 100)
  pay.getPurchases = offline
  await assert.rejects(client.restore(), /offline/)
  assert.equal(client.pending, true)
  assert.equal(client.effect, true)
  assert.equal(await client.buy(ids[2]), false)
  assert.equal(await client.withdraw(fresh()), false)
  assert.deepEqual(calls, [ids[2]])
  assert.equal(data.s, undefined)
  Object.assign(pay, { consumePurchase, getPurchases })
  assert.equal(await client.restore(), true)
  assert.equal(client.reserve, 100)
  assert.deepEqual(receipts, [{ productID: EFFECT, purchaseToken: 'owned' }])
  const profile = fresh()
  assert.equal(await client.withdraw(profile), true)
  assert.equal(await client.withdraw(profile), false)
  assert.equal(profile[BALANCE], fresh()[BALANCE] + 100)
  assert.equal(data.s_reserve.balance, 0)
})

test('Yandex: price change requires another click, concurrent clicks and known rights never open a second order', async () => {
  const { client, calls, receipts, products, connect } = yandexFixture()
  await connect()
  assert.equal(client.product.price, '10 ЯН')
  products[0].price = '20 ЯН'
  assert.equal(await client.buy(PRODUCT), false)
  assert.equal(client.changed, true)
  assert.equal(client.product.price, '20 ЯН')
  assert.deepEqual(calls, [])
  assert.deepEqual(await Promise.all([client.buy(PRODUCT), client.buy(PRODUCT)]), [true, false])
  assert.equal(client.premium, true)
  assert.equal(client.product, null)
  receipts.push({ productID: EFFECT, purchaseToken: 'another-device' })
  await client.buy(EFFECT)
  assert.equal(client.effect, true)
  assert.equal(client.offers[EFFECT], undefined)
  assert.deepEqual(calls, [PRODUCT])
})

test('Yandex: an interrupted checkout and a wrong receipt require reconciliation before a retry', async () => {
  for (const reason of ['lost', 'mismatch']) {
    const { client, calls, pay, connect } = yandexFixture()
    const { purchase } = pay
    pay.purchase = async (item) => {
      const row = await purchase(item)
      if (reason === 'lost') throw Error('lost')
      return { ...row, productID: EFFECT }
    }
    await connect()
    assert.equal(await client.buy(PRODUCT), false)
    assert.equal(client.pending, true)
    assert.equal(client.premium, false)
    assert.equal(client.effect, false)
    assert.equal(await client.buy(PRODUCT), false)
    assert.equal(await client.restore(), true)
    assert.equal(client.premium, true)
    assert.equal(client.effect, false)
    assert.equal(await client.buy(PRODUCT), false)
    assert.deepEqual(calls, [PRODUCT])
  }
})

test('Yandex: absent capability or invalid price is not a sellable offer', async () => {
  const { client, pay, products, calls, connect } = yandexFixture()
  pay.consumePurchase = null
  products[0].price = '  '
  products[1].price = 20
  await connect()
  assert.deepEqual(client.offers, {})
  products[0].price = '10 ЯН'
  pay.purchase = undefined
  assert.equal(await client.restore(), true)
  assert.equal(await client.buy(PRODUCT), false)
  assert.deepEqual(client.offers, {})
  assert.deepEqual(calls, [])
})

test('Yandex: a cancel-like error is not proof of cancellation; existing rights remain', async () => {
  const { client, calls, receipts, pay, connect } = yandexFixture()
  receipts.push({ productID: EFFECT, purchaseToken: 'owned' })
  const { purchase, getPurchases } = pay
  pay.purchase = async () => {
    throw Error('cancel')
  }
  await connect()
  assert.equal(await client.buy(PRODUCT), false)
  assert.equal(client.pending, true)
  pay.getPurchases = async () => [{}]
  await assert.rejects(client.restore(), /Invalid purchases/)
  assert.equal(client.effect, true)
  assert.equal(client.pending, true)
  assert.deepEqual(calls, [])
  Object.assign(pay, { purchase, getPurchases })
  assert.equal(await client.restore(), false)
  assert.equal(client.pending, true)
  assert.equal(client.premium, false)
  assert.equal(await client.buy(PRODUCT), false)
  assert.equal(client.effect, true)
  assert.deepEqual(calls, [])
})

test('Yandex: empty or unrelated lists never release a lost order, even after restart', async () => {
  const { client, data, pay, calls, receipts, connect } = yandexFixture()
  receipts.push({ productID: EFFECT, purchaseToken: 'owned' })
  const { purchase, getPurchases } = pay
  pay.purchase = async (item) => {
    await purchase(item)
    throw Error('lost response')
  }
  await connect()
  assert.equal(await client.buy(ids[2]), false)
  const receipt = receipts.at(-1)
  pay.getPurchases = async () => []
  assert.equal(await client.restore(), false)
  assert.equal(client.effect, true)
  assert.equal(await client.buy(ids[2]), false)
  const reopened = { authorized: true, write() {} }
  await connect(reopened)
  assert.equal(reopened.pending, true)
  assert.equal(await reopened.buy(ids[2]), false)
  pay.getPurchases = async () => [
    { ...receipt, developerPayload: 'another-order' },
    { ...receipt, productID: ids[3] },
  ]
  assert.equal(await reopened.restore(), false)
  assert.equal(data.s_reserve, undefined)
  assert.deepEqual(calls, [ids[2]])
  assert.equal(data.s_order.request, receipt.developerPayload)
  assert.match(receipt.developerPayload, /^[a-f0-9-]{36}$/)
  pay.getPurchases = getPurchases
  assert.equal(await reopened.restore(), true)
  assert.equal(reopened.reserve, 100)
  assert.equal(reopened.effect, true)
  assert.equal(data.s_order, null)
  assert.equal(await reopened.restore(), true)
  assert.equal(reopened.reserve, 100)
  assert.equal(await reopened.withdraw(fresh()), true)
  assert.equal(await reopened.withdraw(fresh()), false)
  assert.deepEqual(calls, [ids[2]])
})

test('Yandex: failure to save order intent must not open the checkout', async () => {
  const { client, pay, player, calls, connect } = yandexFixture()
  player.setData = async () => {
    throw Error('offline')
  }
  await connect()
  assert.equal(await client.buy(PRODUCT), false)
  assert.deepEqual(calls, [])
  assert.equal(client.premium, false)
  assert.deepEqual(await pay.getPurchases(), [])
})

test('Yandex: a lost consume reply keeps the confirmed reserve spendable once, never auto-reorders', async () => {
  const { client, data, pay, calls, connect } = yandexFixture()
  const { consumePurchase } = pay
  pay.consumePurchase = async (token) => {
    await consumePurchase(token)
    throw Error('lost consume response')
  }
  await connect()
  assert.equal(await client.buy(ids[2]), false)
  assert.equal(data.s_order.credit, data.s_reserve.seen[0])
  assert.equal(data.s_order.credit.length, 64)
  assert.equal(JSON.stringify(data).includes('test-1'), false)
  const reopened = { authorized: true, write() {} }
  await connect(reopened)
  assert.equal(reopened.pending, true)
  assert.equal(reopened.reserve, 100)
  assert.equal(reopened.orderStatus, 'credited')
  assert.equal(await reopened.buy(ids[2]), false)
  const profile = fresh()
  assert.equal(await reopened.withdraw(profile), true)
  assert.equal(await reopened.withdraw(profile), false)
  assert.equal(profile[BALANCE], fresh()[BALANCE] + 100)
  assert.equal(await reopened.restore(), false)
  assert.equal(reopened.reserve, 0)
  assert.deepEqual(calls, [ids[2]])
})

test('Yandex: a stale wallet cannot re-credit a receipt whose grant has already been saved', async () => {
  const { client, data, pay, connect, player } = yandexFixture()
  pay.consumePurchase = async () => {
    throw Error('offline')
  }
  await connect()
  assert.equal(await client.buy(ids[2]), false)
  const confirmed = structuredClone(data)
  const { getData } = player
  player.getData = async () => ({ ...data, s_reserve: { balance: 0, seen: [] } })
  let consumed = 0
  pay.consumePurchase = async () => {
    consumed++
  }
  assert.equal(await client.restore(), false)
  assert.equal(await client.withdraw(fresh()), false)
  assert.deepEqual(data, confirmed)
  assert.equal(consumed, 0)
  player.getData = getData
  assert.equal(await client.restore(), true)
  assert.equal(consumed, 1)
  assert.equal(client.reserve, 100)
})

test('Yandex: a campaign upgrade keeps the old reserve and writes the new progress in the same transfer', async () => {
  const { client, pay } = yandexFixture()
  const seen = ['a'.repeat(64)]
  const data = { v1: { prior: true }, v1_reserve: { balance: 100, seen } }
  const writes = []
  const player = {
    getData: async (keys) => {
      assert.ok(keys.length && keys.every((k) => ['v1_reserve', 'v1_order'].includes(k)))
      return structuredClone(data)
    },
    setData: async (change, flush) => {
      writes.push({ change, flush })
      Object.assign(data, structuredClone(change))
    },
  }
  await connectYandexStore(client, pay, player, 'v2', (x) => x, 'v1')
  assert.equal(client.reserve, 100)
  const profile = fresh()
  assert.equal(await client.withdraw(profile), true)
  assert.equal(await client.withdraw(profile), false)
  assert.equal(profile[BALANCE], fresh()[BALANCE] + 100)
  assert.deepEqual(writes, [{ change: { v1_reserve: { balance: 0, seen }, v2: profile }, flush: true }])
  assert.deepEqual(data.v1, { prior: true })
  assert.equal(data.v2_reserve, undefined)
})

test('Yandex retries consumption only after a durable save and never grants one token twice', async () => {
  const p = { authorized: true, write: () => {} }
  const token = 'test-purchase'
  const data = {},
    receipt = { productID: ids[3], purchaseToken: token }
  let fault = true,
    consumed = 0
  const player = {
    getData: async () => structuredClone(data),
    setData: async (x) => {
      if (fault) throw Error('offline')
      Object.assign(data, structuredClone(x))
    },
  }
  const pay = {
    getCatalog: async () => [],
    getPurchases: async () => [receipt, { productID: EFFECT }],
    consumePurchase: async (token) => {
      assert.equal(token, receipt.purchaseToken)
      assert.equal(data.s_reserve.balance, 500)
      consumed++
      if (consumed === 1) throw Error('retry')
    },
  }
  await connectYandexStore(p, pay, player, 's', (x) => x)
  assert.equal(p.pending, true)
  assert.equal(consumed, 0)
  fault = false
  assert.equal(await p.restore(), false)
  assert.equal(await p.restore(), true)
  assert.equal(p.reserve, 500)
  assert.equal(p.effect, true)
  const state = fresh()
  assert.ok(await p.withdraw(state))
  assert.equal(data.s_reserve.balance, 400)
  assert.equal(data.s[BALANCE], fresh()[BALANCE] + 100)
  assert.equal(JSON.stringify(data).includes(token), false)
})
test('website profile and Robokassa require a signed Result, not a return from the browser', (t) => {
  const key = 'a'.repeat(32)
  const settings = {
    ...env,
    WEB_ENABLE: '1',
    RK_MODE: 'test',
    RK_LOGIN: 'example',
    RK_TEST_PASSWORD1: 'fixture-1',
    RK_TEST_PASSWORD2: 'fixture-2',
    RK_PRICES: JSON.stringify({ [PRODUCT]: 99 }),
    RK_TEST_PROFILE: digest(key),
  }
  const web = site(settings)
  const { s, enter } = setup(t, settings, web)
  assert.throws(() => s.api('web-session', { key }))
  const first = s.api('web-session', { create: true })
  settings.RK_TEST_PROFILE = digest(first.key)
  const { token } = s.api('web-session', { key: first.key })
  const details = {
    sku: PRODUCT,
    price: 99,
    email: 'test@example.invalid',
    recoverySaved: true,
    consent: true,
  }
  assert.throws(() => s.api('checkout', { ...details, recoverySaved: false }, token))
  assert.throws(() => s.api('checkout', { ...details, consent: false }, token))
  const { form } = s.api('checkout', details, token)
  const { InvId, Shp_order } = form
  assert.equal(form.IsTest, '1')
  assert.equal(s.api('checkout', details, token).form.InvId, InvId)
  assert.match(InvId, /^\d{14}$/)
  const p = { InvId, Shp_order, OutSum: '99.0000' }
  assert.throws(() => s.webResult({ ...p, SignatureValue: form.SignatureValue }))
  assert.deepEqual(s.api('state', {}, token).owned, [])
  p.SignatureValue = digest([p.OutSum, InvId, settings.RK_TEST_PASSWORD2, 'Shp_order=' + Shp_order].join(':'))
  assert.equal(s.webResult(p), 'OK' + InvId)
  assert.equal(s.webResult(p), 'OK' + InvId)
  assert.deepEqual(s.api('web-session', { key: first.key }).state.owned, [PRODUCT])
  assert.deepEqual(enter().state.owned, [])
})

test('ОК: пауза сохраняет выдачу старого заказа и не разрешает новый, смена плательщика отклоняется', (t) => {
  const cfg = { ...env }
  const { s, ok, enter } = setup(t, cfg)
  const { item } = s.api('checkout', { sku: ids[2], price: 21 }, ok.token)
  s.vkCallback(okQuote(item))
  cfg.VK_PAUSE_SALES = '1'
  assert.equal(s.okCallback(okNotice(item)), true)
  const other = new URLSearchParams(launch('ok'))
  other.delete('sign')
  other.set('vk_ok_user_id', '99')
  const test = other.toString()
  assert.throws(
    () =>
      s.api('session', {
        launch: test + '&sign=' + createHmac('sha256', env.VK_SECRET).update(test).digest('base64url'),
      }),
    { status: 401 }
  )
  assert.equal(enter('ok').state.reserve, 100)
  for (let i = 0; i < 2; i++)
    s.recordRefund({
      network: 'ok',
      scope: 'test',
      merchant: env.OK_APP_ID,
      item,
      transactionId: okNotice(item).transaction_id,
      price: 21,
      sku: ids[2],
    })
  assert.equal(enter('ok').state.reserve, 0)
  assert.throws(() => s.okCallback(okNotice(item)))
  assert.equal(enter('ok').state.reserve, 0)
  assert.deepEqual(enter('ok').state.prices, {})
  assert.throws(() => s.api('checkout', { sku: ids[2], price: 21 }, ok.token))
})

test('Яндекс: кредит уже доставлен, ответ consume или очистки потерян, сверка не создаёт новую покупку', async () => {
  for (const where of ['consume', 'clear']) {
    const { client, data, pay, player, calls, connect, receipts } = yandexFixture()
    const { consumePurchase } = pay
    const { setData } = player
    let stale
    pay.consumePurchase = async (token) => {
      stale = structuredClone(receipts[0])
      await consumePurchase(token)
      if (where === 'consume') throw Error('offline')
    }
    player.setData = async (update, flush) => {
      if (where === 'clear' && update.s_order === null) throw Error('offline')
      return setData(update, flush)
    }
    await connect()
    assert.equal(await client.buy(ids[2]), false)
    Object.assign(player, { setData })
    Object.assign(pay, { consumePurchase })
    const reopened = { authorized: true, write() {} }
    await connect(reopened)
    assert.equal(reopened.pending, true)
    assert.equal(reopened.canFinishCredit, true)
    const good = structuredClone(data)
    data.s_reserve.seen = []
    assert.equal(await reopened.finishCredit(), false)
    Object.assign(data, good)
    assert.equal(await reopened.restore(), false)
    assert.deepEqual(await Promise.all([reopened.finishCredit(), reopened.finishCredit()]), [true, false])
    assert.equal(data.s_order, null)
    assert.equal(reopened.pending, false)
    assert.deepEqual(calls, [ids[2]])
    receipts.push(stale)
    assert.equal(await reopened.restore(), true)
    assert.equal(reopened.reserve, 100)
    assert.equal(receipts.length, 0)
    assert.equal(await reopened.withdraw(fresh()), true)
    assert.equal(await reopened.withdraw(fresh()), false)
  }
})
test('Яндекс: пустого списка без подтверждённого начисления недостаточно для ручной сверки', async () => {
  const { client, pay, data, connect } = yandexFixture()
  pay.purchase = async () => {
    throw Error('lost')
  }
  await connect()
  assert.equal(await client.buy(ids[2]), false)
  assert.equal(await client.restore(), false)
  assert.equal(await client.finishCredit(), false)
  assert.ok(data.s_order.request)
  assert.equal(client.pending, true)
})

function charge(item) {
  return vkNotice(item, {
    notification_type: 'order_status_change_test',
    item_id: PRODUCT,
    item_price: '1',
    status: 'chargeable',
  })
}
for (const network of ['vk', 'ok']) {
  test(network + ': one permanent order through the entire confirmation window', (t) => {
    const { s, vk, ok, tick } = setup(t)
    const account = network === 'vk' ? vk : ok
    const price = account.state.prices[PRODUCT]
    const start = () => s.api('checkout', { sku: PRODUCT, price }, account.token)
    const { item } = start()
    // Два нажатия до запроса цены не должны создавать две покупки.
    assert.equal(start().item, item)
    const quote = network === 'ok' ? okQuote(item) : vkNotice(item)
    assert.equal(s.vkCallback(quote).response.price, price)
    tick(4500000)
    assert.throws(start, { status: 409 })
    assert.equal(s.api('state', {}, account.token).pending, false)
    assert.deepEqual(s.api('state', {}, account.token).pendingProducts, [PRODUCT])
    if (network === 'vk') s.vkCallback(charge(item))
    else s.okCallback(okNotice(item, { amount: String(price) }))
    assert.deepEqual(s.api('state', {}, account.token).owned, [PRODUCT])
    assert.throws(start, { status: 409 })
  })
  test(network + ': unquoted attempts expire but an unresolved quote never opens a duplicate', (t) => {
    const { s, vk, ok, tick } = setup(t)
    const account = network === 'vk' ? vk : ok
    const start = () =>
      s.api('checkout', { sku: PRODUCT, price: account.state.prices[PRODUCT] }, account.token)
    const first = start()
    tick(900001)
    const next = start()
    assert.notEqual(first.item, next.item)
    const quote = (item) => (network === 'ok' ? okQuote(item) : vkNotice(item))
    assert.throws(() => s.vkCallback(quote(first.item)))
    s.vkCallback(quote(next.item))
    tick(4500001)
    assert.throws(start, { status: 409 })
    const state = s.api('state', {}, account.token)
    assert.equal(state.pending, false)
    assert.equal(state.prices[PRODUCT], undefined)
    assert.ok(state.prices[EFFECT])
    if (network === 'vk') s.vkCallback(charge(next.item))
    else s.okCallback(okNotice(next.item, { amount: '7' }))
    assert.deepEqual(s.api('state', {}, account.token).owned, [PRODUCT])
  })
}
for (const [i, sku] of ids.entries()) {
  test('OK HTTP: quote, delivery, replay and isolated restore for ' + sku, async (t) => {
    const server = application(env, { clock: () => now })
    t.after(() => server.close())
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = 'http://127.0.0.1:' + server.address().port
    const post = async (route, body, token) => {
      const r = await fetch(address + '/api/game/' + route, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(token ? { authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify(body),
      })
      assert.equal(r.status, 200)
      return r.json()
    }
    const enter = (net) => post('session', { launch: launch(net) })
    const { token } = await enter('ok')
    const price = 7 * (i + 1)
    const { item } = await post('checkout', { sku, price }, token)
    const quoted = await fetch(address + '/api/vk/callback', {
      method: 'POST',
      body: new URLSearchParams(okQuote(item)),
    })
    assert.equal(quoted.status, 200)
    const { response } = await quoted.json()
    assert.equal(response.price, price)
    assert.equal(response.item_id, item)
    const initial = await post('state', {}, token)
    assert.deepEqual(initial.owned, [])
    assert.equal(initial.reserve, 0)
    const url = address + '/api/ok/callback?' + new URLSearchParams(okNotice(item, { amount: String(price) }))
    for (let n = 0; n < 2; n++) {
      const receipt = await fetch(url)
      assert.equal(receipt.status, 200)
      assert.equal(receipt.headers.has('Invocation-error'), false)
      assert.equal(await receipt.json(), true)
      const restored = (await enter('ok')).state
      assert.equal(restored.reserve, [0, 0, 100, 500][i])
      assert.deepEqual(restored.owned, i < 2 ? [sku] : [])
      const other = (await enter('vk')).state
      assert.equal(other.reserve, 0)
      assert.deepEqual(other.owned, [])
    }
  })
}
for (const paused of [true, false]) {
  test(
    paused
      ? 'Пауза закрывает новые расчёты и сохраняет старые подтверждения'
      : 'Перезапуск и смена каталога не меняют зафиксированные цены',
    (t) => {
      const dir = mkdtempSync(join(tmpdir(), 'sunrift-retry-'))
      const cfg = { ...env, VK_DATABASE: join(dir, 'fixture.sqlite') }
      let service = createService(cfg, { clock: () => now })
      t.after(() => {
        service.close()
        rmSync(dir, { recursive: true })
      })
      const enter = (net) => service.api('session', { launch: launch(net) })
      const start = (u, sku) => service.api('checkout', { sku, price: u.state.prices[sku] }, u.token).item
      const vk = enter('vk'),
        ok = enter('ok')
      const a = start(vk, PRODUCT),
        b = start(vk, EFFECT),
        c = start(ok, PRODUCT),
        d = start(ok, EFFECT)
      service.vkCallback(vkNotice(a))
      service.vkCallback(okQuote(c))
      service.close()
      const change = paused
        ? { VK_PAUSE_SALES: '1' }
        : { VK_PRICES_VK: '{"void_crown":5}', VK_PRICES_OK: '{"void_crown":35}' }
      service = createService({ ...cfg, ...change }, { clock: () => now })
      assert.throws(() => service.vkCallback(vkNotice(b, { order_id: '102' })))
      assert.throws(() => service.vkCallback(okQuote(d)))
      assert.equal(service.vkCallback(vkNotice(a)).response.price, 1)
      assert.equal(service.vkCallback(okQuote(c)).response.price, 7)
      assert.deepEqual(service.vkCallback(charge(a)), service.vkCallback(charge(a)))
      for (let n = 0; n < 2; n++) assert.equal(service.okCallback(okNotice(c, { amount: '7' })), true)
      for (const net of ['vk', 'ok']) assert.deepEqual(enter(net).state.owned, [PRODUCT])
    }
  )
}

for (const network of ['vk', 'ok']) {
  test(network + ': only reconciled terminal non-payment releases the pending permanent item', (t) => {
    const { s, vk, ok, tick } = setup(t)
    const account = network === 'ok' ? ok : vk
    const price = account.state.prices[PRODUCT],
      merchant = network === 'ok' ? env.OK_APP_ID : env.VK_APP_ID
    const start = () => s.api('checkout', { sku: PRODUCT, price }, account.token).item
    const item = start(),
      q = network === 'ok' ? okQuote(item) : vkNotice(item)
    s.vkCallback(q)
    tick(4500001)
    assert.deepEqual(s.api('state', {}, account.token).pendingProducts, [PRODUCT])
    const receipt = {
      network,
      scope: 'test',
      merchant,
      item,
      quote: q.order_id || 'ok:' + item,
      sku: PRODUCT,
      price,
      outcome: 'confirmed-unpaid',
    }
    assert.throws(() => s.recordUnpaid({ ...receipt, outcome: 'closed-window' }), { status: 409 })
    assert.throws(() => s.recordUnpaid({ ...receipt, quote: 'wrong' }), { status: 409 })
    assert.throws(start, { status: 409 })
    s.recordUnpaid(receipt)
    s.recordUnpaid(receipt)
    assert.deepEqual(s.api('state', {}, account.token).pendingProducts, [])
    assert.notEqual(start(), item)
    assert.throws(() =>
      network === 'ok' ? s.okCallback(okNotice(item, { amount: String(price) })) : s.vkCallback(charge(item))
    )
    assert.equal(s.api('state', {}, account.token).owned.length, 0)
  })
}

test('Старое и новое окно ВК не создают пересекающихся заказов на «Сердце солнца»', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sunrift-cross-'))
  const cfg = { ...env, VK_DATABASE: join(dir, 'fixture.sqlite') }
  let service
  const old = createOrders({
    appId: cfg.VK_APP_ID,
    secret: cfg.VK_SECRET,
    price: 1,
    path: cfg.VK_DATABASE,
    mode: 'test',
    now: () => now,
    market: (uid) => service.legacyMarket(uid),
  })
  service = createService(cfg, { clock: () => now, legacy: old })
  t.after(() => {
    service.close()
    old.close()
    rmSync(dir, { recursive: true })
  })
  const v = service.api('session', { launch: launch() }),
    modern = () => service.api('checkout', { sku: PRODUCT, price: 1 }, v.token).item
  const legacy = (num, extra = {}) => old.callback(vkNotice(PRODUCT, { order_id: num, ...extra }))
  assert.equal(legacy('201').response.price, 1)
  assert.equal(legacy('201').response.price, 1)
  assert.ok(legacy('202').error)
  assert.deepEqual(service.api('state', {}, v.token).pendingProducts, [PRODUCT])
  assert.throws(modern, { status: 409 })
  const cancel = {
    merchant: cfg.VK_APP_ID,
    scope: 'test',
    orderId: '201',
    receiver: '42',
    sku: PRODUCT,
    expectedPrice: 1,
    outcome: 'confirmed-unpaid',
  }
  assert.equal(old.recordUnpaid({ ...cancel, outcome: 'timeout' }), false)
  assert.equal(old.recordUnpaid(cancel), true)
  const m = modern()
  assert.ok(legacy('202').error)
  service.vkCallback(vkNotice(m))
  assert.ok(legacy('202').error)
  service.recordUnpaid({
    network: 'vk',
    scope: 'test',
    merchant: cfg.VK_APP_ID,
    item: m,
    quote: '101',
    sku: PRODUCT,
    price: 1,
    outcome: 'confirmed-unpaid',
  })
  assert.equal(legacy('202').response.price, 1)
  cfg.VK_PAUSE_SALES = '1'
  assert.ok(legacy('203').error)
  const confirm = {
    notification_type: 'order_status_change_test',
    item_id: PRODUCT,
    item_price: '1',
    status: 'chargeable',
  }
  assert.ok(legacy('201', confirm).error)
  assert.ok(legacy('202', confirm).response)
  assert.ok(legacy('202', confirm).response)
  assert.deepEqual(service.api('state', {}, v.token).owned, [PRODUCT])
})
