import './style.css'
import { $, session, label } from './session.js'
import { chapters, chapter, clamp } from './campaign.js'
import { activeShrine, arena, step } from './game.js'
import { kitStatus, ROUTE } from './sortie.js'
import { scene } from './scene.js'
import { BOONS, fieldGuide } from './field-guide.js'
import { soundScene } from './sound.js'
import { bindAndroid, restore } from './android/lifecycle.js'
const android = import.meta.env.MODE === 'rustore' || import.meta.env.MODE === 'rustore-demo'
const options = {
  title: 'Солнечный разлом',
  map: 'Выбор арены',
  next: 'Следующая арена',
  final: 'Разлом запечатан',
  success: 'Арена зачищена',
  loss: 'Стражи победили',
  shop: 'Кристаллы',
  coin: 'оск.',
  skinLabel: 'Цвет луча',
  skins: ['Лазурит', 'Рубин', 'Аметист', 'Нефрит', 'Сердце солнца'],
  colors: ['#18dcff', '#ff135a', '#bf56ff', '#14ffac', '#ffb900'],
  help: `<div class="field-manual" tabindex="-1">
  <p>Переживите все волны. Красные точки на радаре — стражи, зелёные — бонусы. Если мало здоровья, ищите крест. Ромб усиливает удар на 6 секунд.</p>
  <dl><dt>Клавиатура и мышь</dt><dd>WASD или ↑ ↓ — движение; мышь или ← → — обзор. Удерживайте левую кнопку или пробел для атаки. Если мышь не захвачена, зажмите кнопку и ведите по сцене.</dd>
  <dt>Сенсорный экран</dt><dd>Джойстик слева двигает героя. Правой рукой ведите по арене для обзора. Когда цель в прицеле, кристалл атакует сам.</dd>
  <dt>Рывок и импульс</dt><dd>Shift или «Рывок» ненадолго защищает. Q или ✷ отбрасывает врагов и гасит сферы.</dd></dl>
  <details><summary>Святилища и награды</summary><p>Задержитесь в золотом круге на 0,61 с до конца волны. Вне круга заряд убывает. Под радаром виден бонус: лечение, импульс или усиление. Между волнами голубой пунктир указывает следующее святилище; заряд начнётся, когда круг станет золотым.</p>
  <p>Крест лечит, ромб усиливает на 6 секунд. Для дополнительных звёзд сохраните 65 здоровья и действуйте быстро. Соберите нужное число печатей и завершите арену для знака солнца и 20 осколков.</p></details>
  <details><summary>Бури и новые стражи</summary><p>Уходите от красных сфер. Во время бури покиньте красный круг за две секунды. С арены 161 щит можно разбить выстрелами или снять импульсом. Уйдите с дорожки копейщика и с подсвеченной огненной полосы или круга. Прядильщик выпускает две сферы.</p></details>
  <details><summary>Журнал и атлас</summary><p>Откройте журнал в паузе, клавишей J или касанием подписи под радаром: там видны печати, бонус и подсказки против стражей. В «Выборе арены» откройте «Звёздный атлас», чтобы найти пройденные арены без трёх звёзд или знака солнца и узнать условия для повтора.</p></details></div>`,
}
const touch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0
$('game').classList.toggle('touch', touch)
const canvas = $('scene')
let renderer
try {
  renderer = await scene(canvas, options.colors)
} catch (err) {
  $('splash').innerHTML = '<div class="launch">Нужен браузер с поддержкой WebGL 2</div>'
  throw err
}
const app = await session(options)
let state,
  ready,
  drag,
  move,
  locked = false,
  fire = false,
  pulse = false,
  dash = false,
  last = 0,
  bank = 0,
  waveBegan = 0,
  noteEnd = 0
