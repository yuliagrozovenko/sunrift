import { connectYandexStore } from './market.js'
import { fresh, readSave } from './campaign.js'
import { PRODUCT } from './product.js'
export { PRODUCT }
const key = 'sunrift_v1'
// Старый клиент записывает только sunrift_v1. Новая версия читает его для
// переноса, а все свои записи держит отдельно, даже при повторе ранней арены.
const journeyKey = key + '_x'
function loadJourney(value) {
  const state = readSave(value)
  if (!state) throw Error('Unrecognized campaign snapshot')
  return state
}
function retainsProgress(remote, local) {
  if (!local) return true
  const medals = new Set(remote.medals)
  let sameRun = local.run == null
  if (!sameRun) {
    try {
      sameRun = JSON.stringify(local.run) === JSON.stringify(remote.run)
    } catch {}
  }
  // Текущую арену можно выбирать заново. Защищаем сами достижения, покупки
  // за игровые осколки и непрозрачный черновик партии, а не положение в меню.
  return (
    remote.updated >= local.updated &&
    local.stars.every((stars, i) => remote.stars[i] >= stars) &&
    (local.medals ?? []).every((n) => medals.has(n)) &&
    local.owned.every((n) => remote.owned.includes(n)) &&
    sameRun
  )
}
function limit(promise, ms = 3500) {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('SDK timeout')), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

function basic() {
  return { identity: 'browser', ready() {}, gameplay() {}, premium: false, ad: null, product: null }
}

export async function yandex(window, paid, pause) {
  // В варианте с рекламой исключаем обработчики покупок ещё при сборке, включая повторный вход.
  const storeEnabled = import.meta.env?.MODE !== 'yandex-ads' && paid
  const sdk = await limit(window.YaGames.init())
  // Выбираем только заявленные переводы до загрузки профиля и первой арены.
  const locales = [{ lang: 'ru', service: 'Яндекс Игры' }]
  const requested = sdk.environment?.i18n?.lang
  const locale = locales.find((row) => row.lang === requested) ?? locales[0]
  if (window.document) window.document.documentElement.lang = locale.lang
  const platform = basic()
  platform.identity = 'ya'
  platform.service = locale.service
  sdk.on?.('game_api_pause', () => pause('sdk', true))
  sdk.on?.('game_api_resume', () => pause('sdk', false))
  platform.ready = () => sdk.features?.LoadingAPI?.ready()
  platform.gameplay = (active) => {
    const api = sdk.features?.GameplayAPI
    if (active) api?.start()
    else api?.stop()
  }
  if (sdk.adv?.showRewardedVideo) {
    platform.ad = () =>
      new Promise((resolve) => {
        let earned = false
        sdk.adv.showRewardedVideo({
          callbacks: {
            onRewarded: () => {
              earned = true
            },
            onClose: () => resolve(earned),
            onError: () => resolve(false),
          },
        })
      })
  }
  let player
  async function cloud() {
    const current = await limit(sdk.getPlayer())
    player = current
    platform.identity = 'ya_' + (player.getUniqueID?.() || 'guest')
    platform.authorized = player.isAuthorized?.() === true
    if (platform.authorized) platform.name = player.getName?.() || ''
    if (!platform.authorized && sdk.auth?.openAuthDialog) {
      platform.login = async () => {
        await sdk.auth.openAuthDialog()
        platform.remote = null
        platform.write = null
        platform.progressUnavailable = false
        platform.journeyLoaded = false
        platform.product = null
        platform.offers = {}
        platform.premium = platform.golden = platform.effect = false
        platform.reserve = 0
        platform.withdraw = platform.restore = platform.buy = null
        platform.conflict = platform.pending = false
        player = null
        platform.premium = false
        await cloud().catch(() => {
          player = null
          platform.authorized = false
          platform.progressUnavailable = true
          platform.identity += '_offline'
        })
        if (storeEnabled) await store().catch(() => {})
        return platform.authorized
      }
    } else platform.login = null
    const data = await limit(player.getData([key, journeyKey]))
    const present = Object.hasOwn(data, journeyKey)
    platform.remote = present ? loadJourney(data[journeyKey]) : readSave(data[key])
    platform.journeyLoaded = present
    platform.write = (state) => current.setData({ [journeyKey]: state }, true)
  }
  async function store() {
    if (!platform.authorized || !player || !platform.write || typeof player.setData !== 'function') return
    const payments = await limit(sdk.getPayments({ signed: false }))
    await connectYandexStore(platform, payments, player, journeyKey, limit, key)
  }
  await cloud().catch(() => {
    player = null
    platform.authorized = false
    platform.progressUnavailable = true
    platform.identity += '_offline'
  })
  if (storeEnabled) await store().catch(() => {})
  return platform
}

