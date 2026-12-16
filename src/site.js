import { GAME } from './product.js'
const key = GAME + '_web_profile'
const names = { vk: 'VK ID', ok: 'ОК через VK ID', yandex: 'Яндекс ID' }
export async function connectSite(p, request) {
  p.web = true
  p.service = 'Сайт'
  const code = localStorage.getItem(key)
  p.signIn = async (value, initial) => {
    const x = await request('web-session', value ? { key: value } : { create: true, initial })
    localStorage.setItem(key, x.key)
    history.replaceState(null, '', location.pathname + '#profile')
    location.reload()
  }
  const opts = await request('web-options').catch(() => ({ providers: [] }))
  if (opts.enabled === false) {
    p.web = false
    return
  }
  let session = opts.session
  p.logout = async () => {
    await request('web-logout', {}, session?.token)
    localStorage.removeItem(key)
    history.replaceState(null, '', location.pathname)
    location.reload()
    return 'Вы вышли из профиля'
  }
  if (code) {
    try {
      session = await request('web-session', { key: code })
    } catch (e) {
      if (e.status === 401) {
        p.invalidCode = true
        return
      }
      p.web = false
      throw e
    }
    p.code = code
  }
  p.providers = opts.providers.filter((id) => Object.hasOwn(names, id))
  p.openLogin = async (provider) => {
    const action = code ? 'link' : 'login'
    const { url } = await request('web-start', { action, provider, key: code, consent: true }, session?.token)
    if (new URL(url).origin !== (provider === 'yandex' ? 'https://oauth.yandex.ru' : 'https://id.vk.ru'))
      throw Error('Login unavailable')
    location.assign(url)
    return 'Переход к поставщику входа…'
  }
  p.linked = session?.linked || []
  if (session) {
    if (!/^[a-f0-9]{64}$/.test(session.profileId)) throw Error('Invalid profile')
    p.identity = 'site_' + session.profileId + (session.state.test ? '_test' : '')
    p.authorized = true
  }
  return session
}
export function webProfile(p, actions, button, run, save) {
  let body =
    '<strong>Профиль сайта</strong><a href="/shop" target="_blank" rel="noopener noreferrer">О магазине и данных</a>'
  if (p.authorized || p.invalidCode) {
    if (p.code) {
      actions.reveal = () => {
        const el = document.getElementById('my-code')
        el.hidden = !el.hidden
        el.value = el.hidden ? '' : p.code
        if (!el.hidden) el.select()
      }
      body +=
        button('reveal', 'Личный код сайта', 'blue') +
        '<input id="my-code" aria-label="Личный код" readonly hidden><small>Код открывает доступ ко всему профилю. Сохраните его перед выходом и никому не сообщайте.</small>'
    } else
      body += p.invalidCode
        ? '<small>Код не подошёл. Выйдите, чтобы ввести другой код. Не удаляйте свою копию.</small>'
        : '<small>Вы вошли через связанный аккаунт. Управляйте привязками после входа по коду.</small>'
    actions.logout = () => run(p.logout)
    body += button('logout', 'Выйти из профиля', 'blue')
  } else {
    actions.create = () =>
      run(async () => {
        await p.signIn(null, save)
        return 'Профиль создан'
      })
    actions.enter = () =>
      run(async () => {
        const code = document.getElementById('enter-code').value.trim()
        if (!code) return 'Введите код'
        await p.signIn(code)
        return 'Профиль загружен'
      })
    body +=
      '<small>Создание профиля скопирует текущий прогресс в облако. При входе откроется прохождение аккаунта, гостевая копия останется в браузере.</small>' +
      button('create', 'Создать профиль сайта', 'blue') +
      '<input type="password" id="enter-code" autocomplete="off" placeholder="Личный код сайта" aria-label="Личный код сайта">' +
      button('enter', 'Загрузить профиль', 'blue')
  }
  if (p.linked?.length) body += '<small>Подключено: ' + p.linked.map((x) => names[x]).join(', ') + '</small>'
  if (p.providers?.length && (p.code || !p.authorized)) {
    const available = p.providers.filter((x) => !p.linked.includes(x === 'ok' ? 'vk' : x))
    if (available.length)
      body +=
        '<small>' +
        (p.code
          ? 'Привяжите способ входа для восстановления этого профиля. ОК и ВК используют один VK ID.'
          : 'Внешний вход работает только после привязки в профиле сайта. Данные игр на других площадках не переносятся.') +
        '</small><label><input id="login-confirm" type="checkbox"> Разрешаю подтвердить личность для входа на сайт</label>'
    for (const id of available) {
      const act = 'id-' + id
      actions[act] = () =>
        run(async () => {
          if (!document.getElementById('login-confirm')?.checked)
            return 'Сначала подтвердите согласие на вход'
          return p.openLogin(id)
        })
      body += button(act, (p.code ? 'Привязать: ' : 'Войти: ') + names[id], 'blue')
    }
  }
  return body
}
