import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { random } from './campaign.js'
const pi = Math.PI,
  tau = pi * 2
const gold = 0xffbc2b,
  shine = 0xffe98b,
  black = 0x291937,
  blue = 0x0080a0,
  stone = 0xffc478
const mat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, flatShading: true })
function shape() {
  const parts = []
  function piece(geo, c, x, y, z, rz = 0, rx = 0, ry = 0) {
    if (geo.index) geo = geo.toNonIndexed()
    geo.deleteAttribute('uv')
    geo.rotateX(rx)
    geo.rotateZ(rz)
    geo.rotateY(ry)
    geo.translate(x, y, z)
    const color = new T.Color(c),
      buffer = new Float32Array(geo.attributes.position.count * 3)
    for (let i = 0; i < buffer.length; i += 3) color.toArray(buffer, i)
    geo.setAttribute('color', new T.BufferAttribute(buffer, 3))
    parts.push(geo)
  }
  return {
    box(c, x, y, z, w, h, d, ...rot) {
      piece(new T.BoxGeometry(w, h, d), c, x, y, z, ...rot)
    },
    round(c, x, y, z, a, b, d) {
      piece(new T.IcosahedronGeometry(1, 1).scale(a, b, d), c, x, y, z)
    },
    tube(c, x, y, z, r, b, h, n = 12, ...rot) {
      piece(new T.CylinderGeometry(r, b, h, n), c, x, y, z, ...rot)
    },
    ring(c, x, y, z, r, width, ...rot) {
      piece(new T.TorusGeometry(r, width, 6, 36), c, x, y, z, ...rot)
    },
    gem(c, x, y, z, a, b, d, ...rot) {
      piece(new T.OctahedronGeometry(1).scale(a, b, d), c, x, y, z, ...rot)
    },
    finish() {
      const g = mergeGeometries(parts)
      for (const p of parts) p.dispose()
      return new T.Mesh(g, mat)
    },
  }
}
export function sentinel(type) {
  const m = shape(),
    wing = type === 'wing',
    seer = type === 'seer',
    boss = type === 'titan',
    ward = type === 'ward',
    lance = type === 'lance',
    weaver = type === 'weaver'
  const shell =
    { wing: 0x89ed49, seer: 0xb178ff, titan: 0x283952, ward: 0x20898e, lance: 0xd95332, weaver: 0x9256c7 }[
      type
    ] ?? 0xe75638
  m.round(black, 0, 0, 0, 0.98, 0.89, 0.87)
  m.round(shell, 0, 0.09, -0.09, 1, 0.91, 0.85)
  m.tube(gold, 0, -0.52, 0, 0.94, 0.66, 0.23, 10)
  m.tube(black, 0, -0.79, 0, 0.65, 0.29, 0.35, 10)
  m.gem(wing ? 0x5dfcd0 : 0xff9f19, 0, -1.03, 0, 0.26, 0.45, 0.26)
  m.round(0xffedb5, 0, 0.02, 0.4, 0.76, 0.62, 0.55)
  m.ring(black, 0, 0.05, 0.704, 0.602, 0.1)
  m.ring(gold, 0, 0.05, 0.685, 0.726, 0.095)
  m.round(wing ? 0x008a8c : 0xfc4717, 0, 0.02, 0.865, 0.39, 0.39, 0.18)
  m.round(0x190f31, 0, 0.02, 1.015, 0.203, 0.27, 0.11)
  m.round(0xffffff, 0.1, 0.17, 1.09, 0.076, 0.079, 0.053)
  for (const dir of [-1, 1]) {
    m.box(black, 0.4 * dir, 0.52, 0.9, 0.95, 0.25, 0.23, 0.31 * dir)
    m.box(shell, 0.42 * dir, 0.66, 0.87, 0.94, 0.19, 0.23, 0.31 * dir)
    m.tube(gold, 1.04 * dir, 0.42, 0, 0.08, 0.28, 0.8, 6, -dir * 0.86)
    m.tube(shine, 1.36 * dir, 0.83, 0, 0, 0.147, 0.48, 6, -dir * 0.32)
    if (!wing) {
      m.box(shell, dir * 1.03, -0.39, 0.14, 0.49, 0.59, 0.56, -dir * 0.32)
      m.tube(gold, dir * 1.1, -0.56, 0.14, 0.4, 0.34, 0.2, 6)
    }
    if (seer) m.gem(0x7526fa, dir * 0.68, -0.72, -0.31, 0.45, 0.98, 0.36, 0.19 * dir)
    if (ward) {
      m.box(black, dir * 1.01, 0.12, 0.44, 0.45, 1.05, 0.45, -dir * 0.22)
      m.box(0x72d9bd, dir * 1.04, 0.15, 0.7, 0.23, 0.79, 0.13, -dir * 0.22)
    }
    if (lance) m.gem(black, dir * 0.8, -0.14, 0.64, 0.18, 0.46, 0.88, 0, -0.18)
    if (weaver) m.ring(shine, dir * 0.66, -0.67, 0.18, 0.42, 0.042, dir * 0.2, 0.48)
  }
  if (boss) {
    m.tube(gold, 0, 0.81, 0, 0.93, 0.8, 0.29, 10)
    for (let i = -2; i <= 2; i++)
      m.gem(i === 0 ? 0xff3571 : shine, i * 0.38, 1.09, 0.19, 0.229, i === 0 ? 0.81 : 0.55, 0.2, -i * 0.17)
  }
  const body = m.finish()
  if (ward || boss) {
    const sigil = shape()
    sigil.ring(0x69f9e1, 0, 0.08, 0.98, 1.04, 0.04)
    for (let i = 0; i < 6; ++i) {
      const a = (i * tau) / 6
      sigil.gem(0xd0ffff, Math.cos(a) * 1.04, 0.08 + Math.sin(a) * 1.04, 0.98, 0.19, 0.085, 0.082, a)
    }
    const shield = sigil.finish()
    shield.name = 'ward'
    shield.visible = false
    body.add(shield)
  }
  if (wing || lance || weaver)
    for (const dir of [-1, 1]) {
      const blades = shape()
      if (wing) {
        blades.gem(blue, 0.53 * dir, 0.1, 0, 1.48, 0.46, 0.24, 0.43 * dir)
        blades.gem(0x3fdbde, 0.69 * dir, -0.31, 0, 0.94, 0.31, 0.16, -0.16 * dir)
      } else if (lance) {
        blades.gem(0xffb330, 0, -0.14, 0.23, 0.17, 0.3, 0.9, 0, -0.14)
        blades.gem(0xffecc0, 0, 0, 0.45, 0.062, 0.13, 0.53, 0, -0.1)
      } else {
        blades.gem(0xead6ff, dir * 0.31, 0, 0, 0.31, 0.66, 0.23, -dir * 0.26)
        blades.gem(0xfa5ecb, dir * 0.33, 0.43, 0.04, 0.19, 0.22, 0.16)
      }
      const blade = blades.finish()
      blade.name = dir < 0 ? 'flankL' : 'flankR'
      blade.position.set(dir * (wing ? 0.91 : lance ? 0.85 : 0.84), wing ? 0.09 : -0.54, wing ? -0.46 : 0.31)
      body.add(blade)
    }
  return body
}
function flagstone() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1024
  const c = canvas.getContext('2d'),
    rng = random(211)
  c.fillStyle = '#be834c'
  c.fillRect(0, 0, 1024, 1024)
  for (let row = 0; row < 8; row++)
    for (let col = -1; col < 4; col++) {
      const x = col * 256 + (row % 2) * 128,
        y = row * 128
      c.fillStyle = '#ffe0a2'
      c.fillRect(x + 1, y + 1, 254, 126)
      c.fillStyle = `hsl(${32 + rng() * 4} 87% ${68 + rng() * 7}%)`
      c.fillRect(x + 2, y + 3, 253, 124)
    }
  for (let i = 0; i < 45000; i++) {
    c.fillStyle = rng() > 0.5 ? '#7b392319' : '#ffffc834'
    c.fillRect(rng() * 1024, rng() * 1024, rng() * 4 + 1, rng() * 3 + 1)
  }
  const map = new T.CanvasTexture(canvas)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.repeat.set(6, 6)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}
