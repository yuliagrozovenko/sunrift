import { arena, step } from '../src/game.js'

export const TICKS = 8

// Дискретные клавиши, без правки координат, угла обзора, здоровья и исхода боя.
// Оплот держит позицию и восстанавливает щит. Искра кружит и рывком заряжает цепь.
export function routeInputs(level, kit, assist = false) {
  const s = arena(level, kit)
  const h = s.hero
  const frames = []
  const events = new Set()
  const distance = (e) => Math.hypot(e.x - h.x, e.z - h.z)
  const guard = kit === 'aegis'
  while (!s.result && frames.length < 900) {
    const e = s.enemies.reduce((prev, item) => (!prev || distance(item) < distance(prev) ? item : prev), null)
    const a = e ? Math.atan2(e.x - h.x, h.z - e.z) - h.yaw : 0
    const angle = Math.atan2(Math.sin(a), Math.cos(a))
    const input = {
      fire: !assist,
      assist,
      right: guard ? 0 : 1,
      forward: guard ? 0 : e && distance(e) > 9 ? 1 : -1,
      turn: Math.abs(angle) > 0.115 ? Math.sign(angle) : 0,
      pulse: guard && !s.pulse && !s.relics.ready && !!e,
      dash: !guard && !!e && !s.dash && Math.abs(angle) < 0.18,
    }
    frames.push({ ...input })
    for (let j = 0; j < TICKS; j++) {
      step(s, input, 1 / 90, (kind) => events.add(kind))
      input.pulse = input.dash = false
    }
    if (s.enemies.some((item) => item.type === 'titan')) events.add('titan')
  }
  return { frames, events, s }
}
