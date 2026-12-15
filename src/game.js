import { LEGACY_LEVELS, random, clamp } from './campaign.js'
import { expedition, formation, opponent } from './expedition.js'
import { equip, neighbors, CHAIN_POWER } from './sortie.js'
const tau = 2 * Math.PI
export const WAVE_BREAK = 2
export const SHRINE = { heal: 18, power: 4, rate: 1.65 }
export const WARNING = { storm: 2, expedition: 2.25 }
export const LANCE = { warning: 0.88, rush: 0.42, speed: 15, reach: 1.24 }
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
export function arena(level, kit = null) {
  // Расширение маршрута не меняет ранг, противников и арены первых десяти глав.
  const rank = (Math.min(level, LEGACY_LEVELS) - 1) / (LEGACY_LEVELS - 1),
    rng = random(level + 390),
    plan = level > LEGACY_LEVELS ? expedition(level - LEGACY_LEVELS - 1) : null
  const s = {
    level,
    rank,
    rng,
    plan,
    limit: plan?.radius ?? 17 + (level % 4),
    id: 0,
    hero: { x: 0, z: 10, yaw: 0, pitch: 0 },
    hp: 100,
    inv: 0,
    elapsed: 0,
    cool: 0,
    wave: 0,
    waves: plan?.waves ?? 2 + Math.floor(rank * 2.9),
    storm: !plan && level >= 9 && level % 3 === 0,
    hazard: null,
    mark: null,
    stormAt: plan ? 5.2 : 4,
    dash: 0,
    pulse: 0,
    flash: 0,
    hit: 0,
    hurt: 0,
    power: 0,
    wait: 0,
    kills: 0,
    enemies: [],
    seals: 0,
    sealGoal: plan
      ? Math.min(plan.waves, 2 + Number(plan.chapter >= 8))
      : 1 + Number(level > 36) + Number(level > 108),
    shrine: null,
    nextShrine: null,
    gifts: [],
    orbs: [],
    result: null,
  }
  if (kit !== null) s.relics = equip(level, kit)
  spawn(s)
  return s
}
function shrineAt(s, wave) {
  // The sanctuary has its own sequence, independent from the enemy generator.
  const { level, plan } = s
  const orbit = random(2701 + level * 41 + wave)
  const phi = level < 5 && wave === 1 ? 0.06 : (orbit() - 0.5) * Math.PI * 1.65 + (plan?.shift ?? 0)
  const distance = 4 + orbit() * 6
  return {
    x: Math.sin(phi) * distance,
    z: Math.cos(phi) * distance * (plan?.aspect ?? 1),
    charge: 0,
    boon: (level + wave) % 3,
    used: false,
  }
}
// Карточка повтора и реальные волны должны использовать одни и те же условия.
export const STAR_HEALTH = 65
function waveSize({ level, rank, plan }, wave) {
  if (!plan) return 4 + Math.floor(rank * 6) + wave + (level % 3 === 0 ? 1 : 0)
  return (
    5 +
    wave +
    Math.floor(plan.chapter / 5) +
    Number(plan.leg >= 2) +
    Number(plan.beat >= 2) +
    Number(plan.chapter >= 13)
  )
}

function starSeconds(s, kills) {
  return s.plan
    ? Math.ceil(
        (s.waves - 1) * WAVE_BREAK +
          (s.plan.finale ? 6.5 : 2.5) +
          kills * (s.plan.chapter < 11 ? 0.65 : 0.59) +
          s.waves * 1.1
      )
    : kills * 2.6 + 10
}