export function temple() {
  const group = new T.Group()
  const ground = new T.Mesh(
    new T.PlaneGeometry(64, 64),
    new T.MeshStandardMaterial({ map: flagstone(), roughness: 1 })
  )
  ground.rotation.x = -pi / 2
  ground.name = 'stoneFloor'
  group.add(ground)
  const rim = shape(),
    rng = random(63)
  for (const [r, w, c] of [
    [5, 0.08, 0xb86c29],
    [5.35, 0.04, 0xc27a3c],
    [14, 0.13, 0xe89a47],
    [20.7, 0.3, blue],
    [21.2, 0.25, gold],
  ]) {
    rim.ring(c, 0, -w * 0.49, 0, r, w, 0, pi / 2)
  }
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * tau,
      dx = Math.sin(a),
      dz = Math.cos(a)
    rim.box(i % 2 ? stone : 0xf9aa5c, 22.4 * dx, 0.4, 22.4 * dz, 3.33, 0.81, 1.66, 0, 0, a)
    rim.box(0xffd48a, 22.4 * dx, 0.92, 22.4 * dz, 3.32, 0.25, 1.8, 0, 0, a)
    rim.gem(0xd17c39, dx * 5.87, 0.01, dz * 5.87, 0.18, 0.012, i % 2 ? 0.2 : 0.58, 0, 0, a)
  }
  const col = shape()
  col.box(stone, 0, 0.65, 0, 3.65, 1.3, 3.65)
  for (const [y, r, b, h, c] of [
    [1.48, 1.72, 1.8, 0.34, 0xd78b56],
    [1.84, 1.61, 1.74, 0.44, stone],
    [2.25, 1.31, 1.54, 0.46, blue],
    [2.49, 1.34, 1.34, 0.14, gold],
    [4.74, 1.11, 1.28, 4.4, stone],
    [7.01, 1.19, 1.19, 0.25, gold],
    [7.55, 1.48, 1.11, 0.86, blue],
    [8.06, 1.6, 1.47, 0.15, gold],
    [8.38, 1.83, 1.61, 0.51, stone],
  ]) {
    col.tube(c, 0, y, 0, r, b, h, 14)
  }
  for (let i = 0; i < 14; i++) {
    const a = (tau * i) / 14
    col.box(0xe59a57, 1.157 * Math.sin(a), 4.87, 1.157 * Math.cos(a), 0.21, 3.94, 0.09, 0, -0.04, a)
    col.gem(gold, 1.29 * Math.sin(a), 7.51, 1.29 * Math.cos(a), 0.2, 0.35, 0.13, 0, 0.36, a)
  }
  col.box(stone, 0, 8.92, 0, 3.64, 0.6, 3.64)
  const pillar = col.finish()
  const palm = shape()
  palm.tube(0x994320, 0, 4, 0, 0.18, 0.37, 8, 7)
  for (let i = 0; i < 12; i++) {
    const a = i * 2.39
    const x = Math.sin(a),
      z = Math.cos(a)
    palm.gem(
      i % 2 ? 0x0f994a : 0x84b936,
      x * 1.85,
      7.88 + i * 0.05,
      z * 1.85,
      0.62,
      0.27,
      2.4,
      0,
      0.48 - i * 0.07,
      a
    )
  }
  const tree = palm.finish()
  for (let i = 0; i < 24; i++) {
    const a = ((i + 0.5) * tau) / 24,
      x = Math.sin(a),
      z = Math.cos(a)
    const p = pillar.clone()
    p.position.set(x * 24, 0, z * 24)
    p.rotation.y = a
    if (i % 6 === 5 || i % 6 === 0) {
      p.scale.y = 1.44
    } else if (i % 3 === 2) p.scale.y = 0.39
    group.add(p)
    const t = tree.clone()
    t.scale.setScalar(0.68 + rng() * 0.66)
    t.position.set(28 * Math.sin(a + 0.13), 0, 28 * Math.cos(a + 0.13))
    group.add(t)
  }
  for (let i = 0; i < 4; i++) {
    const a = (i * pi) / 2,
      x = Math.sin(a),
      z = Math.cos(a)
    rim.box(stone, x * 23.8, 13.7, z * 23.8, 11.38, 1.31, 3.7, 0, 0, a)
    rim.box(blue, x * 23.8, 14.48, z * 23.8, 11.95, 0.36, 4, 0, 0, a)
    rim.box(gold, x * 23.8, 14.81, z * 23.8, 12.12, 0.31, 4.06, 0, 0, a)
    rim.round(gold, x * 21.82, 13.94, z * 21.82, 0.98, 0.94, 0.98)
    rim.round(blue, x * 21.35, 13.94, z * 21.35, 0.66, 0.66, 0.66)
  }
  for (let i = 0; i < 100; i++) {
    const a = rng() * tau
    rim.gem(
      i % 2 ? 0x96a720 : 0x009352,
      21 * Math.sin(a),
      0.49,
      21 * Math.cos(a),
      0.24,
      rng() * 1.08 + 0.25,
      0.27,
      rng() - 0.5
    )
  }
  group.add(rim.finish())
  return group
}

