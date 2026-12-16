import { createHash, randomBytes } from 'node:crypto'
import { check, digest, matches, random } from './service.js'

// Связь со сторонним входом есть только у профиля сайта. Внешние токены, имена и почта не сохраняются.
const attempt = '__Host-sunrift-flow',
  login = '__Host-sunrift-id'
const header = (name, value, age) =>
  name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + age
const cookie = (req, name) => {
  const values = (req.headers.cookie || '')
    .split(';')
    .map((x) => x.trim())
    .filter((x) => x.startsWith(name + '='))
  return values.length === 1 ? values[0].slice(name.length + 1) : ''
}
export function identity(env, service, { clock = Date.now, providerFetch = fetch } = {}) {
  const clients = new Map(),
    pending = new Map()
  const origin = env.WEB_ORIGIN
  if (env.WEB_LOGIN === '1') {
    check(
      env.WEB_ENABLE === '1' && origin && new URL(origin).origin === origin && origin.startsWith('https://')
    )
    if (env.WEB_YANDEX_ID) {
      check(/^[0-9a-f]{32}$/.test(env.WEB_YANDEX_ID) && env.WEB_YANDEX_SECRET?.length >= 8)
      clients.set('yandex', env.WEB_YANDEX_ID)
    }
    if (env.WEB_VK_ID) {
      check(/^[1-9]\d{0,15}$/.test(env.WEB_VK_ID))
      clients.set('vk', env.WEB_VK_ID)
      if (env.WEB_OK_LOGIN === '1') clients.set('ok', env.WEB_VK_ID)
    }
    check(clients.size)
  }
  async function json(url, init) {
    const res = await providerFetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(6000) })
    check(res.ok, 502)
    const result = await res.json()
    check(result && !result.error, 401)
    return result
  }
  function browser(req) {
    check(clients.size && req.headers.host === new URL(origin).host, 403)
    if (req.method === 'POST') check(req.headers.origin === origin, 403)
  }
  function start(req, res, body, token) {
    browser(req)
    const client = clients.get(body.provider)
    check(client && ['login', 'link'].includes(body.action) && body.consent === true)
    const target = body.action === 'link' ? service.webTarget(token, body.key) : null
    for (const [key, f] of pending) if (f.expires <= clock()) pending.delete(key)
    check(pending.size < 1024, 429)
    const state = random(),
      browserKey = random(),
      verifier = randomBytes(48).toString('base64url')
    const issuer = body.provider === 'yandex' ? 'yandex' : 'vk'
    const redirect = origin + '/api/web/oauth/' + issuer
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: client,
      redirect_uri: redirect,
      state,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    })
    if (body.provider === 'ok') params.set('provider', 'ok_ru')
    pending.set(state, {
      client,
      issuer,
      redirect,
      target,
      verifier,
      expires: clock() + 600000,
      binding: digest(browserKey),
    })
    res.setHeader('Set-Cookie', header(attempt, browserKey, 600))
    return {
      url: (issuer === 'vk' ? 'https://id.vk.ru/authorize?' : 'https://oauth.yandex.ru/authorize?') + params,
    }
  }
  async function callback(req, res, issuer, query) {
    browser(req)
    const q = new URLSearchParams(query)
    const state = q.get('state')
    const f = pending.get(state)
    check(
      f &&
        f.expires > clock() &&
        f.issuer === issuer &&
        q.getAll('state').length === 1 &&
        matches(digest(cookie(req, attempt)), f.binding),
      401
    )
    pending.delete(state)
    const code = q.get('code')
    check(!q.has('error') && code && code.length <= 2048 && q.getAll('code').length === 1, 401)
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      code_verifier: f.verifier,
      client_id: f.client,
    })
    const vk = issuer === 'vk'
    if (vk) {
      check(q.getAll('device_id').length === 1 && q.get('device_id') && q.get('device_id').length <= 512)
      body.set('device_id', q.get('device_id'))
      body.set('state', state)
      body.set('redirect_uri', f.redirect)
    } else body.set('client_secret', env.WEB_YANDEX_SECRET)
    const result = await json(vk ? 'https://id.vk.ru/oauth2/auth' : 'https://oauth.yandex.ru/token', {
      method: 'POST',
      body,
    })
    check(typeof result.access_token === 'string' && result.access_token.length > 0, 401)
    let subject
    if (vk) {
      check(
        result.state === state &&
          (typeof result.user_id === 'string' || Number.isSafeInteger(result.user_id)),
        401
      )
      subject = String(result.user_id)
      check(/^[1-9]\d{0,19}$/.test(subject), 401)
    } else {
      const data = await json('https://login.yandex.ru/info?format=json', {
        headers: { authorization: 'OAuth ' + result.access_token },
      })
      check(data.client_id === f.client && typeof data.psuid === 'string' && data.psuid.length > 0, 401)
      subject = data.psuid
    }
    check(f.expires > clock(), 401)
    const ticket = service.webIdentity(f.target, issuer, digest(JSON.stringify([issuer, f.client, subject])))
    const cookies = [header(attempt, '', 0)]
    if (ticket) cookies.push(header(login, ticket, 43200))
    res.setHeader('Set-Cookie', cookies)
    return f.target ? '#linked' : '#signed-in'
  }
  function api(req, res, route, body, token) {
    if (route === 'web-start') return start(req, res, body, token)
    if (route === 'web-options') {
      if (!clients.size) return { providers: [], enabled: env.WEB_ENABLE === '1' }
      browser(req)
      return { providers: [...clients.keys()], session: service.webResume(cookie(req, login)) }
    }
    if (route === 'web-logout') {
      if (clients.size) browser(req)
      service.webLogout(token, cookie(req, login))
      res.setHeader('Set-Cookie', [header(login, '', 0), header(attempt, '', 0)])
      return {}
    }
  }
  return { callback, api }
}