export async function vk(bridge, query, pause) {
  const platform = basic()
  const edges = ['top', 'right', 'bottom', 'left']
  function onEvent({ detail }) {
    const { type, data } = detail
    if ((type === 'VKWebAppUpdateConfig' || type === 'VKWebAppUpdateInsets') && data?.insets) {
      const root = document.documentElement
      for (const k of edges) {
        const n = data.insets[k]
        if (Number.isFinite(n) && n >= 0 && n <= 160) root.style.setProperty('--inset-' + k, n + 'px')
      }
      root.toggleAttribute(
        'data-vk-insets',
        edges.some((k) => parseFloat(root.style.getPropertyValue('--inset-' + k)) > 0)
      )
    }
    if (type === 'VKWebAppViewHide') pause('sdk', true)
    if (type === 'VKWebAppViewRestore') pause('sdk', false)
  }
  // Первый размер панелей может прийти раньше ответа на Init.
  bridge.subscribe(onEvent)
  try {
    await limit(bridge.send('VKWebAppInit'))
  } catch (error) {
    bridge.unsubscribe?.(onEvent)
    pause('sdk', false)
    throw error
  }
  let launch = {}
  const dedicatedOK = import.meta.env?.MODE === 'ok' || import.meta.env?.MODE === 'ok-paid'
  const signedHost =
    dedicatedOK || import.meta.env?.MODE === 'vk-paid' || import.meta.env?.MODE === 'vk-cloud'
  const complete = (params) =>
    [
      'sign',
      'vk_user_id',
      'vk_app_id',
      'vk_ts',
      ...(dedicatedOK ? ['vk_client', 'vk_ok_user_id', 'vk_ok_app_id'] : []),
    ].every((key) => params.get(key) && params.getAll(key).length === 1)
  if (!query.get('vk_user_id') || (signedHost && !complete(query))) {
    try {
      launch = await limit(bridge.send('VKWebAppGetLaunchParams'), 1500)
    } catch {
      /* older clients */
    }
  }
  // Нельзя составлять один подписанный запуск из фрагментов URL и Bridge.
  if (signedHost && !complete(query)) {
    const recovered = new URLSearchParams(launch)
    if (!complete(recovered)) return { ...basic(), identity: 'social-offline', progressUnavailable: true }
    query = recovered
  } else if (!signedHost && launch.sign && !query.get('sign')) query = new URLSearchParams(launch)
  const client = query.get('vk_client') || launch.vk_client || 'vk'
  const uid = String(query.get('vk_user_id') || launch.vk_user_id || '')
  const ok =
    client.startsWith('ok') || (query.get('vk_platform') || launch.vk_platform || '').startsWith('ok')
  platform.service = ok ? 'Одноклассники' : 'ВКонтакте'
  platform.authorized = /^[1-9]\d*$/.test(uid)
  platform.identity = (ok ? 'ok_' : 'vk_') + (platform.authorized ? uid : 'guest')
  // Opening the mini app already supplies a platform session. Reading the
  // display name is optional, never used to verify payments or saved progress.
  platform.profile = async () => {
    const info = await limit(bridge.send('VKWebAppGetUserInfo'))
    if (!info?.first_name) return false
    platform.name = info.first_name
    platform.authorized = true
    return true
  }
  async function cloud() {
    const { keys } = await limit(bridge.send('VKWebAppStorageGet', { keys: [key, journeyKey] }))
    const journey = keys.find((k) => k.key === journeyKey)
    // В VK пустая строка означает ключ, которому ещё не присвоили значение.
    const present = !!journey && journey.value !== ''
    platform.remote = present ? loadJourney(journey.value) : readSave(keys.find((k) => k.key === key)?.value)
    platform.journeyLoaded = present
    platform.write = (state) =>
      bridge.send('VKWebAppStorageSet', {
        key: journeyKey,
        value: JSON.stringify(state),
      })
  }
  async function ads() {
    const args = { ad_format: 'reward' }
    if (!(await limit(bridge.send('VKWebAppCheckNativeAds', args)))?.result) return
    platform.ad = async () => (await bridge.send('VKWebAppShowNativeAds', args))?.result === true
  }
  if (!signedHost)
    await Promise.allSettled([cloud().catch(() => (platform.progressUnavailable = true)), ads()])
  else {
    // Серверная версия привязана к своей сети. Нет подписи — нет связи с облаком или кассой.
    if (!query.get('sign') || dedicatedOK !== ok || client !== (ok ? 'ok' : 'vk'))
      return { ...basic(), identity: 'social-offline', progressUnavailable: true }
    await ads().catch(() => {})

    const { host } = await import('./host.js')
    // A failed signed session must not overwrite the platform or another environment.
    platform.write = null
    try {
      await host(platform, bridge, query, readSave)
      // Подписанный ВК: миграция старого Bridge-профиля только в пустой сервер той же сети, не в тестовый аккаунт.
      if (!dedicatedOK && platform.server && platform.revision === 0 && !platform.test) {
        const legacy = (await limit(bridge.send('VKWebAppStorageGet', { keys: [key, journeyKey] }))).keys
        const current = legacy.find((k) => k.key === journeyKey)?.value
        const copy = current ? loadJourney(current) : readSave(legacy.find((k) => k.key === key)?.value)
        if (copy) {
          await platform.write(copy)
          platform.remote = copy
        }
      }
      platform.progressUnavailable = false
    } catch {
      return { ...basic(), identity: 'social-offline', progressUnavailable: true }
    }
  }
  return platform
}