const keys = new Set()
function load(level, kit = null) {
  state = arena(level, kit)
  if (android) {
    const resumed = restore(state, app.data.run)
    $('go').firstChild.nodeValue = resumed ? 'Продолжить бой ' : 'В бой '
  }
  ready = true
  bank = noteEnd = waveBegan = 0
  display('')
}
function suspend() {
  // Удерживаем и состояние генератора внутри arena(), и неполный такт симуляции.
  const paused = [state, ready, bank, noteEnd, waveBegan]
  const note = $('note').textContent
  return () => {
    ;[state, ready, bank, noteEnd, waveBegan] = paused
    display(note)
  }
}
function display(note) {
  renderer.reset(state)
  $('zone').textContent = chapters[chapter(state.level)].name + (state.storm ? ' · Буря' : '')
  $('controls').textContent = touch
    ? 'Джойстик слева · Обзор пальцем · Автоатака'
    : 'WASD — движение  ·  Мышь — обзор и атака  ·  Q — импульс'
  $('hud').hidden = ready
  $('splash').hidden = !ready
  $('go').disabled = false
  $('note').textContent = note
  update()
  renderer.draw(state, app.skin, state.elapsed, ready, app.effect)
}
function lock() {
  if (!touch && canvas.requestPointerLock && !document.pointerLockElement) {
    try {
      canvas.requestPointerLock()?.catch(() => {})
    } catch {}
  }
}
function start() {
  if (!ready || $('modal').open) return
  ready = false
  $('hud').hidden = false
  $('splash').hidden = true
  app.start()
  lock()
  app.cue('start')
}
function focus(on) {
  if (on) {
    // Закрытие диалога восстанавливает фокус на кнопке «Пауза»; пробел нужен для боя.
    if (
      document.activeElement === $('menu') ||
      (state.relics && document.activeElement instanceof HTMLButtonElement)
    )
      document.activeElement.blur()
    return
  }
  keys.clear()
  drag = move = null
  fire = pulse = dash = false
  $('stick').firstChild.style.transform = ''
  // Уведомление о добровольном выходе может прийти уже после возврата
  // из журнала. Оно не означает, что игрок снова нажал Escape.
  locked = false
  if (document.pointerLockElement === canvas) document.exitPointerLock()
}
$('go').onclick = start
const boonButton = $('boon')
boonButton.onclick = app.guide
document.addEventListener('pointerlockchange', () => {
  const was = locked
  locked = app.active && document.pointerLockElement === canvas
  // Запрос захвата из предыдущего кадра мог завершиться в открытом меню.
  if (!app.active && document.pointerLockElement === canvas) document.exitPointerLock()
  if (was && !locked && app.active) app.menu()
})
addEventListener('keydown', (e) => {
  if (e.repeat || $('modal').open) return
  const activate = e.code === 'Space' || e.code === 'Enter'
  // Клавиши на кнопках активируют саму кнопку, а не атаку или старт арены.
  if (
    activate &&
    e.target instanceof Element &&
    e.target.closest('button, a[href], input, select, textarea, summary, [contenteditable="true"]')
  )
    return
  if (ready && activate) {
    e.preventDefault()
    start()
    return
  }
  if (!app.active) return
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
  keys.add(e.code)
  if (e.code === 'KeyQ') pulse = true
  if (e.code.startsWith('Shift')) dash = true
})
addEventListener('keyup', (e) => keys.delete(e.code))
function look(dx, dy, scale) {
  const h = state.hero
  h.yaw += dx * scale
  h.pitch = clamp(h.pitch - dy * scale * 0.67, -0.59, 0.66)
}
document.addEventListener('mousemove', (e) => {
  if (locked && app.active) look(e.movementX, e.movementY, 0.0028)
})
canvas.onpointerdown = (e) => {
  if (!app.active) return
  if (e.pointerType === 'mouse') {
    fire = true
    lock()
  }
  if (!locked) {
    canvas.setPointerCapture(e.pointerId)
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
  }
}
canvas.onpointermove = (e) => {
  if (!locked && drag?.id === e.pointerId && app.active) {
    look(e.clientX - drag.x, e.clientY - drag.y, touch ? 0.008 : 0.005)
    drag.x = e.clientX
    drag.y = e.clientY
  }
}
function release(e) {
  if (drag?.id === e.pointerId) drag = null
  if (e.pointerType === 'mouse') fire = false
}
window.addEventListener('pointerup', release)
window.addEventListener('pointercancel', release)
const stick = $('stick')
function steer(e) {
  if (move?.id !== e.pointerId) return
  const b = stick.getBoundingClientRect()
  const x = e.clientX - b.x - b.width * 0.5,
    y = e.clientY - b.y - b.height * 0.5
  const r = b.width * 0.31,
    d = Math.max(r, Math.hypot(x, y))
  move.x = x / d
  move.y = y / d
  stick.firstChild.style.transform = `translate(${move.x * r}px,${move.y * r}px)`
}
stick.onpointerdown = (e) => {
  stick.setPointerCapture(e.pointerId)
  move = { id: e.pointerId }
  steer(e)
}
stick.onpointermove = steer
stick.onlostpointercapture = () => {
  move = null
  stick.firstChild.style.transform = ''
}
$('dash').onclick = () => (dash = true)
$('pulse').onclick = () => (pulse = true)
function emit(kind, e) {
  renderer.emit(state, kind, e)
  if (kind === 'wave') waveBegan = state.elapsed
  if (kind === 'chain' || kind === 'block') {
    app.cue(kind === 'block' ? 'ward' : 'power')
    // Не затираем подсказку бури, даже если сработал набор.
    if (!state.mark) {
      $('note').textContent = kind === 'block' ? 'Удар отражён' : 'Цепь · ' + (e.side.length + 1)
      noteEnd = state.elapsed + 0.8
    }
    return
  }
  app.cue(kind === 'seal' ? 'seal' + state.shrine.boon : kind)
  const text = {
    seal: ['Печать · Лечение', 'Печать · Импульс готов', 'Печать · Усиление'][state.shrine.boon],
    storm: 'Выйдите из круга',
    hazard: e?.kind === 'halo' ? 'Покиньте кольцо' : 'Покиньте огонь',
    heal: 'Лечение',
    power: 'Сила солнца',
    pulse: 'Импульс',
  }
  if (text[kind]) {
    $('note').textContent = text[kind]
    noteEnd = state.elapsed + 1
  }
}
const radarCanvas = $('radar')
const ctx = radarCanvas.getContext('2d')
function radarDot(context, x, y, r, color) {
  context.fillStyle = color
  context.beginPath()
  context.arc(x, y, r, 0, Math.PI * 2)
  context.fill()
}
// Диск, контур и сектор одинаковы при любом повороте: они уже повёрнуты к игроку.
const backdrop = document.createElement('canvas')
backdrop.width = radarCanvas.width
backdrop.height = radarCanvas.height
const trim = backdrop.getContext('2d')
trim.setTransform(2, 0, 0, 2, 114, 114)
radarDot(trim, 0, 0, 55, '#1c1029b5')
trim.strokeStyle = '#ffefb9a1'
trim.lineWidth = 1.5
trim.stroke()
trim.fillStyle = '#ffec9933'
trim.beginPath()
trim.moveTo(-34, -37)
trim.lineTo(0, 0)
trim.lineTo(34, -37)
trim.fill()

