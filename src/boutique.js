import './boutique.css'
import { PRODUCT, EFFECT, UNIT, catalog, ids } from './product.js'
export function boutique({ sdk: p, save, actions, button, run, redraw, store }) {
  const buy = (id) =>
    run(async () => {
      let details = {}
      if (p.web) {
        const mail = document.getElementById('receipt-mail')
        if (!mail?.checkValidity() || !document.getElementById('receipt-consent')?.checked)
          return 'Укажите почту для чека и подтвердите отправку'
        const recoverySaved = document.getElementById('recovery-saved')?.checked === true
        if (!p.linked?.length && !recoverySaved)
          return 'Сначала сохраните личный код или привяжите способ входа'
        details = { email: mail.value, consent: true, recoverySaved }
      }
      p.changed = false
      const ok = await p.buy(id, details)
      if (!ok)
        return p.changed
          ? 'Цена изменилась. Проверьте предложение заново.'
          : p.pending
            ? 'Ожидаем подтверждение. Нажмите «Восстановить покупки».'
            : 'Покупка не завершена'
      if (id === PRODUCT && 'skin' in save) save.skin = 4
      if (id === EFFECT) save.hideEffect = false
      store(true)
      return catalog[id].amount
        ? 'Запас пополнен. Переведите валюту в игру.'
        : 'Получено · ' + catalog[id].name
    })
  const primary = () => buy(PRODUCT)
  let body = ''
  if (p.web) body += p.webProfile(p, actions, button, run, save)
  if (p.test) body += '<strong>Тестовый магазин</strong>'
  if (Object.keys(p.offers || {}).length) body += '<small>Все уровни можно пройти без покупок.</small>'
  if (p.web && Object.keys(p.offers || {}).length && !p.linked?.length)
    body +=
      '<label><input id="recovery-saved" type="checkbox"> Я сохранил личный код. Он нужен для восстановления покупки на другом устройстве.</label>'
  if (p.web && Object.keys(p.offers || {}).length)
    body +=
      '<label>Эл. почта для чека<input id="receipt-mail" type="email" required maxlength="254"></label><label><input id="receipt-consent" type="checkbox"> Разрешаю передать почту Робокассе для чека</label>'
  if (p.effect || p.offers?.[EFFECT]) {
    const effect = catalog[EFFECT]
    body +=
      '<section class="signature"><svg viewBox="0 0 96 76" aria-hidden="true"><path d="M48 9L69 36L48 65L27 36ZM48 9L41 36L48 65L55 36Z M18 14Q-2 42 39 61 M78 14Q98 42 57 61"/><path d="M82 4V20M74 12H90M6 22V31M2 26H11"/></svg><div><strong>' +
      effect.name +
      '</strong><small>' +
      effect.description +
      ' · навсегда</small></div></section>'
    actions.effect = p.effect
      ? () => {
          save.hideEffect = !save.hideEffect
          store()
          redraw()
        }
      : () => buy(EFFECT)
    body += button(
      'effect',
      p.effect
        ? save.hideEffect
          ? 'Включить эффект'
          : 'Выключить эффект'
        : 'Получить · <span data-cost="' + EFFECT + '"></span>',
      'violet'
    )
  }
  const packs = ids.filter((id) => catalog[id].amount && p.offers?.[id])
  if (packs.length || p.reserve) {
    body += '<strong>Запас · ' + (p.reserve || 0) + ' ' + UNIT + '</strong>'
    if (p.reserve >= 100 && !p.conflict && (!p.pending || p.server || p.reserveVerified)) {
      actions.transfer = () =>
        run(async () =>
          (await p.transfer()) ? 'В игре +100 ' + UNIT : 'Перевод недоступен. Проверьте синхронизацию.'
        )
      body += button('transfer', 'Перевести 100 в игру', 'blue')
    } else if (p.reserve < 0)
      body += '<small>Возврат затронул потраченный запас. Обратитесь в поддержку.</small>'
    if (packs.length && p.reserve >= 0) {
      body += '<small>Разовые наборы. Перевод из запаса в игру по 100.</small><div class="packs">'
      for (const id of packs) {
        actions[id] = () => buy(id)
        body += button(id, '+' + catalog[id].amount + '<span data-cost="' + id + '"></span>', 'blue')
      }
      body += '</div>'
    }
  }
  for (const id of ids.filter((id) => p.pendingProducts?.includes(id)))
    body +=
      '<small role="status">Заказ «' +
      catalog[id].name +
      '» ожидает сверки. Восстановите покупки или обратитесь в поддержку площадки; повторно заказывать не нужно.</small>'
  if (p.restore) {
    actions.restore = () =>
      run(async () =>
        (await p.restore()) ? 'Покупки проверены' : 'Проверка не завершена. Попробуйте позже.'
      )
    body += button('restore', 'Восстановить покупки', 'blue')
  }
  if (p.login && p.restore) body += '<small>Для покупок войдите с Яндекс ID через меню.</small>'
  if (p.canFinishCredit && p.finishCredit) {
    actions.finishCredit = () =>
      run(async () =>
        (await p.finishCredit())
          ? 'Сверка завершена. Новый заказ не создавался.'
          : 'Подтверждения пока нет. Проверьте покупки позже.'
      )
    body +=
      '<small>Начисление в запас сохранено. Завершите проверку, если видите полученные осколки. Это не оплата.</small>' +
      button('finishCredit', 'Завершить сверку', 'blue')
  } else if (p.pending) {
    if (p.orderStatus === 'credited') body += '<small>Валюта зачислена. Ждём подтверждения площадки.</small>'
    body +=
      '<small role="status">Проверка не завершена. Нажмите «Восстановить покупки» перед новой оплатой.</small>'
    if (p.orderStatus)
      body += '<small>Если статус не меняется, обратитесь в поддержку площадки. Играть можно дальше.</small>'
  }
  if (p.conflict) body += '<small>Сеанс устарел. Перезапустите игру, чтобы получить облачную версию.</small>'
  function fill() {
    for (const node of document.querySelectorAll('[data-cost], #price')) {
      const entry = p.offers?.[node.dataset.cost || PRODUCT]
      if (!entry) continue
      node.textContent = entry.price
      try {
        const icon = entry.getPriceCurrencyImage?.('small')
        if (icon) {
          const img = new Image()
          img.alt = ''
          img.src = icon
          node.append(img)
        }
      } catch {
        // Текст цены с валютой доступен и без иконки SDK.
      }
      if (p.pending || p.conflict) node.closest('button').disabled = true
    }
  }
  return { html: body ? '<div class="boutique">' + body + '</div>' : '', fill, primary }
}
