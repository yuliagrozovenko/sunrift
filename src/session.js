import { boutique } from './boutique.js'
import { connect, storage } from './platform.js'
import { contract, win, LEVELS, chapters, chapter } from './campaign.js'
import { KITS, ROUTE, kitChoices } from './sortie.js'
import { atlas, atlasContent } from './atlas.js'
import { guideContent } from './field-guide.js'
import { createAudio } from './sound.js'
export const $ = (id) => document.getElementById(id)
export function label(id, value) {
  const el = $(id)
  const next = String(value)
  if (el.textContent !== next) el.textContent = next
}
export function button(id, text, cls = '') {
  return `<button data-act="${id}" class="${cls}">${text}</button>`
}
export async function session(options) {
  const modal = $('modal'),
    root = $('game')
  const audio = createAudio()
  let store,
    sdk,
    game,
    sortie = null,
    finished = false,
    pending = false,
    started = false,
    active = false
  const holds = new Set()
  const api = {
    get data() {
      return store.state
    },
    get active() {
      return active
    },
    get effect() {
      return !!sdk.effect && !store.state.hideEffect
    },
    get skin() {
      return store.state.skin === 4 && !sdk.premium ? 0 : store.state.skin
    },
    save: (flush = false) => store.persist(flush),
    start,
    finish,
    menu,
    guide: openGuide,
    stages,
    shop,
    cue: audio.cue,
    score: audio.frame,
    mute,
    attach(value) {
      game = value
      load(true)
      sdk.ready()
      if (sdk.web) {
        const messages = new Map([
          ['#store', 'Проверьте статус покупки. Откройте «Восстановить покупки».'],
          ['#profile', 'Профиль сайта. Сохраните личный код.'],
          ['#linked', 'Проверьте привязки в профиле сайта.'],
          ['#signed-in', sdk.authorized ? 'Вход выполнен' : 'Войти не удалось. Начните заново.'],
          ['#login-failed', 'Не удалось войти или привязать аккаунт. Войдите по коду или повторите попытку.'],
        ])
        if (messages.has(location.hash)) {
          shop(menu, messages.get(location.hash))
          history.replaceState(null, '', location.pathname)
        }
      }
      sync()
    },
  }
  function sync() {
    if (!sdk || !game) return
    // Реклама, окно площадки и скрытая вкладка отпускают только свою причину паузы.
    const locked = holds.size > 0
    root.inert = locked
    modal.inert = locked
    const running = !locked && !modal.open && !finished && started
    audio.sync(running && !document.hidden, api.data)
    if (active === running) return
    active = running
    game.focus?.(running)
    sdk.gameplay(running)
  }
  function hold(k, yes) {
    if (yes) holds.add(k)
    else holds.delete(k)
    sync()
  }
  function mute() {
    api.data.sound = !api.data.sound
    api.save()
    sync()
    game.refresh?.()
  }
  function start() {
    started = true
    modal.close()
    sync()
  }
  function load(restore = false) {
    modal.close()
    finished = false
    started = !!options.immediate
    audio.reset(api.data.level)
    if (!restore) api.data.run = null
    sync()
    game.load(api.data.level)
    if (!restore) api.save(true)
    sync()
  }
  function show(title, content, handlers, back) {
    if (pending) return
    modal.innerHTML = `<h2 id="modal-heading">${title}</h2>${content}`
    modal.onclick = (e) => {
      const action = e.target.closest('button')?.dataset.act
      if (action && !pending && Object.hasOwn(handlers, action)) handlers[action]()
    }
    modal.oncancel = (e) => {
      e.preventDefault()
      if (!pending) back?.()
    }
    if (!modal.open) modal.showModal()
    modal.scrollTop = 0
    sync()
  }
  function resume() {
    modal.close()
    sync()
  }
  function guide(back, backLabel) {
    if (!game?.brief || finished || pending || holds.size) return
    show('Журнал арены', button('back', backLabel, 'guide-back') + guideContent(game.brief()), { back }, back)
    modal.querySelector('.guide-back')?.focus({ preventScroll: true })
  }
  function openGuide() {
    if (!modal.open) guide(resume, started ? 'Вернуться в бой' : 'К заставке')
  }
  function guideFromMenu() {
    guide(
      () => {
        menu()
        modal.querySelector('[data-act="guide"]')?.focus({ preventScroll: true })
      },
      started ? 'К паузе' : 'В меню'
    )
  }
  function finish(stars, summary, achieved = false) {
    if (finished) return
    finished = true
    if (sortie) return finishSortie(!!stars)
    const s = api.data
    s.run = null
    const base = stars ? win(s, stars) : 0
    const extra = contract(s, stars && achieved)
    const earned = base + extra
    api.save(true)
    const complete = s.level === LEVELS && stars
    const title = complete ? options.final : stars ? options.success : options.loss
    const actions = {
      again: () => load(),
      next: () => {
        s.level++
        load()
      },
      levels: () => stages(chapter(s.level), result),
      shop: () => shop(result),
    }
    function result() {
      const medals = stars
        ? `<div class="medals" aria-label="${stars} из 3">${'★'.repeat(stars)}<span>${'★'.repeat(3 - stars)}</span></div>`
        : ''
      show(
        title,
        medals +
          (extra ? '<p class="badge-win">◆ Задание выполнено · +20</p>' : '') +
          `<p>${summary}${earned ? ' · +' + earned + ' ' + options.coin : ''}</p>` +
          (stars && !complete ? button('next', options.next, 'primary') : '') +
          button('again', 'Ещё раз', stars ? '' : 'primary') +
          button('levels', options.map) +
          button('shop', options.shop),
        actions
      )
    }
    result()
  }
  function focusAction(action) {
    modal.querySelector('[data-act="' + action + '"]')?.focus({ preventScroll: true })
  }
  function chooseKit() {
    function back() {
      menu()
      focusAction('sortie')
    }
    function begin(kit) {
      // У каждой сессии своя партия. Не кладём маршрут в state.run, даже временно:
      // сохранение звука или отложенная синхронизация не должны отправить его в профиль.
      sortie = { kit, stages: [], restore: game.suspend(), wasStarted: started }
      launchStage()
    }
    show(
      'Короткая вылазка',
      kitChoices(button) + button('back', 'Назад'),
      { aegis: () => begin('aegis'), spark: () => begin('spark'), back },
      back
    )
    focusAction('aegis')
  }
  function launchStage() {
    const level = ROUTE[sortie.stages.length]
    finished = false
    started = false
    audio.reset(level)
    game.load(level, sortie.kit)
    modal.close()
    game.start()
  }
  function leaveSortie() {
    const { restore, wasStarted } = sortie
    sortie = null
    finished = false
    started = wasStarted
    audio.reset(api.data.level)
    restore()
    if (started) {
      menu()
      focusAction('play')
    } else {
      resume()
      $('go').focus({ preventScroll: true })
    }
  }
  function confirmLeave(back) {
    show(
      'Завершить вылазку?',
      '<p class="sortie-report">Маршрут начнётся заново. Кампания останется на том же месте.</p>' +
        '<div class="sortie-actions">' +
        button('back', 'Остаться', 'primary') +
        button('leave', 'К кампании') +
        '</div>',
      { back, leave: leaveSortie },
      back
    )
    focusAction('back')
  }
  function pauseSortie() {
    const kit = KITS[sortie.kit]
    show(
      'Вылазка · ' + (sortie.stages.length + 1) + '/' + ROUTE.length,
      button('play', 'Продолжить', 'primary') +
        `<p><b>${kit.name}</b> · ${kit.tip}</p>` +
        button('guide', 'Журнал арены') +
        button('sound', api.data.sound ? 'Звук включён' : 'Звук выключен') +
        button('mix', 'Музыка и эффекты') +
        button('leave', 'К кампании'),
      {
        play: resume,
        guide: guideFromMenu,
        sound: () => {
          mute()
          pauseSortie()
          focusAction('sound')
        },
        mix: () => soundSettings(),
        leave: () => confirmLeave(pauseSortie),
      },
      resume
    )
    focusAction('play')
  }
  function finishSortie(cleared) {
    const kit = KITS[sortie.kit]
    sortie.stages.push(game.stageStats())
    const stages = sortie.stages
    const next = cleared && stages.length < ROUTE.length
    const sum = (key) => stages.reduce((total, stage) => total + stage[key], 0)
    const title = !cleared ? 'Вылазка прервана' : next ? 'Арена пройдена' : 'Вылазка пройдена'
    const passed = cleared ? stages.length : stages.length - 1
    const rows = stages
      .map(
        ({ hp, seconds, tally }, i) =>
          `<p><span><b>Арена ${ROUTE[i]}</b> · ${seconds} с · ${hp ? 'Здоровье ' + hp : 'Поражение'}</span>
        <span class="relic-count">${kit.tally}: ${tally}</span></p>`
      )
      .join('')
    const tally = sum('tally')
    const hint =
      !cleared && !tally
        ? '<p class="sortie-tip">' +
          (sortie.kit === 'aegis'
            ? 'Импульс перед ударом даёт щит. Любая печать снова готовит импульс.'
            : 'Попробуйте рывок перед попаданием по группе, чтобы зарядить цепь.') +
          '</p>'
        : ''
    const summary = `<div class="sortie-report" tabindex="0" role="region" aria-label="Подробности вылазки">
      <p class="trail">${kit.name} · Пройдено ${passed}/${ROUTE.length}</p>
      <div class="stage-list">${rows}</div>
      <p>Всего: ${sum('seconds')} с · ${kit.tally}: ${tally}</p>${hint}
    </div>`
    const other = sortie.kit === 'aegis' ? 'spark' : 'aegis'
    const restart = (kit) => {
      // Сбрасываем только вылазку; исходная партия кампании остаётся на паузе.
      sortie.kit = kit
      sortie.stages = []
      launchStage()
    }
    const result = () => {
      const leave = () => (next ? confirmLeave(result) : leaveSortie())
      const actions = next
        ? button(
            'nextStage',
            'Дальше · Арена ' + ROUTE[stages.length] + (stages.length === 1 ? ' · Буря' : ' · Титан'),
            'primary'
          )
        : button('retry', 'С начала · ' + kit.name, 'primary') +
          button('switchKit', other === 'aegis' ? 'Начать с «Оплотом»' : 'Начать с «Искрой»', 'switch-kit')
      show(
        title,
        summary + '<div class="sortie-actions">' + actions + button('leave', 'К кампании') + '</div>',
        next
          ? { leave, nextStage: launchStage }
          : { leave, retry: () => restart(sortie.kit), switchKit: () => restart(other) },
        leave
      )
      focusAction(next ? 'nextStage' : 'retry')
    }
    result()
  }
  function selectLevel(level, cancel) {
    if (level > api.data.stars.length + 1 || level > LEVELS || level < 1) return
    if (level === api.data.level && !finished) {
      resume()
      return
    }
    const go = () => {
      api.data.level = level
      load()
    }
    if (started && !finished) {
      show(
        'Сменить этап?',
        '<p>Текущая партия завершится.</p>' + button('yes', 'Перейти', 'primary') + button('no', 'Отмена'),
        { yes: go, no: cancel },
        cancel
      )
      focusAction('no')
    } else go()
  }
  function showAtlas(back, filter = 'stars', from = api.data.level, focus = filter) {
    const summary = atlas(api.data, filter, from)
    const { level, previous, next, total } = summary
    const handlers = {
      stars: () => showAtlas(back, 'stars', level),
      medals: () => showAtlas(back, 'medals', level),
      back,
    }
    let actions = button('back', 'К карте')
    if (level) {
      if (total > 1) {
        handlers.older = () => showAtlas(back, filter, previous, 'older')
        handlers.newer = () => showAtlas(back, filter, next, 'newer')
      }
      handlers.open = () => selectLevel(level, () => showAtlas(back, filter, level, 'open'))
      const label = started && !finished && level === api.data.level ? 'Продолжить бой' : 'К арене ' + level
      actions += button('open', label, 'primary')
    }
    show('Звёздный атлас', atlasContent(summary, actions), handlers, back)
    modal.querySelector('[data-act="' + focus + '"]')?.focus()
  }
  function stages(page = chapter(api.data.level), back = menu) {
    const pages = chapters.length
    const { first, last } = chapters[page]
    const focusMap = (page, selector) => {
      stages(page, back)
      modal.querySelector(selector)?.focus()
    }
    const handlers = {
      atlas: () => showAtlas(() => focusMap(page, '[data-act="atlas"]'), 'stars', first),
      prev: () => focusMap((page + pages - 1) % pages, '[data-act="prev"]'),
      next: () => focusMap((page + 1) % pages, '[data-act="next"]'),
      back,
    }
    const levels = Array.from({ length: last - first + 1 }, (_, i) => {
      const level = first + i
      if (level > api.data.stars.length + 1) return `<button disabled>${level}</button>`
      handlers[level] = () => selectLevel(level, () => focusMap(page, '[data-act="' + level + '"]'))
      return button(
        level,
        level + '<small>' + '★'.repeat(api.data.stars[level - 1] || 0) + '</small>',
        (api.data.level === level ? 'primary' : '') + (api.data.medals?.includes(level) ? ' contract' : '')
      )
    }).join('')
    const choices = chapters
      .map(({ name }, i) => `<option value="${i}"${i === page ? ' selected' : ''}>${name}</option>`)
      .join('')
    show(
      options.map,
      `<div class="pages">
        <button data-act="prev" aria-label="Предыдущая глава">‹</button>
        <select id="chapterJump" aria-label="Перейти к главе" title="Глава ${page + 1} из ${pages}">${choices}</select>
        <button data-act="next" aria-label="Следующая глава">›</button>
      </div>
      ${button('atlas', 'Звёздный атлас', 'atlas-link')}
      <p class="chapterRange">Арены ${first}–${last}</p>
      <div class="levels">${levels}</div>
      <p>◆ Знаки солнца · ${api.data.medals?.length || 0} / ${LEVELS}</p>` + button('back', 'Назад'),
      handlers,
      back
    )
    modal.querySelector('#chapterJump').addEventListener('change', (event) => {
      const target = Number(event.currentTarget.value)
      if (Number.isInteger(target) && target >= 0 && target < pages) focusMap(target, '#chapterJump')
    })
  }
  async function outside(work, after) {
    if (pending) return
    pending = true
    hold('external', true)
    let message
    try {
      message = await work()
    } catch {
      message = 'Действие отменено или недоступно'
    } finally {
      pending = false
      hold('external', false)
    }
    after(message)
  }
  function shop(back = menu, message = '') {
    if (store.awaitingSync || store.blockedLocal) {
      return show(
        options.shop,
        '<p>Пока сохранение не подтверждено, покупки, перевод и реклама недоступны.</p>' +
          button('back', 'Назад', 'primary'),
        { back },
        back
      )
    }
    const prices = [0, 50, 120, 240]
    const s = api.data
    const actions = { back }
    const cabinet = boutique({
      sdk,
      save: s,
      actions,
      button,
      run: (fn) =>
        outside(fn, (m) => {
          game.refresh?.()
          shop(back, m)
        }),
      redraw: () => {
        game.refresh?.()
        shop(back)
      },
      store: api.save,
    })
    const skins = options.skins
      .map((name, i) => {
        if (i === 4 && !sdk.product && !sdk.premium) return ''
        const owned = i === 4 ? sdk.premium : s.owned.includes(i)
        actions[i] = () => {
          if (i === 4 && !owned) {
            cabinet.primary()
            return
          }
          if (!owned) {
            if (s.credits < prices[i])
              return shop(back, 'Нужно ещё ' + (prices[i] - s.credits) + ' ' + options.coin)
            s.credits -= prices[i]
            s.owned.push(i)
          }
          s.skin = i
          api.save()
          game.refresh?.()
          shop(back)
        }
        return button(
          i,
          `<b style="--swatch:${options.colors[i]}">${name}</b><span>${api.skin === i ? 'Выбрано' : owned ? 'Выбрать' : i === 4 ? '<span id="price"></span>' : prices[i] + ' ' + options.coin}</span>`,
          'item'
        )
      })
      .join('')
    actions.ad = () =>
      outside(
        async () => {
          if (!(await sdk.ad())) return 'Просмотр не завершён'
          s.credits += 40
          api.save(true)
          return 'Награда получена'
        },
        (m) => shop(back, m)
      )
    show(
      options.shop,
      `<p>${s.credits} ${options.coin} · ${options.skinLabel}</p>${skins}<p role="status">${message || 'За каждую новую звезду вы получаете 10 ' + options.coin}</p>` +
        cabinet.html +
        (sdk.ad ? button('ad', 'Смотреть рекламу · +40 ' + options.coin) : '') +
        button('back', 'Назад', 'primary'),
      actions,
      back
    )
    cabinet.fill()
  }
  function soundSettings(focus = 'music') {
    function back() {
      menu()
      modal.querySelector('[data-act="mix"]')?.focus()
    }
    const toggle = (channel) => {
      api.data[channel] = api.data[channel] === false
      api.save()
      sync()
      soundSettings(channel)
    }
    const setting = (channel, title) =>
      `<button data-act="${channel}" aria-pressed="${api.data[channel] !== false}">${title} · ${api.data[channel] !== false ? 'вкл.' : 'выкл.'}</button>`
    show(
      'Музыка и эффекты',
      setting('music', 'Музыка') +
        setting('effects', 'Эффекты') +
        (api.data.sound ? '' : '<p>Общий звук выключен. Настройки применятся после включения звука.</p>') +
        button('back', 'Назад', 'primary'),
      { music: () => toggle('music'), effects: () => toggle('effects'), back },
      back
    )
    modal.querySelector('[data-act="' + focus + '"]')?.focus()
  }
  function menu(message = '') {
    if (!game || finished || pending) return
    if (sortie) return pauseSortie()
    const who = sdk.service
      ? sdk.service + ' · ' + (sdk.authorized ? sdk.name || 'Вход выполнен' : 'Гость')
      : 'Прогресс на этом устройстве'
    const auth = sdk.login
      ? '<p>Продолжайте на других устройствах. При входе загрузится сохранение аккаунта.</p>' +
        button('login', 'Войти с Яндекс ID')
      : sdk.profile && !sdk.name
        ? button('profile', 'Показать имя из профиля')
        : ''
    show(
      options.title,
      `<p class="camp-location">Арена ${api.data.level} · ${chapters[chapter(api.data.level)].name}</p>` +
        '<div class="camp-actions">' +
        button('play', started ? 'Продолжить бой' : 'К заставке', 'primary') +
        '<div class="camp-pair">' +
        button('guide', 'Журнал арены') +
        button('map', options.map) +
        '</div>' +
        '<div class="camp-pair">' +
        button('sortie', 'Короткая вылазка') +
        button('shop', sdk.web ? 'Профиль и кристаллы' : options.shop) +
        '</div></div>' +
        '<div class="camp-settings">' +
        button('help', 'Как играть') +
        '<div class="camp-pair">' +
        button('sound', api.data.sound ? 'Звук включён' : 'Звук выключен') +
        button('mix', 'Музыка и эффекты') +
        '</div>' +
        button('restart', 'Начать арену заново', 'camp-restart') +
        `</div><p id="who"></p>${auth}<p role="status">${message}</p>`,
      {
        play: resume,
        guide: guideFromMenu,
        sortie: chooseKit,
        map: () => stages(),
        restart: () => {
          if (!started && !api.data.run) return load()
          const stay = () => {
            menu()
            focusAction('restart')
          }
          show(
            'Начать арену заново?',
            '<p>Бой начнётся с первой волны. Звёзды, знаки и осколки сохранятся.</p>' +
              button('stay', 'Остаться в меню', 'primary') +
              button('again', 'Начать заново'),
            { stay, again: () => load() },
            stay
          )
          focusAction('stay')
        },
        shop: () => shop(),
        sound: () => {
          mute()
          menu()
          focusAction('sound')
        },
        mix: () => soundSettings(),
        help: () => {
          const back = () => {
            menu()
            focusAction('help')
          }
          show('Как играть', options.help + button('back', 'В меню', 'primary'), { back }, back)
          modal.querySelector('.field-manual')?.focus({ preventScroll: true })
        },
        profile: () => outside(async () => ((await sdk.profile()) ? '' : 'Имя недоступно'), menu),
        login: () =>
          outside(
            async () => {
              if (!(await sdk.login())) return 'Вход отменён'
              const prev = api.data
              store.dispose()
              store = storage(sdk)
              if (!store.existing) {
                Object.assign(api.data, prev)
                api.save(true)
              }
              return 'ok'
            },
            (msg) => {
              if (msg === 'ok') load(true)
              else menu(msg)
            }
          ),
      },
      resume
    )
    $('who').textContent = store.awaitingSync
      ? 'Облако не подтвердило полный прогресс. Локальная копия сохранена; изменения пока не записываются.'
      : sdk.conflict
        ? 'Профиль обновлён на другом устройстве. Перезапустите игру.'
        : store.blockedLocal
          ? 'Сохранение не распознано. Новые партии не изменят сохранённую копию.'
          : sdk.progressUnavailable
            ? 'Облачный прогресс недоступен. Игра идёт без синхронизации.'
            : who
  }
  // Не снимаем паузу SDK, меню или рекламы при возврате из истории.
  window.addEventListener('pagehide', () => hold('page', true))
  window.addEventListener('pageshow', () => {
    hold('visibility', document.hidden)
    hold('page', false)
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && active && !options.immediate) menu()
    hold('visibility', document.hidden)
  })
  window.addEventListener('blur', () => {
    if (active && !options.immediate) menu()
  })
  document.addEventListener('contextmenu', (e) => e.preventDefault())
  function audioUnlock(event) {
    if (event.isTrusted && store) audio.gesture()
  }
  document.addEventListener('pointerdown', audioUnlock, true)
  document.addEventListener('click', audioUnlock, true)
  addEventListener('keydown', (e) => {
    audioUnlock(e)
    // Иначе автоповтор Escape закроет только что открытую паузу
    // нативным событием cancel. Новое нажатие после отпускания работает.
    if (e.repeat && e.key === 'Escape' && modal.open) e.preventDefault()
    if (modal.open || !game || e.repeat || holds.size) return
    if (e.key === 'Escape' || e.code === 'KeyP') {
      // Иначе этот же Escape отменит только что открытый диалог в Chromium.
      e.preventDefault()
      menu()
    }
    if (e.code === 'KeyM') mute()
    if (e.code === 'KeyJ') {
      e.preventDefault()
      openGuide()
    }
  })
  sdk = await connect(hold)
  store = storage(sdk)
  if (document.hidden) hold('visibility', true)
  $('menu').onclick = () => menu()
  return api
}
