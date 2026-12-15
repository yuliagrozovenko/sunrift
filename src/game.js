import { LEVELS, random, clamp } from './campaign.js'
export const chapters = [
  'Врата рассвета',
  'Город песков',
  'Золотой каньон',
  'Зеркала солнца',
  'Площадь бурь',
  'Гнездо скарабея',
  'Каменный круг',
  'Небесный мост',
  'Обитель титанов',
  'Око вечности',
]
const tau = 2 * Math.PI
export const WAVE_BREAK = 2
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
export function arena(level) {
  const rank = (level - 1) / (LEVELS - 1),
    rng = random(level + 390)
  const s = {
    level,
    rank,
    rng,
    limit: 17 + (level % 4),
    id: 0,
    hero: { x: 0, z: 10, yaw: 0, pitch: 0 },
    hp: 100,
    inv: 0,
    elapsed: 0,
    cool: 0,
    wave: 0,
    waves: 2 + Math.floor(rank * 2.9),
    storm: level >= 9 && level % 3 === 0,
    mark: null,
    stormAt: 4,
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
    sealGoal: 1 + Number(level > 36) + Number(level > 108),
    shrine: null,
    nextShrine: null,
    gifts: [],
    orbs: [],
    result: null,
  }
  spawn(s)
  return s
}
function shrineAt(level, wave) {
  // The sanctuary has its own sequence, independent from the enemy generator.
  const orbit = random(2701 + level * 41 + wave)
  const phi = level < 5 && wave === 1 ? 0.06 : (orbit() - 0.5) * Math.PI * 1.65
  const distance = 4 + orbit() * 6
  return {
    x: Math.sin(phi) * distance,
    z: Math.cos(phi) * distance,
    charge: 0,
    boon: (level + wave) % 3,
    used: false,
  }
}
function spawn(s) {
  s.wave++
  s.shrine = s.nextShrine ?? shrineAt(s.level, s.wave)
  s.nextShrine = null
  const first = s.wave === 1
  const n = 4 + Math.floor(s.rank * 6) + s.wave + (s.level % 3 === 0 ? 1 : 0)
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
export function height(s, e) {
  return (
    (e.type === 'wing' ? 1.96 : e.type === 'seer' ? 1.75 : e.size * 1.52) +
    Math.sin(s.elapsed * 3.7 + e.phase) * 0.13
  )
}
function boundary(s, p) {
  const d = Math.hypot(p.x, p.z)
  if (d > s.limit) {
    p.x *= s.limit / d
    p.z *= s.limit / d
  }
}
function damage(s, n, emit) {
  if (s.inv > 0) return
  s.inv = 0.59
  s.hurt = 0.48
  s.hp = Math.max(0, s.hp - n)
  emit('hurt')
}
function strike(s, e, amount, emit) {
  e.hp -= amount
  e.stun = 0.12
  if (e.hp > 0) return
  s.kills++
  emit('burst', e)
  if (s.kills % 4 === 0 || e.type === 'titan')
    s.gifts.push({ x: e.x, z: e.z, type: s.kills % 8 === 0 ? 'power' : 'heal', id: s.id++ })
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
    temple.charge = clamp(temple.charge + dt * (inside ? 1.65 : -0.47), 0, 1)
    if (temple.charge === 1) {
      temple.used = true
      s.seals++
      if (temple.boon === 0) s.hp = Math.min(100, s.hp + 18)
      if (temple.boon === 1) s.pulse = 0
      if (temple.boon === 2) s.power = Math.max(4, s.power)
      emit('seal', temple)
    }
  }
  if (input.pulse && !s.pulse) {
    s.pulse = 7
    emit('pulse')
    s.orbs = []
    for (const e of s.enemies) {
      const d = dist(e, h) || 0.01
      if (d < 9) {
        e.x += ((e.x - h.x) * 5) / d
        e.z += ((e.z - h.z) * 5) / d
        boundary(s, e)
        strike(s, e, 4, emit)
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
        strike(s, enemy, s.power ? 2 : 1, emit)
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
    const caster = e.type === 'seer' || e.type === 'titan'
    const reach = 2.15 * e.size + 0.49
    const desired = e.type === 'seer' ? 7 : reach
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
    if (d < reach + 0.42 && e.cool <= 0) {
      damage(s, e.type === 'titan' ? 23 : 11, emit)
      e.cool = 1.08
    } else if (caster && e.cool <= 0) {
      const anger = e.type === 'titan' && e.hp * 2 <= e.max
      for (const angle of anger ? [-0.32, 0, 0.32] : [0]) {
        const cos = Math.cos(angle),
          sin = Math.sin(angle)
        s.orbs.push({
          x: e.x,
          z: e.z,
          vx: (dx * cos - dz * sin) * 7.5,
          vz: (dz * cos + dx * sin) * 7.5,
          id: s.id++,
        })
      }
      e.cool = anger ? 0.95 : e.type === 'titan' ? 1.25 : 2.65
      emit('orb', e)
    }
  }
  if (s.storm && s.elapsed >= s.stormAt && s.enemies.length) {
    s.mark = { x: h.x, z: h.z, until: s.elapsed + 2 }
    s.stormAt = s.elapsed + 6.5
    emit('storm')
  }
  if (s.mark && s.elapsed >= s.mark.until) {
    if (dist(s.mark, h) < 3.35) damage(s, 15, emit)
    s.mark = null
  }
  s.orbs = s.orbs.filter((b) => {
    b.x += b.vx * dt
    b.z += b.vz * dt
    if (dist(b, h) < 0.95) {
      damage(s, 13, emit)
      return false
    }
    return Math.hypot(b.x, b.z) < s.limit + 1
  })
  s.gifts = s.gifts.filter((g) => {
    if (dist(h, g) > 2.1) return true
    if (g.type === 'heal') s.hp = Math.min(100, s.hp + 29)
    else s.power = 6
    emit(g.type)
    return false
  })
  if (!s.hp) {
    s.result = { stars: 0, text: `Волна ${s.wave} из ${s.waves} · Побеждено ${s.kills}` }
    return
  }
  if (!s.enemies.length) {
    s.orbs = []
    s.mark = null
    if (s.wave === s.waves) {
      const time = Math.ceil(s.elapsed)
      s.result = {
        stars: 1 + Number(s.hp >= 65) + Number(time <= s.kills * 2.6 + 10),
        text: `${time} с · Побеждено ${s.kills} · Здоровье ${s.hp}`,
      }
    } else if (!s.wait) {
      s.wait = WAVE_BREAK
      // Прогноз существует только в перерыве, заряд начнётся с новой волной.
      s.nextShrine = shrineAt(s.level, s.wave + 1)
      emit('next')
    } else if ((s.wait -= dt) <= 0) {
      s.wait = 0
      spawn(s)
      emit('wave')
    }
  }
}
