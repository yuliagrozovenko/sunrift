import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
const manifest = await readFile('release/SHA256SUMS.txt', 'utf8')
const expected = new Set([
  'web.zip',
  'vk.zip',
  'vk-paid.zip',
  'vk-cloud.zip',
  'ok.zip',
  'ok-paid.zip',
  'site.zip',
  'yandex.zip',
  'yandex-ads.zip',
  'yandex-restore.zip',
  'Sunrift.html',
])
for (const line of manifest.trim().split(/\r?\n/)) {
  const [hash, name] = line.split('  ')
  assert.ok(expected.delete(name), 'Unexpected or duplicate entry ' + name)
  const bytes = await readFile('release/' + name)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), hash, name)
  const offline = name.endsWith('.html')
  const files = offline ? { 'index.html': bytes } : unzipSync(bytes)
  assert.ok(files['index.html']?.length, name + ' / index.html')
  const html = Buffer.from(files['index.html'])
  const code = Object.entries(files)
    .filter(([path]) => path.endsWith('.js') || path.endsWith('.html'))
    .map(([, data]) => Buffer.from(data))
  const includes = (marker) => code.some((file) => file.includes(marker))
  const yandex = name.startsWith('yandex')
  assert.equal(html.includes('/sdk.js'), yandex, name + ': Yandex SDK')
  for (const method of ['YaGames', 'getPlayer', 'showRewardedVideo'])
    assert.equal(includes(method), yandex, name + ': ' + method)
  for (const method of ['getPayments', 'getPurchases', 'consumePurchase'])
    assert.equal(
      includes(method),
      name === 'yandex.zip' || name === 'yandex-restore.zip',
      name + ': ' + method
    )
  assert.equal(includes('getCatalog'), name === 'yandex.zip', name + ': catalog')
  const vk = ['vk.zip', 'vk-paid.zip', 'vk-cloud.zip', 'ok.zip', 'ok-paid.zip'].includes(name)
  assert.equal(includes('vk-connect'), vk, name + ': VK Bridge')
  assert.equal(includes('web-start'), name === 'site.zip', name + ': external login')
  assert.equal(includes('auth.robokassa.ru'), name === 'site.zip', name + ': Robokassa')
  assert.equal(html.includes('property="og:image"'), name === 'site.zip', name + ': preview')
  for (const image of ['snippet.png', 'icon.png', 'favicon.png']) {
    assert.equal(!!files[image]?.length, name === 'site.zip', name + ': ' + image)
    if (name === 'site.zip')
      assert.ok(
        Buffer.from(files[image]).equals(
          await readFile((image === 'icon.png' ? 'promo/' : 'promo/social/') + image)
        )
      )
  }
  if (!vk) assert.ok(!includes('VKWebAppShowOrderBox'), name + ': VK order box')
  if (offline) continue
  assert.ok(files['licenses.txt']?.length, name + ' / licenses.txt')
  const notice = Buffer.from(files['licenses.txt']).toString('utf8')
  for (const dependency of ['@vkontakte/vk-bridge', '@swc/helpers'])
    assert.equal(notice.includes(dependency), vk, name + ': ' + dependency)
  for (const path of Object.keys(files)) {
    assert.ok(
      !/(^|\/)(?:\.env[^/]*|\.git|server|node_modules)(?:\/|$)|\.(?:sqlite|db|map)(?:$|-)/i.test(path),
      'Unexpected file in ' + name + ': ' + path
    )
  }
}
assert.deepEqual([...expected], [])
console.log('Release hashes, structure and SDK modes OK')