export function replayGoals(level) {
  // Отдельная арена с собственным RNG: просмотр не меняет прерванный бой.
  const s = arena(level)
  let enemies = 0
  for (let wave = 1; wave <= s.waves; wave++) enemies += waveSize(s, wave)
  // Результат округляет время игрока вверх, а старые лимиты бывают дробными.
  return { seconds: Math.floor(starSeconds(s, enemies)), waves: s.waves, seals: s.sealGoal }
}
function spawn(s) {
  s.wave++
  s.shrine = s.nextShrine ?? shrineAt(s, s.wave)
  s.nextShrine = null
  if (s.plan) {
    spawnExpedition(s)
    return
  }
  const first = s.wave === 1
  const n = waveSize(s, s.wave)
  const boss = s.level % 5 === 0 && s.wave === s.waves
  const rot = s.hero.yaw
  for (let i = 0; i < n; i++) {
    const type =
      boss && i === 0
        ? 'titan'
        : (s.level > 1 && i % 4 === 2) || (s.level % 7 === 0 && i % 2 === 1)
          ? 'wing'
          : s.level >= 4 && i % 4 === 3
            ? 'seer'
            : 'guard'
    const size = type === 'titan' ? 2.15 : type === 'wing' ? 0.7 : type === 'seer' ? 1.06 : 0.93
    const hp =
      type === 'titan'
        ? 25 + Math.floor(s.rank * 17)
        : type === 'wing'
          ? 1
          : type === 'seer'
            ? 4
            : 2 + Number(s.rank > 0.47)
    const angle = rot + (tau * i) / n + s.rng() * 0.18
    let x, z
    if (first) {
      x = i === 0 ? 0 : (i % 2 === 1 ? -1 : 1) * (0.9 + Math.ceil(i / 2) * 2.1) + (s.rng() - 0.5) * 1.5
      z = i === 0 ? 2.3 : 3 - i * 2.2 + s.rng() * 2.2
    } else {
      x = Math.sin(angle) * (s.limit - 1)
      z = -Math.cos(angle) * (s.limit - 1)
      if (Math.hypot(x - s.hero.x, z - s.hero.z) < 7) {
        x *= -0.75
        z *= -0.75
      }
    }
    const e = {
      id: s.id++,
      x,
      z,
      hp,
      max: hp,
      size,
      type,
      stun: 0,
      phase: s.rng() * tau,
      speed: (type === 'titan' ? 1.35 : type === 'wing' ? 3.95 : 2.05) * (1 + s.rank * 0.55 + s.rng() * 0.35),
      cool: 1.55 + s.rng() * 1.25,
    }
    boundary(s, e)
    s.enemies.push(e)
  }
}
function spawnExpedition(s) {
  const { plan, wave, waves, hero } = s
  const n = waveSize(s, wave)
  const boss = plan.finale && wave === waves
  for (let i = 0; i < n; ++i) {
    // В финале к титану присоединяется главный противник главы.
    const type = boss && i === 0 ? 'titan' : opponent(plan, wave, boss ? i - 1 : i)
    const { x, z } = formation(plan, wave, i, n, s.rng())
    const hp =
      type === 'titan'
        ? 29 + Math.floor(plan.chapter * 1.35) + Number(plan.beat === 3) * 3
        : type === 'ward' || type === 'lance'
          ? 4 + Number(plan.chapter >= 12)
          : type === 'wing'
            ? 1
            : type === 'guard'
              ? 3 + Number(plan.chapter >= 12)
              : 4 + Number(plan.chapter >= 12)
    const e = {
      id: s.id++,
      x,
      z,
      hp,
      max: hp,
      size: { titan: 2.15, ward: 1.17, weaver: 1.04, lance: 0.9, wing: 0.7, seer: 1.06 }[type] ?? 0.93,
      type,
      stun: 0,
      phase: s.rng() * tau,
      ward:
        type === 'ward' || (type === 'titan' && plan.lead === 'ward') ? 2 + Number(plan.chapter >= 11) : 0,
      speed:
        ({ titan: 1.78, ward: 1.72, lance: 2.92, wing: 3.65, weaver: 1.95 }[type] ?? 2.19) *
        (1 + plan.chapter * 0.019 + s.rng() * 0.16),
      cool: 1.9 + s.rng() * 1.15,
    }
    // Не создаём врагов или титана вплотную к герою, занявшему место за время паузы.
    if (dist(e, hero) < 6.7) {
      const phi = Math.atan2(hero.x - e.x, hero.z - e.z)
      const far = s.limit - 1
      e.x = -Math.sin(phi) * far
      e.z = -Math.cos(phi) * far * plan.aspect
      if (dist(e, hero) < 6.7) {
        e.x *= -1
        e.z *= -1
      }
    }
    boundary(s, e)
    s.enemies.push(e)
  }
}
export function height(s, e) {
  return (
    (e.type === 'wing' ? 1.96 : e.type === 'seer' || e.type === 'weaver' ? 1.75 : e.size * 1.52) +
    Math.sin(s.elapsed * 3.7 + e.phase) * 0.13
  )
}
function boundary(s, p) {
  const d = Math.hypot(p.x, p.z / (s.plan?.aspect ?? 1))
  if (d > s.limit) {
    p.x *= s.limit / d
    p.z *= s.limit / d
  }
}
function damage(s, n, emit) {
  if (s.inv > 0) return
  s.inv = 0.59
  if (s.relics?.kit === 'aegis' && s.relics.ready) {
    s.relics.ready = false
    s.relics.tally++
    emit('block')
    return
  }
  s.hurt = 0.48
  s.hp = Math.max(0, s.hp - n)
  emit('hurt')
}
function strike(s, e, amount, emit, disrupt = false) {
  if (e.ward) {
    e.ward = disrupt ? 0 : e.ward - 1
    emit('ward', e)
    if (!disrupt) return
  }
  if (disrupt && (e.wind || e.rush)) {
    e.wind = e.rush = null
    e.cool = 2.1
  }
  e.hp -= amount
  e.stun = 0.12
  if (e.hp > 0) return
  s.kills++
  emit('burst', e)
  if (s.kills % 4 === 0 || e.type === 'titan')
    s.gifts.push({ x: e.x, z: e.z, type: s.kills % 8 === 0 ? 'power' : 'heal', id: s.id++ })
}
function beam(s, enemy, emit) {
  const amount = s.power ? 2 : 1
  strike(s, enemy, amount, emit)
  if (s.relics?.kit !== 'spark' || !s.relics.ready) return
  // Заряд тратит попадание, не промах. Цепь не размножается от соседей.
  s.relics.ready = false
  const side = neighbors(s, enemy)
  for (const e of side) strike(s, e, amount, emit)
  s.relics.tally += side.length
  if (side.length === 2) s.power = Math.max(s.power, CHAIN_POWER)
  if (side.length) emit('chain', { from: enemy, side })
}

