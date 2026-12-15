import test from 'node:test'
import assert from 'node:assert/strict'
import { storage, vk, yandex } from '../src/platform.js'
import { fresh } from '../src/campaign.js'

test('failed VK startup releases an early pause and detaches the bridge listener', async () => {
  let listener
  const events = []
  const bridge = {
    subscribe(fn) {
      listener = fn
    },
    unsubscribe(fn) {
      assert.equal(fn, listener)
      listener = null
    },
    async send() {
      listener({ detail: { type: 'VKWebAppViewHide' } })
      throw Error('offline')
    },
  }
  await assert.rejects(
    vk(bridge, new URLSearchParams(), (key, paused) => events.push([key, paused])),
    /offline/
  )
  assert.equal(listener, null)
  assert.deepEqual(events, [
    ['sdk', true],
    ['sdk', false],
  ])
})

function setup(t, write, { entries = new Map(), platform = {}, failCache = false } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const restore = []
  for (const name of ['window', 'document', 'localStorage']) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name)
    const value =
      name === 'localStorage'
        ? {
            getItem: (key) => entries.get(key) ?? null,
            setItem: (key, v) => {
              if (failCache && key.endsWith(':expedition')) throw Error('Storage write failed')
              entries.set(key, v)
            },
            removeItem: (key) => entries.delete(key),
          }
        : new EventTarget()
    Object.defineProperty(globalThis, name, { value, configurable: true })
    restore.push(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    )
  }
  Object.assign(platform, { identity: 'test', write })
  const store = storage(platform)
  t.after(() => {
    store.dispose()
    for (const reset of restore) reset()
  })
  return store
}
const settle = () => new Promise((resolve) => setImmediate(resolve))
test('transient cloud errors retry twice at most and never after disposal', async (t) => {
  let attempts = 0
  const store = setup(t, async () => {
    attempts++
    throw new Error('offline')
  })
  store.persist(true)
  await settle()
  for (let n = 0; n < 4; n++) {
    t.mock.timers.tick(10000)
    await settle()
  }
  assert.equal(attempts, 3)
  store.persist(true)
  await settle()
  store.dispose()
  t.mock.timers.tick(10000)
  window.dispatchEvent(new Event('pagehide'))
  assert.equal(attempts, 4)
})
test('newest snapshot wins even if an earlier write fails in flight', async (t) => {
  const seen = []
  let reject
  const store = setup(t, async (state) => {
    seen.push(state.sound)
    if (seen.length === 1)
      return new Promise((_, fail) => {
        reject = fail
      })
  })
  store.persist(true)
  store.persist(true)
  store.state.sound = false
  store.persist(true)
  assert.deepEqual(seen, [true])
  reject(new Error('offline'))
  await settle()
  t.mock.timers.tick(1700)
  await settle()
  assert.deepEqual(seen, [true, false])
})

const originalKey = 'sunrift_v1'
const extendedKey = 'sunrift_v1_x'
const before = { ...fresh(), updated: 1, level: 160, stars: Array(160).fill(2), credits: 3214, medals: [160] }
const expanded = { ...before, updated: 3, level: 350, stars: Array(349).fill(3), medals: [160, 330, 340] }
const fallback = { ...fresh(), updated: 50, credits: 0 }

test('a late write from the old local client cannot replace the migrated cloud campaign', async (t) => {
  const localKey = originalKey + ':test'
  const entries = new Map([[localKey, JSON.stringify(fallback)]])
  const seen = []
  const store = setup(t, (state) => seen.push(state), {
    entries,
    platform: { journeyLoaded: true, remote: expanded },
  })
  assert.equal(store.state.level, 350)
  store.persist(true)
  await settle()
  assert.equal(JSON.parse(entries.get(localKey)).level, 1)
  assert.equal(JSON.parse(entries.get(localKey + ':expedition')).level, 350)
  assert.equal(seen[0].level, 350)
})

test('an absent new remote key cannot reset the existing local campaign', (t) => {
  const entries = new Map([[originalKey + ':test:expedition', JSON.stringify(expanded)]])
  const store = setup(t, undefined, { entries, platform: { remote: fallback } })
  assert.equal(store.state.level, 350)
})