function radar(s, glyph) {
  const h = s.hero
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, radarCanvas.width, radarCanvas.height)
  ctx.drawImage(backdrop, 0, 0)
  ctx.setTransform(2, 0, 0, 2, 114, 114)
  const c = Math.cos(h.yaw),
    b = Math.sin(h.yaw)
  // Метки опасности стоят в тех же координатах, что и круги на земле.
  if (s.hazard) {
    ctx.save()
    ctx.beginPath()
    ctx.arc(0, 0, 52, 0, Math.PI * 2)
    ctx.clip()
    ctx.strokeStyle = '#ffac98'
    ctx.lineWidth = 1.6
    for (const mark of s.hazard.marks) {
      const x = mark.x - h.x,
        z = mark.z - h.z
      for (const r of [mark.inner, mark.outer])
        if (r) {
          ctx.beginPath()
          ctx.arc((x * c + z * b) * 2.4, (-x * b + z * c) * 2.4, r * 2.4, 0, Math.PI * 2)
          ctx.stroke()
        }
    }
    ctx.restore()
  }
  for (const group of [s.enemies, s.gifts])
    for (const p of group) {
      const x = p.x - h.x,
        z = p.z - h.z,
        v = Math.min(2.4, 49 / Math.hypot(x, z))
      radarDot(
        ctx,
        (x * c + z * b) * v,
        (-x * b + z * c) * v,
        p.type === 'titan' ? 6 : 3.4,
        p.hp ? '#ff604c' : '#53ffb0'
      )
    }
  if (glyph) {
    const dx = glyph.x - h.x,
      dz = glyph.z - h.z,
      v = Math.min(2.4, 48 / Math.hypot(dx, dz))
    ctx.beginPath()
    ctx.arc((dx * c + dz * b) * v, (-dx * b + dz * c) * v, 6, 0, Math.PI * 2)
    ctx.lineWidth = 2
    ctx.strokeStyle = s.nextShrine ? '#64efff' : '#ffce48'
    if (s.nextShrine) ctx.setLineDash([1.5 * Math.PI])
    ctx.stroke()
    if (s.nextShrine) ctx.setLineDash([])
    if (glyph.charge > 0) {
      ctx.beginPath()
      ctx.arc(0, 0, 53, -Math.PI / 2, Math.PI * (2 * glyph.charge - 0.5))
      ctx.lineWidth = 4
      ctx.stroke()
    }
  }
  radarDot(ctx, 0, 0, 4, '#ffec73')
}
function update() {
  const s = state
  const boss = s.enemies.find((e) => e.type === 'titan')
  const panel = $('boss')
  if (panel.hidden !== !boss) panel.hidden = !boss
  if (boss) {
    panel.querySelector('em').style.width = (boss.hp / boss.max) * 100 + '%'
    const title = panel.querySelector('span')
    const phase = boss.hp * 2 <= boss.max ? 'Ярость титана' : 'Титан'
    if (title.textContent !== phase) title.textContent = phase
  }
  label('dash', s.dash ? 'Рывок · ' + Math.ceil(s.dash) + ' с' : touch ? 'Рывок' : 'Shift · Рывок')
  $('dash').classList.toggle('charging', !!s.dash)
  if (s.relics) {
    label('zone', kitStatus(s.relics) + (s.storm ? ' · Буря' : ''))
    label('stage', 'Вылазка ' + (ROUTE.indexOf(s.level) + 1) + '/' + ROUTE.length + ' · №' + s.level)
  } else {
    label(
      'stage',
      'Арена ' + String(s.level).padStart(2, '0') + ' · ◆ ' + Math.min(s.seals, s.sealGoal) + '/' + s.sealGoal
    )
  }
  label('wave', 'Волна ' + s.wave + ' / ' + s.waves)
  label('left', 'Врагов ' + s.enemies.length)
  label('hp', s.hp)
  $('bar').style.width = s.hp + '%'
  label('power', s.power ? 'Сила ×2 · ' + Math.ceil(s.power) : '')
  label('cd', s.pulse ? Math.ceil(s.pulse) + ' с' : touch ? 'Импульс' : 'Q · Импульс')
  $('aim').classList.toggle('hit', s.hit > 0)
  $('vignette').style.boxShadow = s.hurt ? 'inset 0 0 14vmin 7vmin rgba(219,18,42,' + s.hurt * 1.6 + ')' : ''
  const glyph = s.nextShrine ?? activeShrine(s)
  boonButton.classList.toggle('preview', !!s.nextShrine)
  boonButton.classList.toggle('guide-only', !glyph)
  const boon = glyph ? BOONS[glyph.boon].title : ''
  const chip = boon || 'Журнал'
  if (boonButton.textContent !== chip) {
    label('boon', chip)
    boonButton.setAttribute('aria-label', (boon ? boon + '. ' : '') + 'Открыть журнал арены')
  }
  if (s.elapsed > noteEnd) {
    if (s.nextShrine) label('note', 'Волна через ' + Math.ceil(s.wait) + ' с')
    else label('note', glyph?.charge ? 'Печать · ' + Math.floor(glyph.charge * 100) + '%' : '')
  }
  radar(s, glyph)
  if (!s.result) app.score(soundScene(s.wait, !!boss, s.elapsed - waveBegan))
}
function axis(a, b) {
  return Number(keys.has(a)) - Number(keys.has(b))
}
const checkpoint = android ? bindAndroid(app, () => !ready && state) : null
let lastDraw = 0
function frame(now) {
  const dt = Math.min(0.09, (now - last) / 1000)
  last = now
  if (app.active) {
    const input = {
      forward: axis('KeyW', 'KeyS') + axis('ArrowUp', 'ArrowDown') - (move?.y || 0),
      right: axis('KeyD', 'KeyA') + (move?.x || 0),
      turn: axis('ArrowRight', 'ArrowLeft'),
      fire: fire || keys.has('Space'),
      pulse,
      dash,
      assist: touch,
    }
    // Симуляция получает фиксированные шаги; одиночные действия расходуются только на первом шаге кадра.
    bank += dt
    while (bank >= 1 / 90) {
      step(state, input, 1 / 90, emit)
      bank -= 1 / 90
      pulse = dash = false
      input.pulse = input.dash = false
    }
    update()
    if (android) checkpoint(now)
    if (state.result)
      app.finish(
        state.result.stars,
        state.result.text + ' · Печати: ' + state.seals + ' · Цель: ' + state.sealGoal,
        state.seals >= state.sealGoal
      )
  }
  if (!document.hidden && (app.active || (ready && !$('modal').open && now - lastDraw > 50))) {
    renderer.draw(state, app.skin, ready ? now * 0.001 : state.elapsed, ready, app.effect)
    lastDraw = now
  }
  requestAnimationFrame(frame)
}
app.attach({
  load,
  focus,
  suspend,
  start,
  stageStats: () => ({ hp: state.hp, seconds: Math.ceil(state.elapsed), tally: state.relics.tally }),
  brief: () => fieldGuide(state),
})
requestAnimationFrame(frame)
