import { once } from 'node:events'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

// Проверяем именно извлечённую поставку, без БД, внешних провайдеров и настроек разработчика.
const { application } = await import(pathToFileURL(resolve(process.argv[2], 'server/http.js')))
const server = application({
  VK_DATABASE: ':memory:',
  WEB_ENABLE: '1',
  WEB_DOCUMENTS: 'confirmed',
  WEB_PRIVACY_TEXT: 'Проверка политики',
  WEB_TERMS_TEXT: 'Проверка условий',
  RK_MODE: 'off',
})
server.listen(0, '127.0.0.1')
try {
  await once(server, 'listening')
  for (const [path, marker] of [
    ['/shop', 'Новые продажи отключены'],
    ['/privacy', 'Проверка политики'],
    ['/terms', 'Проверка условий'],
  ]) {
    const url = 'http://127.0.0.1:' + server.address().port + path
    const response = await fetch(url)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('set-cookie'), null)
    assert.ok((await response.text()).includes(marker))
    assert.equal((await fetch(url, { method: 'HEAD' })).status, 200)
  }
  console.log('API archive: isolated startup + public shop / privacy / terms OK')
} finally {
  server.close()
}