export function target(s, assist = false) {
  const h = s.hero,
    dx = Math.sin(h.yaw),
    dz = -Math.cos(h.yaw)
  let best = null,
    near = Infinity
  for (const e of s.enemies) {
    const x = e.x - h.x,
      z = e.z - h.z,
      d = x * dx + z * dz
    if (d <= 0 || d > near || e.hp <= 0) continue
    const allowance = e.size * 0.96 + d * (assist ? 0.13 : 0.028)
    if (Math.abs(x * dz - z * dx) > allowance) continue
    if (Math.abs(1.7 + Math.tan(h.pitch) * d - height(s, e)) > allowance + 0.46) continue
    best = e
    near = d
  }
  return best
}
// В перерыве до следующей волны прежнюю печать уже нельзя взять.
export function activeShrine(s) {
  return !s.result && s.enemies.length && !s.shrine.used ? s.shrine : null
}
function lancer(s, e, d, dx, dz, dt, emit) {
  if (e.wind) {
    if (s.elapsed >= e.wind.until) {
      e.rush = { ...e.wind, end: s.elapsed + LANCE.rush, hit: false }
      e.wind = null
    }
    return true
  }
  if (e.rush) {
    const r = e.rush
    const travel = LANCE.speed * Math.min(dt, Math.max(0, r.end + dt - s.elapsed))
    e.x += r.dx * travel
    e.z += r.dz * travel
    boundary(s, e)
    if (!r.hit && dist(e, s.hero) < LANCE.reach) {
      damage(s, 15, emit)
      r.hit = true
    }
    if (s.elapsed >= r.end) {
      e.rush = null
      e.cool = 2.65
    }
    return true
  }
  if (e.cool <= 0 && !e.stun && d < 7.25) {
    e.wind = { dx, dz, until: s.elapsed + LANCE.warning }
    emit('warn', e)
    return true
  }
  return false
}
function weather(s, emit) {
  if (s.plan?.hazard && s.elapsed >= s.stormAt && s.enemies.length) {
    const kind = s.plan.hazard
    const h = s.hero
    const radius = 3.15 + Number(s.plan.chapter >= 12) * 0.25
    const offset = (s.wave + s.plan.leg) * 2.39
    const marks =
      kind === 'halo'
        ? [{ x: h.x * 0.44, z: h.z * 0.44, inner: 5.95, outer: 8.5 }]
        : [-1, 0, 1]
            .filter((i) => s.plan.chapter >= 8 || i >= 0)
            .map((i) => ({
              x: h.x + i * Math.cos(offset) * 4.65,
              z: h.z + i * Math.sin(offset) * 4.65,
              inner: 0,
              outer: radius,
            }))
    s.hazard = { kind, marks, until: s.elapsed + WARNING.expedition }
    s.stormAt = s.elapsed + Math.max(5.5, 7.7 - s.plan.chapter * 0.11)
    emit('hazard', s.hazard)
  }
  if (s.hazard && s.elapsed >= s.hazard.until) {
    if (
      s.hazard.marks.some((m) => {
        const gap = dist(m, s.hero)
        return gap >= m.inner && gap < m.outer
      })
    )
      damage(s, 15 + Math.floor(s.plan.chapter / 9), emit)
    s.hazard = null
  }
}
export function step(s, input, dt, emit = () => {}) {
  if (s.result) return
  const h = s.hero
  s.elapsed += dt
  for (const key of ['inv', 'dash', 'pulse', 'cool', 'hit', 'flash', 'hurt', 'power'])
    s[key] = Math.max(0, s[key] - dt)
  h.yaw += (input.turn || 0) * dt * 2.6
  if (input.dash && !s.dash) {
    s.inv = Math.max(s.inv, 0.27)
    s.dash = 3
    if (s.relics?.kit === 'spark') s.relics.ready = true
    emit('dash')
  }
  const rushing = s.dash > 2.8
  const r = input.right || 0,
    f = input.forward || (rushing && !r ? 1 : 0),
    v = (dt * (rushing ? 24 : 7.7)) / Math.max(1, Math.hypot(f, r))
  h.x += (f * Math.sin(h.yaw) + r * Math.cos(h.yaw)) * v
  h.z += (r * Math.sin(h.yaw) - f * Math.cos(h.yaw)) * v
  boundary(s, h)
  const temple = activeShrine(s)
  if (temple) {
    const inside = dist(h, temple) <= 2.65
    temple.charge = clamp(temple.charge + dt * (inside ? SHRINE.rate : -0.47), 0, 1)
    if (temple.charge === 1) {
      temple.used = true
      s.seals++
      if (temple.boon === 0) s.hp = Math.min(100, s.hp + SHRINE.heal)
      if (temple.boon === 1 || s.relics?.kit === 'aegis') s.pulse = 0
      if (temple.boon === 2) s.power = Math.max(SHRINE.power, s.power)
      emit('seal', temple)
    }
  }
  if (input.pulse && !s.pulse) {
    s.pulse = 7
    if (s.relics?.kit === 'aegis') s.relics.ready = true
    emit('pulse')
    s.orbs = []
    for (const e of s.enemies) {
      const d = dist(e, h) || 0.01
      if (d < 9) {
        e.x += ((e.x - h.x) * 5) / d
        e.z += ((e.z - h.z) * 5) / d
        boundary(s, e)
        strike(s, e, 4, emit, true)
      }
    }
  }
  if (!s.cool) {
    const enemy = target(s, input.assist)
    if (input.fire || (input.assist && enemy)) {
      s.cool = s.power ? 0.085 : 0.165
      s.flash = 0.085
      emit('light', enemy)
      if (enemy) {
        s.hit = 0.14
        beam(s, enemy, emit)
      }
    }
  }
  s.enemies = s.enemies.filter((e) => e.hp > 0)
  for (const [i, e] of s.enemies.entries()) {
    e.stun = Math.max(0, e.stun - dt)
    e.cool -= dt
    const d = dist(e, h) || 0.001
    const dx = (h.x - e.x) / d,
      dz = (h.z - e.z) / d
    if (e.type === 'lance' && lancer(s, e, d, dx, dz, dt, emit)) continue
    const caster = e.type === 'seer' || e.type === 'titan' || e.type === 'weaver'
    const reach = 2.15 * e.size + 0.49
    const desired = e.type === 'seer' ? 7 : e.type === 'weaver' ? 8.8 : reach
    const speed = e.speed * dt * (e.stun ? 0.18 : 1)
    const wobble = Math.sin(s.elapsed * 2.3 + e.phase) * (e.type === 'wing' ? 0.78 : 0.27)
    const approach = clamp(d - desired, -1, 1)
    e.x += (dx * approach + dz * wobble) * speed
    e.z += (dz * approach - dx * wobble) * speed
    for (let j = 0; j < i; j++) {
      const other = s.enemies[j],
        gap = dist(e, other) || 0.001
      const gapNeeded = (e.size + other.size) * 0.84
      if (gap < gapNeeded) {
        const shift = ((gapNeeded - gap) * 0.46) / gap
        const x = (e.x - other.x) * shift,
          z = (e.z - other.z) * shift
        e.x += x
        e.z += z
        other.x -= x
        other.z -= z
      }
    }
    boundary(s, e)
    if (d < reach * 0.87) {
      e.x = h.x - dx * reach * 0.87
      e.z = h.z - dz * reach * 0.87
      boundary(s, e)
    }
    if (e.type !== 'lance' && d < reach + 0.42 && e.cool <= 0) {
      damage(s, e.type === 'titan' ? 23 : 11, emit)
      e.cool = 1.08
    } else if (caster && e.cool <= 0) {
      const anger = e.type === 'titan' && e.hp * 2 <= e.max
      const split = e.type === 'weaver'
      for (const angle of anger ? [-0.32, 0, 0.32] : split ? [-0.18, 0.18] : [0]) {
        const cos = Math.cos(angle),
          sin = Math.sin(angle),
          speed = split ? 6.6 : 7.5
        s.orbs.push({
          x: e.x,
          z: e.z,
          vx: (dx * cos - dz * sin) * speed,
          vz: (dz * cos + dx * sin) * speed,
          id: s.id++,
          ...(split ? { split: true } : {}),
        })
      }
      e.cool = anger ? 0.95 : e.type === 'titan' ? 1.25 : split ? 2.85 : 2.65
      emit('orb', e)
    }
  }
  if (s.storm && s.elapsed >= s.stormAt && s.enemies.length) {
    s.mark = { x: h.x, z: h.z, until: s.elapsed + WARNING.storm }
    s.stormAt = s.elapsed + 6.5
    emit('storm')
  }
  if (s.mark && s.elapsed >= s.mark.until) {
    if (dist(s.mark, h) < 3.35) damage(s, 15, emit)
    s.mark = null
  }
  if (s.plan) weather(s, emit)
  s.orbs = s.orbs.filter((b) => {
    b.x += b.vx * dt
    b.z += b.vz * dt
    if (dist(b, h) < 0.95) {
      damage(s, 13, emit)
      return false
    }
    return Math.hypot(b.x, b.z / (s.plan?.aspect ?? 1)) < s.limit + 1
  })
  s.gifts = s.gifts.filter((g) => {
    if (dist(h, g) > 2.1) return true
    if (g.type === 'heal') s.hp = Math.min(100, s.hp + 29)
    else s.power = 6
    emit(g.type)
    return false
  })
  if (!s.hp) {
    s.hazard = null
    s.result = { stars: 0, text: `Волна ${s.wave} из ${s.waves} · Побеждено ${s.kills}` }
    return
  }
  if (!s.enemies.length) {
    s.orbs = []
    s.mark = null
    s.hazard = null
    if (s.wave === s.waves) {
      const time = Math.ceil(s.elapsed)
      const target = starSeconds(s, s.kills)
      s.result = {
        stars: 1 + Number(s.hp >= STAR_HEALTH) + Number(time <= target),
        text: `${time} с${s.plan ? ' / ' + target + ' с на звезду' : ''} · Побеждено ${s.kills} · Здоровье ${s.hp}`,
      }
    } else if (!s.wait) {
      s.wait = WAVE_BREAK
      // Прогноз существует только в перерыве, заряд начнётся с новой волной.
      s.nextShrine = shrineAt(s, s.wave + 1)
      emit('next')
    } else if ((s.wait -= dt) <= 0) {
      s.wait = 0
      spawn(s)
      emit('wave')
    }
  }
}
