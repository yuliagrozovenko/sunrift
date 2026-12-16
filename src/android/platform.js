import { fresh, readSave } from '../campaign.js'

// Не подмешиваем сюда старые браузерные покупки или очередь синхронизации,
// даже при совпадении origin в тестах.
export async function connect() {
  return { identity: import.meta.env.MODE, ready() {}, gameplay() {} }
}
export function storage(platform) {
  const key = 'sunrift_v1:' + platform.identity + ':expedition'
  let state,
    blockedLocal = false
  try {
    const raw = localStorage.getItem(key)
    state = readSave(raw)
    blockedLocal = raw !== null && !state
  } catch {
    blockedLocal = true
  }
  state ??= fresh()
  if (platform.identity === 'rustore-demo') {
    platform.product = true
    platform.premium = state.demo?.skin === true
    platform.effect = state.demo?.effect === true
  }
  return {
    state,
    get blockedLocal() {
      return blockedLocal
    },
    persist() {
      if (blockedLocal) return
      state.updated = Math.max(Date.now(), state.updated + 1)
      try {
        localStorage.setItem(key, JSON.stringify(state))
      } catch {
        blockedLocal = true
      }
    },
  }
}
