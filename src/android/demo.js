import { catalog, EFFECT, PRODUCT } from '../product.js'

// Действие замыкается на конкретном запросе и недоступно после закрытия окна.
export function boutique({ sdk, save, actions, button, redraw, store }) {
  const profile = (save.demo ??= {})
  let html = '<p>Только демо · без денег и рекламы</p>'
  function commit() {
    store(true)
    redraw()
  }
  function ask(item) {
    const reward = item === 'reward'
    const offer = reward ? 'Имитация награды · 40 осколков' : catalog[item].name
    const prompt = document.createElement('dialog')
    prompt.setAttribute('aria-label', 'Демо без оплаты')
    prompt.innerHTML =
      '<h2>Демо без оплаты</h2><p>' +
      offer +
      '</p><p>Только на этом устройстве. Деньги не списываются.</p>' +
      button('accept', 'Получить бесплатно', 'primary') +
      button('cancel', 'Отмена')
    document.body.append(prompt)
    function close() {
      prompt.close()
      prompt.remove()
    }
    prompt.oncancel = (e) => {
      e.preventDefault()
      close()
    }
    prompt.onclick = (e) => {
      const action = e.target.closest('button')?.dataset.act
      if (!action || !prompt.open) return
      close()
      if (action !== 'accept') return
      if (item === PRODUCT) {
        sdk.premium = profile.skin = true
        save.skin = 4
      } else if (item === EFFECT) {
        sdk.effect = profile.effect = true
        save.hideEffect = false
      } else if (reward) {
        if (profile.reward) return
        profile.reward = true
        save.credits += 40
      } else {
        save.credits += catalog[item].amount
      }
      commit()
    }
    prompt.showModal()
  }
  if (sdk.effect) {
    actions.toggle = () => {
      save.hideEffect = !save.hideEffect
      commit()
    }
    html += button('toggle', save.hideEffect ? 'Включить корону' : 'Снять корону')
  } else {
    actions.effect = () => ask(EFFECT)
    html += button('effect', catalog[EFFECT].name)
  }
  for (const [id, item] of Object.entries(catalog)) {
    if (!item.amount) continue
    actions[id] = () => ask(id)
    html += button(id, item.name)
  }
  if (!profile.reward) {
    actions.reward = () => ask('reward')
    html += button('reward', 'Проверить награду · один раз')
  }
  return {
    html,
    primary: () => ask(PRODUCT),
    fill() {
      const price = document.getElementById('price')
      if (price) price.textContent = 'Демо'
    },
  }
}