test('an unrecognized local campaign is left untouched and cannot rewrite the legacy cloud record', async (t) => {
  const extendedLocal = originalKey + ':test:expedition'
  const entries = new Map([[extendedLocal, 'unknown format']])
  let writes = 0
  const store = setup(t, () => writes++, { entries, platform: { remote: fallback } })
  assert.equal(store.blockedLocal, true)
  store.persist(true)
  await settle()
  assert.equal(entries.get(extendedLocal), 'unknown format')
  assert.equal(writes, 0)
})

const legacyLocal = originalKey + ':test'
const modernLocal = legacyLocal + ':expedition'
const reread = legacyLocal + ':reread'
const full = {
  ...fresh(),
  level: 500,
  stars: Array(499).fill(3),
  medals: [3, 499],
  credits: 4500,
  updated: 1500,
  owned: [0, 1],
  run: { wave: 2 },
}
const fixtures = () =>
  new Map([
    [legacyLocal, JSON.stringify(before)],
    [modernLocal, JSON.stringify(full)],
    [reread, '1'],
  ])
const goodRemote = { ...full, level: 490, credits: 4600, updated: 1600 }

for (const [name, profile] of [
  [
    'short modern campaign',
    { journeyLoaded: true, remote: { ...goodRemote, stars: Array(489).fill(3), medals: [3, 489] } },
  ],
  ['empty managed campaign', { server: true, remote: null, revision: 0 }],
  ['empty managed campaign with a Bridge fallback', { server: true, remote: goodRemote, revision: 0 }],
  ['invalid modern campaign', { journeyLoaded: true, remote: { v: 42 } }],
  ['legacy-only campaign', { journeyLoaded: false, remote: goodRemote }],
  ['missing medal', { journeyLoaded: true, remote: { ...goodRemote, medals: [3] } }],
  ['decreased stars', { journeyLoaded: true, remote: { ...goodRemote, stars: [2, ...full.stars.slice(1)] } }],
  ['lost active run', { journeyLoaded: true, remote: { ...goodRemote, run: null } }],
  ['lost equipment', { journeyLoaded: true, remote: { ...goodRemote, owned: [0] } }],
  ['outdated balance', { journeyLoaded: true, remote: { ...goodRemote, updated: 1499 } }],
]) {
  test('a requested reread keeps both save copies and refuses writes for ' + name, async (t) => {
    const entries = fixtures()
    let writes = 0
    let withdrawals = 0
    const platform = { ...profile, withdraw: async () => ++withdrawals }
    const store = setup(t, () => writes++, { entries, platform })
    assert.equal(store.awaitingSync, true)
    assert.equal(platform.conflict, true)
    assert.deepEqual(store.state, full)
    store.state.credits++
    store.persist(true)
    window.dispatchEvent(new Event('pagehide'))
    assert.equal(await platform.transfer(), false)
    await settle()
    assert.deepEqual(entries, fixtures())
    assert.equal(writes, 0)
    assert.equal(withdrawals, 0)
  })
}

for (const server of [false, true])
  test(
    'a confirmed complete ' + (server ? 'managed' : 'modern') + ' reread adopts the authoritative balance',
    (t) => {
      const entries = fixtures()
      const platform = { server, revision: 4, journeyLoaded: !server, remote: goodRemote }
      const store = setup(t, () => {}, { entries, platform })
      assert.equal(store.awaitingSync, false)
      assert.deepEqual(store.state, goodRemote)
      assert.equal(entries.has(reread), false)
      assert.deepEqual(JSON.parse(entries.get(legacyLocal)), before)
      assert.deepEqual(
        JSON.parse(entries.get(modernLocal)),
        server ? { ...goodRemote, serverRevision: 4 } : goodRemote
      )
    }
  )

test('a failed local write during confirmed reread preserves the flag and both originals', async (t) => {
  const entries = fixtures()
  let writes = 0
  const platform = { journeyLoaded: true, remote: goodRemote }
  const store = setup(t, () => writes++, { entries, platform, failCache: true })
  assert.equal(store.awaitingSync, true)
  store.persist(true)
  await settle()
  assert.equal(writes, 0)
  assert.deepEqual(entries, fixtures())
  assert.deepEqual(store.state, full)
})

