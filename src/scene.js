import { chapter } from './campaign.js'
import * as T from 'three'
import { temple, prism, sentinel, gift, vista, vistas } from './models.js'
import { activeShrine, height, WAVE_BREAK, LANCE } from './game.js'
import skyURL from './art/sky.webp'
const tau = 2 * Math.PI
export async function scene(canvas, colors) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  const world = new T.Scene(),
    camera = new T.PerspectiveCamera(68, 1, 0.05, 160)
  world.background = new T.Color(0x009bdb)
  world.fog = new T.Fog(0xffda99, 25, 61)
  const sun = new T.DirectionalLight(0xffeed9, 2.4)
  sun.position.set(-5, 9, 4)
  const ambient = new T.HemisphereLight(0xfffaff, 0xffd0c0, 1.51)
  const court = temple()
  const floor = court.getObjectByName('stoneFloor')
  const scenery = new Map()
  let landmark
  world.add(camera, sun, ambient, court)
  const sky = await new T.TextureLoader().loadAsync(skyURL)
  sky.colorSpace = T.SRGBColorSpace
  // Края исходной панорамы не бесшовны: вторая половина неба идёт зеркально.
  sky.wrapS = T.MirroredRepeatWrapping
  sky.repeat.x = -2
  const panorama = new T.Mesh(
    new T.CylinderGeometry(82, 82, 130, 80, 1, true),
    new T.MeshBasicMaterial({ map: sky, side: T.BackSide, fog: false })
  )
  panorama.position.y = 32
  world.add(panorama)
  const border = new T.Mesh(new T.RingGeometry(0.983, 1, 112), new T.MeshBasicMaterial({ color: 0x077a86 }))
  const danger = new T.Mesh(
    new T.RingGeometry(0.1, 3.35, 48),
    new T.MeshBasicMaterial({ color: 0xff1524, transparent: true })
  )
  border.rotation.x = danger.rotation.x = -Math.PI / 2
  border.position.y = 0.024
  world.add(border, danger)
  const emberMat = new T.MeshBasicMaterial({
    color: 0xff6945,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  })
  const edgeMat = new T.MeshBasicMaterial({
    color: 0xffbb95,
    transparent: true,
    opacity: 0.89,
    depthWrite: false,
  })
  const edge = new T.RingGeometry(0.94, 1, 48)
  function hazardRim(inner) {
    const body = new T.Group()
    const fill = new T.Mesh(inner ? new T.RingGeometry(inner, 1, 48) : new T.CircleGeometry(1, 48), emberMat)
    body.add(fill, new T.Mesh(edge, edgeMat))
    if (inner) {
      const rim = new T.Mesh(edge, edgeMat)
      rim.scale.setScalar(inner + 0.038)
      body.add(rim)
    }
    body.rotation.x = -Math.PI / 2
    body.visible = false
    world.add(body)
    return body
  }
  const hazardHalo = hazardRim(0.7)
  const hazardDots = Array.from({ length: 3 }, () => hazardRim(0))
  const laneMat = new T.MeshBasicMaterial({
    color: 0xffa970,
    transparent: true,
    opacity: 0.73,
    depthWrite: false,
  })
  const laneTrack = new T.PlaneGeometry(LANCE.reach * 2, LANCE.speed * LANCE.rush)
  const laneFill = new T.MeshBasicMaterial({
    color: 0xd74550,
    transparent: true,
    opacity: 0.37,
    depthWrite: false,
  })
  const laneTicks = new T.PlaneGeometry(LANCE.reach * 2.06, 0.09)
  function lane() {
    const body = new T.Group()
    const fill = new T.Mesh(laneTrack, laneFill)
    fill.rotation.x = -Math.PI / 2
    body.add(fill)
    for (let i = -2; i <= 2; ++i) {
      const tick = new T.Mesh(laneTicks, laneMat)
      tick.rotation.x = -Math.PI / 2
      tick.position.set(0, 0.003, i * 1.18)
      body.add(tick)
    }
    return body
  }
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const templeRing = new T.Group()
  const bronze = new T.MeshBasicMaterial({ color: 0xffcf46, side: T.DoubleSide })
  const base = new T.Mesh(new T.RingGeometry(2.46, 2.65, 60), bronze)
  base.rotation.x = -Math.PI / 2
  templeRing.add(base)
  const inlay = new T.Mesh(new T.RingGeometry(1.7, 1.8, 6), bronze)
  inlay.rotation.x = -Math.PI / 2
  templeRing.add(inlay)
  const marker = new T.Mesh(
    new T.OctahedronGeometry(0.42),
    new T.MeshStandardMaterial({ emissive: 0xdd7402, color: 0xffea5e, flatShading: true })
  )
  // Положение граней относительно святилища постоянно. Само кольцо всё ещё
  // двигается целиком, а цвет берётся из общего материала маяка.
  const facets = new T.InstancedMesh(marker.geometry, marker.material, 6)
  templeRing.add(marker, facets)
  for (let i = 0; i < 6; i++) {
    const dot = marker.clone()
    dot.position.set(Math.sin((tau * i) / 6) * 2.12, 0.13, Math.cos((tau * i) / 6) * 2.12)
    dot.scale.set(0.36, 0.7, 0.36)
    dot.updateMatrix()
    facets.setMatrixAt(i, dot.matrix)
  }
  world.add(templeRing)
  const motes = new Float32Array(150 * 3)
  for (let i = 0; i < motes.length; i += 3) {
    motes[i] = Math.sin(i * 1.14) * (6 + (i % 23))
    motes[i + 1] = 0.5 + (i % 13)
    motes[i + 2] = Math.cos(i * 1.14) * (6 + (i % 23))
  }
  const drift = new T.Points(
    new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(motes, 3)),
    new T.PointsMaterial({ color: 0xffdf8d, size: 0.072, transparent: true, opacity: 0.8, depthWrite: false })
  )
  world.add(drift)
  const gate = new T.Group()
  gate.position.set(0, 6.8, -23)
  world.add(gate)
  const portal = new T.MeshBasicMaterial({ color: 0x00ffff })
  for (const r of [3.83, 4.27]) {
    const ring = new T.Mesh(new T.TorusGeometry(r, 0.077, 6, 56), portal)
    gate.add(ring)
  }
  const rune = new T.Mesh(
    new T.OctahedronGeometry(0.42),
    new T.MeshStandardMaterial({ color: 0xffae14, emissive: 0x934314, flatShading: true })
  )
  const runes = new T.InstancedMesh(rune.geometry, rune.material, 16)
  gate.add(runes)
  for (let i = 0; i < 16; i++) {
    const a = (tau * i) / 16,
      g = rune.clone()
    g.position.set(Math.sin(a) * 4.1, Math.cos(a) * 4.1, 0)
    g.rotation.z = -a
    g.scale.y = i % 2 ? 0.9 : 1.9
    g.updateMatrix()
    runes.setMatrixAt(i, g.matrix)
  }
  const moon = new T.Mesh(new T.CircleGeometry(3.62, 48), new T.MeshBasicMaterial({ color: 0x32134e }))
  const corona = new T.Mesh(new T.RingGeometry(3.55, 3.8, 48), new T.MeshBasicMaterial({ color: 0xe98eff }))
  moon.add(corona)
  gate.add(moon)
  const pool = {},
    live = new Map()
  const shadow = new T.Mesh(
    new T.CircleGeometry(1, 16),
    new T.MeshBasicMaterial({ transparent: true, opacity: 0.32, color: 0x4c193c, depthWrite: false })
  )
  shadow.rotation.x = -Math.PI / 2
  const overlay = new T.Scene(),
    eye = new T.PerspectiveCamera(62, 1, 0.01, 8)
  const relics = colors.map(prism)
  const orbitals = new T.Group()
  const star = new T.Mesh(new T.OctahedronGeometry(0.024), new T.MeshBasicMaterial({ color: 0xf5a1ff }))
  for (let i = 0; i < 5; i++) {
    const shard = star.clone()
    shard.position.set(
      0.19 * Math.cos((tau * i) / 5),
      0.05 * Math.sin((tau * i) / 5),
      0.19 * Math.sin((tau * i) / 5)
    )
    orbitals.add(shard)
  }
  const cores = relics.map((r) => r.getObjectByName('core'))
  overlay.add(...relics, ambient.clone(), sun.clone())
  let current = relics[0],
    portrait = false,
    scale = 1
  const ray = new T.Mesh(
    new T.CylinderGeometry(0.026, 0.05, 1, 7),
    new T.MeshBasicMaterial({ color: 0x73ffff, transparent: true })
  )
  const axis = new T.Vector3(0, 1, 0)
  const blast = new T.Mesh(
    new T.TorusGeometry(1, 0.052, 6, 55),
    new T.MeshBasicMaterial({ color: 0xc2ffff, transparent: true })
  )
  blast.rotation.x = Math.PI / 2
  const sparks = Array.from({ length: 64 }, () => {
    const p = rune.clone()
    p.visible = false
    world.add(p)
    return p
  })
  let index = 0,
    rayTime = -10,
    shock = -10
  const forks = []
  world.add(ray, blast)
  // При отключённом движении заставка неподвижна. Запоминаем только
  // последний кадр заставки, но не кадры боя и не состояние симуляции.
  let stillTitle = null
  canvas.addEventListener('webglcontextrestored', () => {
    stillTitle = null
  })
  function resize() {
    stillTitle = null
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight)
    // Ограничиваем число физических пикселей, не размер HUD: DOM и камера остаются в CSS-пикселях.
    renderer.setPixelRatio(Math.min(1.7, devicePixelRatio, Math.sqrt(1650000 / (w * h))))
    renderer.setSize(w, h, false)
    portrait = w < h
    camera.aspect = eye.aspect = w / h
    camera.fov = portrait ? 86 : 68
    camera.updateProjectionMatrix()
    eye.updateProjectionMatrix()
    scale = Math.min(1, w / h)
  }
  new ResizeObserver(resize).observe(canvas)
  resize()
  function reset(s) {
    stillTitle = null
    for (const p of sparks) p.visible = false
    shock = rayTime = -10
    for (const fork of forks) fork.visible = false
    border.scale.set(s.limit, s.limit * (s.plan?.aspect ?? 1), 1)
    gate.rotation.z = 0
    const c = chapter(s.level)
    portal.color.setHSL((0.49 + c * 0.09) % 1, 1, 0.62)
    sun.color.setHSL([0.09, 0.12, 0.02, 0.08, 0.56][c % 5], 0.87, c % 5 === 0 ? 0.92 : 0.81)
    panorama.rotation.y = c * 0.36
    panorama.material.color.set([0xffffff, 0xffddb5, 0xb7e6ff, 0xecc4ff, 0xacc7ff][c % 5])
    drift.material.color.set([0xffdf8d, 0xffb49c, 0xafffff, 0xf2abff, 0xb4e3ff][c % 5])
    sky.offset.x = 1 + ((0.26 + 0.031 * c) % 1)
    if (landmark) landmark.visible = false
    landmark = null
    floor.material.color.set(0xffffff)
    world.fog.color.set(0xffda99)
    border.material.color.set(0x077a86)
    if (s.plan) {
      const { theme, shift } = s.plan
      const colors = vistas[theme]
      if (!scenery.has(theme)) {
        const detail = vista(theme)
        scenery.set(theme, detail)
        world.add(detail)
      }
      landmark = scenery.get(theme)
      landmark.visible = true
      landmark.rotation.y = shift * 0.36
      floor.material.color.set(colors.floor)
      world.fog.color.set(colors.fog)
      border.material.color.set(colors.trim)
      portal.color.set(colors.trim)
      sun.color.set(colors.light)
      drift.material.color.set(colors.trim)
      panorama.material.color.set(colors.sky)
    }
  }
  function emit(s, kind, e) {
    const h = s.hero
    if (kind === 'light') {
      const a = new T.Vector3(0.29, -0.29, -0.74).applyQuaternion(camera.quaternion).add(camera.position)
      const b = e
        ? new T.Vector3(e.x, height(s, e), e.z)
        : camera.getWorldDirection(new T.Vector3()).multiplyScalar(44).add(camera.position)
      ray.position.lerpVectors(a, b, 0.5)
      ray.scale.y = a.distanceTo(b)
      ray.quaternion.setFromUnitVectors(axis, b.sub(a).normalize())
      ray.material.color.copy(current.getObjectByName('core').material.color)
      rayTime = s.elapsed
    }
    if (kind === 'chain' && !reduced.matches) {
      // Не более двух ответвлений; не создаём их в обычной кампании.
      for (const [i, other] of e.side.entries()) {
        if (!forks[i]) {
          const fork = ray.clone()
          fork.material = new T.MeshBasicMaterial({ color: 0xffd74a })
          forks.push(fork)
          world.add(fork)
        }
        const fork = forks[i]
        const a = new T.Vector3(e.from.x, height(s, e.from), e.from.z)
        const b = new T.Vector3(other.x, height(s, other), other.z)
        fork.position.lerpVectors(a, b, 0.5)
        fork.scale.y = a.distanceTo(b)
        fork.quaternion.setFromUnitVectors(axis, b.sub(a).normalize())
        fork.visible = true
        fork.userData.until = s.elapsed + 0.14
      }
    }
    if (kind === 'pulse') {
      shock = s.elapsed
      blast.position.set(h.x, 0.65, h.z)
    }
    if (!reduced.matches && (kind === 'burst' || kind === 'ward' || (kind === 'light' && e))) {
      for (let i = 0; i < (kind === 'burst' ? 15 : kind === 'ward' ? 7 : 4); i++) {
        const p = sparks[index++ % sparks.length]
        p.visible = true
        p.userData = {
          x: e.x,
          y: height(s, e),
          z: e.z,
          vx: Math.random() * 12 - 6,
          vy: Math.random() * 7,
          vz: Math.random() * 12 - 6,
          start: s.elapsed,
        }
      }
    }
  }
  function removeActor(a) {
    world.remove(a.model, a.shade)
    if (a.lane) world.remove(a.lane)
  }
  function orb(split) {
    const shell = new T.Mesh(
      new T.IcosahedronGeometry(split ? 0.31 : 0.39),
      new T.MeshBasicMaterial({ color: split ? 0xff80c8 : 0xff2646 })
    )
    const halo = new T.Mesh(
      new T.TorusGeometry(split ? 0.42 : 0.44, 0.031, 5, 16),
      new T.MeshBasicMaterial({ color: split ? 0xffd0eb : 0xff8a82 })
    )
    halo.name = 'badge'
    shell.add(halo)
    return shell
  }
  function actor(e, type, y, scale, rot = 0, anim = 0, still = false) {
    let a = live.get(e.id)
    if (a && a.type !== type) {
      removeActor(a)
      a = null
    }
    if (!a) {
      if (!pool[type]) {
        pool[type] =
          type === 'orb' || type === 'split'
            ? orb(type === 'split')
            : type === 'heal' || type === 'power'
              ? gift(type === 'power')
              : sentinel(type)
      }
      a = { model: pool[type].clone(), shade: shadow.clone(), type }
      a.wingL = a.model.getObjectByName('flankL')
      a.wingR = a.model.getObjectByName('flankR')
      a.badge = a.model.getObjectByName('badge')
      a.ward = a.model.getObjectByName('ward')
      if (type === 'lance') {
        a.lane = lane()
        world.add(a.lane)
      }
      live.set(e.id, a)
      world.add(a.model, a.shade)
    }
    a.model.position.set(e.x, y, e.z)
    a.model.rotation.set(0, rot, e.stun ? 0.26 : 0)
    a.model.scale.setScalar(scale)
    a.shade.position.set(e.x, 0.026, e.z)
    a.shade.scale.setScalar(scale * 0.88)
    const phase = still ? 0 : anim + (e.phase ?? e.id * 0.319)
    if (a.wingL) {
      const motion = still ? 0 : Math.sin(phase * (type === 'wing' ? 9.5 : 4.1))
      const tilt = type === 'lance' && (e.wind || e.rush) ? 0.48 : 0
      a.wingL.rotation.y = (type === 'wing' ? motion * 0.54 : motion * 0.23) + tilt
      a.wingR.rotation.y = -a.wingL.rotation.y
      a.wingL.rotation.z = motion * (type === 'weaver' ? 0.54 : 0.16)
      a.wingR.rotation.z = -a.wingL.rotation.z
    }
    if (a.ward) {
      a.ward.visible = !!e.ward
      a.ward.rotation.z = phase * 0.79
    }
    if (a.badge) {
      a.badge.rotation.z = type === 'heal' ? 0 : phase * (type === 'power' ? 2.7 : 4.3)
      a.badge.rotation.y = type === 'power' ? 0.28 * Math.sin(phase * 2.7) : type === 'heal' ? 0 : phase * 5.1
      a.badge.scale.setScalar(type === 'heal' ? 1 + Math.sin(phase * 3.2) * 0.085 : 1)
    }
    if (a.lane) {
      a.lane.visible = !!e.wind
      if (e.wind) {
        const { dx, dz } = e.wind,
          d = (LANCE.speed * LANCE.rush) / 2
        a.model.rotation.y = a.lane.rotation.y = Math.atan2(dx, dz)
        a.lane.position.set(e.x + dx * d, 0.092, e.z + dz * d)
      } else if (e.rush) {
        a.model.rotation.y = Math.atan2(e.rush.dx, e.rush.dz)
      }
    }
    a.used = true
  }
  renderer.autoClear = false
  function draw(s, skin, t, ready, effect) {
    const h = s.hero
    // Убираем декоративное движение, не меняя траектории и геометрию симуляции.
    const still = reduced.matches
    if (ready && still) {
      if (stillTitle?.skin === skin && stillTitle?.effect === effect) return
      stillTitle = { skin, effect }
    } else stillTitle = null
    const anim = still ? 0 : t
    const bob = Math.sin(anim * 7) * 0.036
    camera.position.set(h.x, 1.7 + bob, h.z)
    const fov = (portrait ? 86 : 68) + (still ? 0 : Math.max(0, s.dash - 2.8) * 50)
    if (camera.fov !== fov) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
    camera.rotation.set(h.pitch, -h.yaw, 0, 'YXZ')
    danger.visible = !!s.mark
    if (s.mark) {
      danger.position.set(s.mark.x, 0.06, s.mark.z)
      danger.material.opacity = still ? 0.8 : 0.56 + 0.25 * Math.sin(t * 18)
    }
    hazardHalo.visible = false
    for (const dot of hazardDots) dot.visible = false
    if (s.hazard) {
      emberMat.opacity = still ? 0.49 : 0.42 + 0.09 * Math.sin(anim * 8)
      s.hazard.marks.forEach((mark, i) => {
        const markMesh = mark.inner ? hazardHalo : hazardDots[i]
        markMesh.position.set(mark.x, 0.079, mark.z)
        markMesh.scale.setScalar(mark.outer)
        markMesh.visible = true
      })
    }
    gate.rotation.z = anim * 0.25
    const sigil = s.nextShrine ?? activeShrine(s)
    templeRing.visible = !!sigil
    if (sigil) {
      // Голубой шестиугольник собирается в золотой круг к началу волны.
      const preview = !!s.nextShrine
      const fall = preview && !still ? (s.wait / WAVE_BREAK) ** 2 : 0
      templeRing.position.set(sigil.x, 0.066, sigil.z)
      templeRing.rotation.y = anim * 0.64
      base.visible = !preview
      // Грани слетаются к центру по мере набора печати. Если выйти из
      // святилища, движение плавно разворачивается по реальному заряду.
      const progress = still || preview ? 0 : sigil.charge
      const gather = progress * progress * (3 - 2 * progress)
      const radius = 1 - gather * 0.55
      facets.scale.set(radius, 1, radius)
      facets.rotation.y = (fall + gather * 0.5) * Math.PI
      facets.position.y = fall * 2.4 + gather * 1.05
      marker.rotation.y = anim * 2.7
      marker.position.y = 1.35 + Math.sin(anim * 3) * 0.17 + fall * 2.4
      marker.material.emissive.set(preview ? 0x007eaa : 0xdd7402)
      marker.material.color.set(preview ? 0x9bfaff : [0x67ff99, 0x9ffff9, 0xff90eb][sigil.boon])
      inlay.scale.setScalar(preview ? 1 + fall * 0.45 : 1 + sigil.charge * 0.39)
      bronze.color.set(preview ? 0x64efff : sigil.charge > 0 ? 0xffffe7 : 0xffbf22)
    }
    drift.rotation.y = anim * 0.038
    drift.position.y = 0.56 * Math.sin(anim)
    if (landmark) landmark.getObjectByName('beacons').position.y = 0.33 * Math.sin(anim * 1.61)
    moon.visible = effect
    if (effect) ray.material.color.set(0xd67aff)
    const face = (e) => Math.atan2(h.x - e.x, h.z - e.z)
    for (const a of live.values()) a.used = false
    for (const e of s.enemies)
      actor(
        e,
        e.type,
        ready ? e.size * 1.52 + Math.sin(anim * 3 + e.phase) * 0.15 : height(s, e),
        e.size,
        face(e),
        anim,
        still
      )
    for (const e of s.gifts)
      actor(e, e.type, 1 + Math.sin(anim * (e.type === 'heal' ? 3.2 : 5)) * 0.17, 1, face(e), anim, still)
    for (const e of s.orbs)
      actor(
        e,
        e.split ? 'split' : 'orb',
        1.45,
        0.95 + Math.sin(anim * 19) * 0.13,
        Math.atan2(e.vx, e.vz),
        anim,
        still
      )
    for (const [id, a] of live)
      if (!a.used) {
        removeActor(a)
        live.delete(id)
      }
    for (const p of sparks)
      if (p.visible) {
        const d = p.userData,
          a = s.elapsed - d.start
        p.visible = !still && a < 0.55
        p.position.set(d.x + d.vx * a, d.y + a * (d.vy - 15 * a), d.z + d.vz * a)
        p.scale.setScalar((0.58 - a) * 0.64)
      }
    for (const fork of forks) if (still || s.elapsed >= fork.userData.until) fork.visible = false
    ray.visible = s.elapsed - rayTime < 0.083
    ray.material.opacity = 1 - (s.elapsed - rayTime) * 11
    blast.visible = !still && s.elapsed - shock < 0.48
    blast.material.opacity = 1 - (s.elapsed - shock) * 2
    blast.scale.setScalar((s.elapsed - shock) * 22)
    current = relics[skin]
    for (const r of relics) r.visible = r === current
    if (effect && orbitals.parent !== current) current.add(orbitals)
    orbitals.visible = effect
    orbitals.rotation.y = anim * 2
    orbitals.position.y = 0.12 + Math.sin(anim * 3) * 0.03
    const core = cores[skin]
    const flash = still ? 0 : s.flash
    core.rotation.y = anim * 1.65
    core.position.y = 0.107 + Math.sin(anim * 3) * 0.035
    core.material.emissiveIntensity = 0.33 + flash * 10
    current.scale.setScalar(0.91 * scale)
    current.rotation.set(0.05, -0.27, -0.23 + flash * 1.4)
    current.position.set(
      (portrait ? 0.32 : 0.54) * scale,
      -0.51 + (portrait ? 0.094 : 0) + bob * 0.33,
      -1.23 + flash * 1.4
    )
    renderer.clear()
    renderer.render(world, camera)
    renderer.clearDepth()
    renderer.render(overlay, eye)
  }
  return { draw, emit, reset }
}