export function prism(color) {
  const m = shape()
  // A floating crystal held inside three sun-gold arcs.
  m.tube(black, 0, -0.42, 0.12, 0.246, 0.178, 0.6, 10, 0, -0.43)
  m.tube(gold, 0, -0.29, 0.061, 0.266, 0.26, 0.09, 10, 0, -0.43)
  m.tube(blue, 0, -0.43, 0.134, 0.251, 0.235, 0.17, 10, 0, -0.43)
  m.tube(shine, 0, -0.53, 0.174, 0.26, 0.246, 0.054, 10, 0, -0.43)
  m.tube(gold, 0, -0.2, 0, 0.329, 0.218, 0.153, 12, 0, -0.28)
  m.tube(black, 0, -0.11, 0, 0.216, 0.3, 0.087, 12)
  for (let i = -1; i <= 1; i++) {
    m.gem(color, 0.133 * i, -0.229, 0.26, 0.052, 0.082, 0.043)
  }
  for (const dir of [-1, 1]) {
    m.gem(black, dir * 0.262, 0.017, 0, 0.101, 0.239, 0.116, -dir * 0.26)
    m.gem(gold, dir * 0.278, 0.137, 0.003, 0.084, 0.269, 0.093, dir * 0.163)
    m.gem(shine, dir * 0.278, 0.16, 0.077, 0.037, 0.19, 0.037, dir * 0.163)
    m.gem(color, dir * 0.26, 0.036, 0.1, 0.053, 0.092, 0.057)
  }
  const group = m.finish()
  const gem = new T.Mesh(
    new T.OctahedronGeometry(0.175),
    new T.MeshStandardMaterial({ color, flatShading: true, emissive: color, emissiveIntensity: 0.39 })
  )
  gem.scale.y = 1.48
  gem.name = 'core'
  group.add(gem)
  return group
}
export function gift(power) {
  const m = shape()
  m.round(power ? 0x58219d : 0x13855c, 0, 0, 0, 0.52, 0.52, 0.52)
  m.ring(gold, 0, 0, 0.24, 0.507, 0.064)
  const sigil = shape()
  if (power) {
    sigil.gem(0xffcc11, 0, 0, 0.53, 0.24, 0.38, 0.16, -0.36)
    sigil.gem(0xfde5ff, 0, 0.12, 0.66, 0.088, 0.17, 0.045, -0.36)
  } else {
    for (const i of [0, 1]) sigil.box(0xffffff, 0, 0, 0.47, i ? 0.16 : 0.58, i ? 0.58 : 0.16, 0.1)
    sigil.ring(0x8bffbd, 0, 0, 0.36, 0.595, 0.035)
  }
  const base = m.finish()
  const badge = sigil.finish()
  badge.name = 'badge'
  base.add(badge)
  return base
}

