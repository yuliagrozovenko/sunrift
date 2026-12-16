// Пишем партию кампании отдельно от временной вылазки. План главы
// пересчитывается в arena(), генератор догоняет ровно число ходов после spawn.
function checksum(text) {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return hash >>> 0
}
export function restore(state, run) {
  if (state.relics) return false
  const next = state.rng
  let draws = 0,
    restored = false
  if (
    run?.v === 1 &&
    typeof run.body === 'string' &&
    run.body.length < 200000 &&
    checksum(run.body) === run.check
  ) {
    try {
      const { level, count, value } = JSON.parse(run.body)
      if (
        level === state.level &&
        Number.isInteger(count) &&
        count >= 0 &&
        count <= 50000 &&
        value.level === level &&
        value.hp > 0 &&
        value.hp <= 100 &&
        !value.relics &&
        !value.result &&
        Object.keys(state).every((k) => k === 'rng' || k === 'plan' || Object.hasOwn(value, k)) &&
        ['enemies', 'gifts', 'orbs'].every((k) => Array.isArray(value[k])) &&
        Number.isFinite(value.hero.x)
      ) {
        for (; draws < count; draws++) next()
        Object.assign(state, value, { plan: state.plan })
        restored = true
      }
    } catch {
      /* Повреждённый черновик не должен блокировать вход в кампанию. */
    }
  }
  state.rng = () => {
    draws++
    return next()
  }
  state.rng.draws = () => draws
  return restored
}
export function snapshot(state) {
  if (state.relics || state.result || !state.rng.draws) return null
  const { rng, plan, ...value } = state
  const body = JSON.stringify({ level: state.level, count: rng.draws(), value })
  return { v: 1, body, check: checksum(body) }
}
export function bindAndroid(app, current) {
  let last = 0
  function save() {
    const state = current()
    if (!state) return
    const run = snapshot(state)
    if (run) {
      app.data.run = run
      app.save(true)
    }
  }
  function pause() {
    if (app.active) app.menu()
    save()
  }
  window.sunriftPause = pause
  window.sunriftBack = () => {
    const prompt = document.querySelector('dialog[open]:not(#modal)')
    if (prompt) {
      prompt.dispatchEvent(new Event('cancel', { cancelable: true }))
      return true
    }
    const modal = document.getElementById('modal')
    if (modal.open) {
      if (!modal.querySelector('[data-act="play"],[data-act="back"],.guide-back')) return false
      modal.dispatchEvent(new Event('cancel', { cancelable: true }))
      return true
    }
    if (!app.active) return false
    pause()
    return true
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause()
  })
  addEventListener('pagehide', save)
  addEventListener('blur', save)
  return (now) => {
    if (now - last > 3000) {
      last = now
      save()
    }
  }
}