test('a newly uncertain transfer makes the current session read-only immediately', async (t) => {
  const entries = fixtures()
  entries.delete(reread)
  let writes = 0
  const platform = { journeyLoaded: true, remote: full, withdraw: async () => true }
  const store = setup(t, () => writes++, { entries, platform })
  platform.reread()
  assert.equal(store.awaitingSync, true)
  assert.equal(entries.get(reread), '1')
  store.persist(true)
  assert.equal(await platform.transfer(), false)
  await settle()
  assert.equal(writes, 0)
  assert.deepEqual(entries, fixtures())
})

test('Yandex imports the old profile once, isolates new progress and blocks an invalid new snapshot', async () => {
  const cloud = { [originalKey]: before }
  const player = {
    getUniqueID: () => '42',
    isAuthorized: () => true,
    getData: async (keys) =>
      Object.fromEntries(keys.filter((k) => Object.hasOwn(cloud, k)).map((k) => [k, cloud[k]])),
    setData: async (data) => Object.assign(cloud, data),
  }
  const ysdk = { YaGames: { init: async () => ({ getPlayer: async () => player }) } }
  const open = () => yandex(ysdk, false, () => {})
  const first = await open()
  assert.deepEqual(first.remote, before)
  await first.write(expanded)
  assert.deepEqual(cloud[originalKey], before)
  assert.deepEqual(cloud[extendedKey], expanded)
  cloud[originalKey] = fallback
  assert.deepEqual((await open()).remote, expanded)
  cloud[extendedKey] = { v: 42 }
  const unusable = await open()
  assert.equal(unusable.progressUnavailable, true)
  assert.equal(unusable.write, undefined)
  assert.notEqual(unusable.journeyLoaded, true)
})

test('Yandex uses its original receipt key and moves reserve and campaign in the same simulated write', async () => {
  const reserveKey = originalKey + '_reserve'
  const cloud = { [originalKey]: before, [extendedKey]: expanded, [reserveKey]: { balance: 200, seen: [] } }
  const writes = []
  const player = {
    getUniqueID: () => '42',
    isAuthorized: () => true,
    getData: async (keys) =>
      Object.fromEntries(keys.filter((k) => Object.hasOwn(cloud, k)).map((k) => [k, cloud[k]])),
    setData: async (data, flush) => {
      writes.push({ data, flush })
      Object.assign(cloud, data)
    },
  }
  const YaGames = {
    init: async () => ({
      getPlayer: async () => player,
      getPayments: async () => ({ getPurchases: async () => [], getCatalog: async () => [] }),
    }),
  }
  const platform = await yandex({ YaGames }, true, () => {})
  assert.equal(platform.reserve, 200)
  const state = structuredClone(platform.remote)
  assert.equal(await platform.withdraw(state), true)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].flush, true)
  assert.deepEqual(Object.keys(writes[0].data).sort(), [extendedKey, reserveKey].sort())
  assert.equal(cloud[reserveKey].balance, 100)
  assert.deepEqual(cloud[originalKey], before)
  assert.equal(cloud[extendedKey].level, 350)
  assert.equal(cloud[extendedKey].credits, expanded.credits + 100)
})

test('VK and OK import a legacy slot, then protect the new slot from old writes and malformed cloud data', async () => {
  for (const client of ['vk', 'ok']) {
    const cloud = new Map([[originalKey, JSON.stringify(before)]])
    const bridge = {
      subscribe() {},
      async send(method, data) {
        if (method === 'VKWebAppStorageGet') {
          assert.deepEqual(data.keys, [originalKey, extendedKey])
          return { keys: data.keys.map((key) => ({ key, value: cloud.get(key) ?? '' })) }
        }
        if (method === 'VKWebAppStorageSet') cloud.set(data.key, data.value)
        return { result: true }
      },
    }
    const open = () => vk(bridge, new URLSearchParams({ vk_user_id: 42, vk_client: client }), () => {})
    const first = await open()
    assert.deepEqual(first.remote, before)
    await first.write(expanded)
    assert.equal(JSON.parse(cloud.get(originalKey)).level, 160)
    cloud.set(originalKey, JSON.stringify(fallback))
    assert.deepEqual((await open()).remote, expanded)
    cloud.set(extendedKey, 'bad')
    const unusable = await open()
    assert.equal(unusable.progressUnavailable, true)
    assert.equal(unusable.write, undefined)
    assert.notEqual(unusable.journeyLoaded, true)
  }
})