export const vistas = {
  salt: {
    floor: 0xc2eced,
    sky: 0xadf1ff,
    fog: 0xa2e2e8,
    light: 0xbdeeff,
    trim: 0x73ecf5,
    metal: 0x286980,
    silhouette: 'obelisk',
  },
  forge: {
    floor: 0xeabc9b,
    sky: 0xf6c48c,
    fog: 0xf0af92,
    light: 0xffd18a,
    trim: 0xff8a55,
    metal: 0x704054,
    silhouette: 'crown',
  },
  violet: {
    floor: 0xdfb2d8,
    sky: 0xe3bbff,
    fog: 0xcaa7f1,
    light: 0xf6bcff,
    trim: 0xcc9eff,
    metal: 0x5f4b8c,
    silhouette: 'lens',
  },
  grove: {
    floor: 0xd9e6aa,
    sky: 0xc4e4ae,
    fog: 0xd1e8a9,
    light: 0xffedb5,
    trim: 0xceef78,
    metal: 0x38694a,
    silhouette: 'leaves',
  },
  eclipse: {
    floor: 0xb8b9db,
    sky: 0xb5b0d7,
    fog: 0xb0a5d7,
    light: 0xddc0ff,
    trim: 0xff9fda,
    metal: 0x4f426f,
    silhouette: 'orbital',
  },
}