export async function connect(pause) {
  if (
    import.meta.env.MODE === 'site' &&
    (window.top !== window.self ||
      [...new URLSearchParams(location.search).keys()].some((k) => k === 'sign' || k.startsWith('vk_')))
  )
    return { ...basic(), identity: 'site-isolated' }
  if (import.meta.env.MODE === 'site' && window.top === window.self) {
    const p = basic()
    const { host } = await import('./host.js')
    try {
      await host(p, null, null, readSave)
    } catch {
      p.service = 'Сайт · нет связи'
    }
    return p
  }
  try {
    if (
      import.meta.env.MODE === 'yandex' ||
      import.meta.env.MODE === 'yandex-ads' ||
      import.meta.env.MODE === 'yandex-restore'
    ) {
      return await yandex(window, import.meta.env.MODE !== 'yandex-ads', pause)
    }
    if (
      import.meta.env.MODE === 'vk' ||
      import.meta.env.MODE === 'vk-paid' ||
      import.meta.env.MODE === 'vk-cloud' ||
      import.meta.env.MODE === 'ok' ||
      import.meta.env.MODE === 'ok-paid'
    ) {
      const [{ default: bridge }] = await Promise.all([
        import('@vkontakte/vk-bridge'),
        import('./vk-insets.css'),
      ])
      return await vk(bridge, new URLSearchParams(location.search), pause)
    }
  } catch (e) {
    console.warn('Игра запущена локально. Платформа недоступна.')
    return { ...basic(), identity: 'offline_' + import.meta.env.MODE, progressUnavailable: true }
  }
  return basic()
}

