import test from 'node:test'
import assert from 'node:assert/strict'
import { storage, vk } from '../src/platform.js'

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

function setup(t, write) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const restore = []
  for (const name of ['window', 'document', 'localStorage']) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name)
    const value = name === 'localStorage' ? { getItem: () => null, setItem: () => {} } : new EventTarget()
    Object.defineProperty(globalThis, name, { value, configurable: true })
    restore.push(() =>
      previous ? Object.defineProperty(globalThis, name, previous) : Reflect.deleteProperty(globalThis, name)
    )
  }
  const store = storage({ identity: 'test', write })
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