// Дальний декор вынесен за игровую границу и не маскирует проходы.
export function vista(theme) {
  const { trim, metal, silhouette } = vistas[theme]
  const wall = shape(),
    jewel = shape(),
    shapeName = {
      obelisk: [1.32, 3.9],
      crown: [2.4, 2.45],
      lens: [2.08, 2.91],
      leaves: [2.28, 3.4],
      orbital: [2.6, 3.75],
    }[silhouette]
  for (let i = 0; i < 8; ++i) {
    const a = (i * tau) / 8,
      x = Math.sin(a) * 22.05,
      z = Math.cos(a) * 22.05,
      [wide, high] = shapeName
    wall.tube(metal, x, 0.43, z, 1.28, 1.6, 0.86, 6, 0, 0, a)
    wall.tube(trim, x, 0.83, z, 1.28, 1.38, 0.28, 6, 0, 0, a)
    if (silhouette === 'crown' || silhouette === 'leaves') {
      for (const dir of [-1, 1]) {
        wall.gem(
          metal,
          x + Math.cos(a) * dir * 0.85,
          1.89,
          z - Math.sin(a) * dir * 0.85,
          wide * 0.55,
          high * 0.58,
          0.55,
          dir * 0.68,
          0,
          a
        )
        jewel.gem(
          trim,
          x + Math.cos(a) * dir * 1.16,
          2.76,
          z - Math.sin(a) * dir * 1.16,
          0.18,
          0.51,
          0.15,
          dir * 0.5,
          0,
          a
        )
      }
    } else if (silhouette === 'lens' || silhouette === 'orbital') {
      wall.ring(metal, x, high, z, wide * 0.62, 0.22, 0, 0, a)
      jewel.ring(trim, x, high, z, wide * 0.51, 0.063, 0, 0, a)
      wall.tube(metal, x, high * 0.44, z, 0.42, 0.72, high * 0.67, 6, 0, 0, a)
    } else {
      wall.tube(metal, x, 2.08, z, 0.56, 0.81, 2.58, 6, 0, 0, a)
      wall.gem(trim, x, 2.6, z, 0.47, 1.58, 0.51, 0, 0, a)
    }
    jewel.gem(trim, x, high + 0.14, z, 0.31, 0.76, 0.31, 0, 0, a)
  }
  const group = new T.Group()
  const beacons = jewel.finish()
  beacons.name = 'beacons'
  group.add(wall.finish(), beacons)
  return group
}
