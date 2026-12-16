import { launchBrowser } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import { unzipSync } from 'fflate'
import assert from 'node:assert/strict'
const browser = await launchBrowser()
try {
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  // Загружаем стили, шрифты и разметку выпуска. Это примерка длинных
  // подписей, а не прогон симуляции; работающие сборки проверяет smoke.mjs.
  const html = (await readFile('release/Sunrift.html', 'utf8')).replace(
    /<script[^>]*>[\s\S]*?<\/script>/g,
    ''
  )
  await page.setContent(html)
  const vk = unzipSync(await readFile('release/vk.zip'))
  const css = Object.keys(vk).find((path) => path.startsWith('assets/vk-insets-') && path.endsWith('.css'))
  assert.ok(css)
  await page.addStyleTag({ content: Buffer.from(vk[css]).toString('utf8') })
  await page.evaluate(async () => {
    await document.fonts.load('14px Title', 'Буря')
    await document.fonts.load('12px Body', 'Усиление')
    await document.fonts.ready
  })
  const issues = []
  let n = 0
  const sizes = [
    [320, 320],
    [320, 568],
    [360, 360],
    [360, 640],
    [390, 844],
    [375, 667],
    [413, 896],
    [430, 430],
    [480, 300],
    [568, 320],
    [640, 360],
    [667, 375],
    [768, 1024],
    [812, 375],
    [844, 390],
    [900, 500],
    [1024, 768],
    [1280, 720],
    [1920, 1080],
  ]
  // Проверяем обе стороны переходов между компактными и обычными стилями.
  for (const width of [320, 321, 360, 374, 412, 413, 414, 430, 480, 500, 501, 512, 552, 553, 640, 841, 936]) {
    for (const height of [320, 360, 400]) {
      if (!sizes.some(([w, h]) => w === width && h === height)) sizes.push([width, height])
    }
  }
  for (const [w, h] of sizes) {
    await page.setViewportSize({ width: w, height: h })
    for (const [touch, t, b, l, r] of [
      [false, 0, 0, 0, 0],
      [true, 0, 0, 0, 0],
      [true, 64, 40, 0, 0],
      [true, 44, 28, 0, 0],
      [true, 0, 0, 48, 0],
      [true, 0, 0, 0, 48],
      [true, 64, 40, 44, 48],
      [true, 72, 56, 44, 48],
    ]) {
      const result = await page.evaluate(
        ({ touch, t, b, l, r }) => {
          const d = document.documentElement
          d.toggleAttribute('data-vk-insets', t + b + l + r > 0)
          for (const [k, v] of Object.entries({ top: t, bottom: b, left: l, right: r }))
            d.style.setProperty('--inset-' + k, v + 'px')
          const get = (id) => document.getElementById(id)
          get('game').classList.toggle('touch', touch)
          const result = []
          const texts = {
            zone: 'Обитель титанов · Буря',
            stage: 'Арена 500 · ◆ 3/3',
            wave: 'Волна 5 / 5',
            left: 'Врагов 18',
            hp: '100',
            power: 'Сила ×2 · 6',
            note: 'Печать · Импульс готов',
            boon: 'Усиление',
            cd: touch ? 'Импульс' : 'Q · Импульс',
            dash: touch ? 'Рывок · 3 с' : 'Shift · Рывок',
            controls: touch
              ? 'Джойстик слева · Обзор пальцем · Автоатака'
              : 'WASD — движение  ·  Мышь — обзор и атака  ·  Q — импульс',
          }
          for (const [id, v] of Object.entries(texts)) get(id).textContent = v
          get('boss').hidden = false
          get('boss').querySelector('span').textContent = 'Ярость титана'
          get('aim').classList.add('hit')
          for (const ready of [true, false]) {
            get('splash').hidden = !ready
            get('hud').hidden = ready
            const ids = [
              'menu',
              'zone',
              'stage',
              'wave',
              'left',
              ...(ready
                ? ['title', 'go', 'controls']
                : [
                    'life',
                    'radar',
                    'boon',
                    'dash',
                    'pulse',
                    'aim',
                    'note',
                    'power',
                    'boss',
                    ...(touch ? ['stick'] : []),
                  ]),
            ]
            const seen = []
            for (const id of ids) {
              const el = id === 'title' ? document.querySelector('h1') : get(id)
              const range = document.createRange()
              range.selectNodeContents(el)
              const boxes = ['title', 'zone', 'stage', 'wave', 'left', 'note', 'controls'].includes(id)
                ? [...range.getClientRects()]
                : [el.getBoundingClientRect()]
              if (!boxes.some((box) => box.width && box.height)) result.push(['missing', id])
              for (let box of boxes) {
                if (id === 'aim') box = new DOMRect(box.x - 13, box.y - 13, box.width + 26, box.height + 26)
                if (!box.width || !box.height) continue
                const msg = (key) =>
                  result.push([key, id, ...[box.x, box.y, box.width, box.height].map(Math.round)])
                if (
                  box.left < l - 0.1 ||
                  box.right > innerWidth - r + 0.1 ||
                  box.top < t - 0.1 ||
                  box.bottom > innerHeight - b + 0.1
                )
                  msg('edge')
                for (const [other, p] of seen)
                  if (
                    other !== id &&
                    box.left < p.right - 0.5 &&
                    box.right > p.left + 0.5 &&
                    box.top < p.bottom - 0.5 &&
                    box.bottom > p.top + 0.5
                  )
                    msg(other)
                seen.push([id, box])
              }
            }
          }
          return result
        },
        { touch, t, b, l, r }
      )
      n += 2
      if (result.length)
        issues.push([
          w,
          h,
          touch ? t + '-' + l + '-' + r : 'pc',
          [...new Set(result.map(([a, b]) => a + ':' + b))].join(' '),
          result,
        ])
    }
  }
  console.log({ states: n, issues: issues.length })
  assert.deepEqual(issues, [])
} finally {
  await browser.close()
}
