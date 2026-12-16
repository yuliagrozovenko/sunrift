import { catalog } from '../src/product.js'

const safe = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
export function storefront(web) {
  const { seller, contact, prices, scope, accepting } = web.public
  const offers = Object.entries(prices)
    .map(
      ([id, price]) =>
        '<li><b>' + catalog[id].name + '</b> · ' + price + ' ₽<br>' + catalog[id].description + '</li>'
    )
    .join('')
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Солнечный разлом · магазин сайта</title>
  <style>body{background:#161833;color:#fbfaff;font:18px/1.5 system-ui;margin:auto;max-width:39em;padding:1.4em;overflow-wrap:anywhere}h1,a,b{color:#ffe49e}li{margin:1em 0}h2{font-size:1.2em}</style></head>
  <body><main><a href="/">← Солнечный разлом</a><h1>Магазин сайта</h1>
  <p>${accepting ? 'Покупки доступны в игре через Робокассу.' : scope === 'test' ? 'Тестовый режим. Публичные продажи закрыты.' : 'Новые продажи отключены.'}</p>
  <p>Продавец: ${safe(seller || 'реквизиты ещё не указаны')}.<br>Поддержка: ${safe(contact || 'контакт ещё не указан')}.</p>
  ${offers ? '<ul>' + offers + '</ul>' : ''}
  <h2>Покупка и получение</h2><p>Все 500 арен доступны бесплатно. Оформление открывается бессрочно только в текущем профиле сайта, не переносится в другие игры или приложения. Это разовая покупка без подписки.</p>
  <p>Сначала сохраните личный код. В игре откройте «Пауза → Профиль и кристаллы», введите адрес для чека, проверьте сумму и подтвердите оплату в окне кассы. После подтверждения от кассы вернитесь в тот же профиль и нажмите «Восстановить покупки». Не оплачивайте повторно, пока не выясните статус первого заказа.</p>
  <h2>Как запросить возврат</h2><p>Если заказ не появился или нужен возврат, обратитесь в поддержку продавца. Укажите дату, номер счёта и название товара. Не отправляйте личный код или данные карты.</p>
  <h2>Сведения о данных</h2><p>У гостя прогресс остаётся в браузере. В облачном профиле сервер хранит прохождение, историю заказов и технические идентификаторы для восстановления доступа. При привязке внешнего входа используется хеш идентификатора. Для входа применяются служебные cookies. Почта для чека передаётся в Робокассу и не записывается в игровую БД.</p>
  ${web.public.documents ? '<p><a href="/terms">Условия продажи</a> · <a href="/privacy">Политика обработки данных</a></p>' : ''}
  </main></body></html>`
}

export function documentPage(web, route) {
  const title = route === '/terms' ? 'Условия продажи' : 'Политика обработки данных'
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} · Солнечный разлом</title>
  <style>body{background:#161833;color:#fbfaff;font:18px/1.5 system-ui;margin:auto;max-width:39em;padding:1.4em;overflow-wrap:anywhere}h1,a{color:#ffe49e}p{white-space:pre-wrap}</style></head>
  <body><main><a href="/shop">← Магазин сайта</a><h1>${title}</h1><p>${safe(web.pages[route])}</p></main></body></html>`
}