// Writes are serialized. While one is in flight, only retain the latest state.
export function storage(platform) {
  const localKey = key + ':' + platform.identity
  const journey = localKey + ':expedition'
  let local = null
  let blockedLocal = false
  let hasJourney = false
  let reread = false
  let awaitingSync = false
  const flag = localKey + ':reread'
  platform.reread = () => {
    awaitingSync = true
    platform.conflict = true
    try {
      localStorage.setItem(flag, '1')
    } catch {}
  }
  try {
    const raw = localStorage.getItem(journey)
    hasJourney = raw !== null
    if (hasJourney) {
      local = readSave(raw)
      blockedLocal = !local && !platform.journeyLoaded && !(platform.server && platform.remote)
    } else local = readSave(localStorage.getItem(localKey))
    reread = !!localStorage.getItem(flag)
  } catch {
    /* private browsing */
  }
  const remote = readSave(platform.remote)
  // Подписанный запуск может отдать старую запись из VK Bridge, когда
  // собственный профиль сервера пуст (ревизия 0). Она не подтверждает перевод.
  const confirmedSlot = platform.server
    ? Number.isSafeInteger(platform.revision) && platform.revision > 0
    : platform.journeyLoaded
  const recover = !!(
    reread &&
    platform.write &&
    !platform.progressUnavailable &&
    confirmedSlot &&
    remote &&
    (!hasJourney || local) &&
    retainsProgress(remote, local)
  )
  awaitingSync = reread && !recover
  if (awaitingSync) platform.conflict = true
  // Не сравниваем свежую запись старого клиента с уже перенесённой кампанией.
  const preferred = hasJourney && !platform.journeyLoaded && !platform.server ? null : remote
  const currentLocal = platform.journeyLoaded && !hasJourney && !platform.server ? null : local
  let state =
    currentLocal && (!preferred || currentLocal.updated >= preferred.updated)
      ? currentLocal
      : preferred
        ? structuredClone(preferred)
        : fresh()
  if (platform.server && remote) {
    // Retain a newer offline snapshot only if its base revision still matches.
    if (!local || platform.revision !== local.serverRevision) state = structuredClone(remote)
  }
  if (recover) state = structuredClone(remote)
  if (awaitingSync && local) state = local
  const write = blockedLocal ? null : platform.write
  let inFlight = Promise.resolve()
  const cache = () => {
    if (blockedLocal || awaitingSync) return false
    try {
      localStorage.setItem(
        journey,
        JSON.stringify(platform.server ? { ...state, serverRevision: platform.revision } : state)
      )
      return true
    } catch {
      return false
    }
  }
  if (recover) {
    // Снимаем флаг только после записи целостной замены. Второй, старый
    // слот никогда не удаляем: он принадлежит прежней версии игры.
    let restored = false
    if (cache()) {
      try {
        localStorage.removeItem(flag)
        restored = true
      } catch {}
    }
    if (!restored) {
      awaitingSync = true
      platform.conflict = true
      if (local) state = local
    }
  }
  let timer,
    pending,
    writing = false,
    retries = 0,
    disposed = false
  async function flush() {
    if (disposed || writing || !pending || platform.conflict || platform.uncertain) return
    writing = true
    clearTimeout(timer)
    const next = pending
    pending = null
    try {
      inFlight = Promise.resolve(write(next))
      await inFlight
      if (platform.server && !disposed) cache()
      retries = 0
    } catch {
      // A newer snapshot supersedes this one. Stop retrying an offline service after two retries.
      if (!pending) {
        pending = next
        retries++
      }
    } finally {
      writing = false
      if (pending && !disposed && retries <= 2) schedule()
    }
  }
  function schedule() {
    clearTimeout(timer)
    timer = setTimeout(flush, 1700 * 2 ** retries)
  }
  function persist(immediate = false) {
    if (disposed || platform.conflict || platform.uncertain) return
    state.updated = Math.max(state.updated + 1, Date.now())
    cache()
    if (!write || platform.conflict) return
    pending = structuredClone(state)
    retries = 0
    if (immediate) flush()
    else schedule()
  }
  if (platform.withdraw) {
    platform.transfer = async () => {
      if (disposed || blockedLocal || platform.conflict) return false
      await inFlight.catch(() => {})
      if (pending) await flush()
      if (disposed || pending || writing || platform.conflict) return false
      const ok = await platform.withdraw(state)
      if (ok) cache()
      return ok
    }
  }
  window.addEventListener('pagehide', flush)
  const visibility = () => {
    if (document.hidden) flush()
  }
  document.addEventListener('visibilitychange', visibility)
  function dispose() {
    disposed = true
    clearTimeout(timer)
    window.removeEventListener('pagehide', flush)
    document.removeEventListener('visibilitychange', visibility)
  }
  return {
    state,
    persist,
    dispose,
    existing: !!(local || remote),
    blockedLocal,
    get awaitingSync() {
      return awaitingSync
    },
  }
}
