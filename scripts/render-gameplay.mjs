import { launchBrowser } from './browser.mjs'
import { mkdir, readFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { fresh } from '../src/campaign.js'

// Делаем снимки прямо из автономной сборки без скрытия HUD и подмены сцены.
// Учебный профиль открывает нужную арену, управление идёт через обычные клавиши.
const out = process.env.PROMO_DIR || 'promo'
const video = process.argv.includes('--video')
const silent = process.argv.includes('--silent')
const social = process.argv.includes('--social')
const portrait = process.argv.includes('--portrait')
const bytes = await readFile('release/Sunrift.html')
const browser = await launchBrowser()
const errors = []
await mkdir(out, { recursive: true })
async function open(level, mobile = false, movie = false) {
  const page = await browser.newPage({
    viewport: mobile
      ? { width: 360, height: 640 }
      : social
        ? { width: 1200, height: 600 }
        : { width: 1280, height: 720 },
    hasTouch: mobile,
    deviceScaleFactor: mobile ? 2 : 1,
  })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (r) =>
    r.request().url() === 'https://capture.invalid/'
      ? r.fulfill({ body: bytes, contentType: 'text/html; charset=utf-8' })
      : r.abort()
  )
  await page.addInitScript(
    (seed) => {
      localStorage.setItem('sunrift_v1:browser:expedition', JSON.stringify(seed))
      let index = 0,
        clock = 0
      const queue = new Map()
      window.requestAnimationFrame = (f) => {
        queue.set(++index, f)
        return index
      }
      window.cancelAnimationFrame = (id) => queue.delete(id)
      window.advance = (count = 1, dt = 1000 / 24) => {
        for (let i = 0; i < count; i++) {
          clock += dt
          const ticks = [...queue.values()]
          queue.clear()
          for (const f of ticks) f(clock)
        }
        if (document.querySelector('#hud').hidden || document.querySelector('#modal').open)
          throw Error('Not playing')
      }
    },
    {
      ...fresh(),
      level,
      stars: Array.from({ length: level - 1 }, (_, i) => (i % 5 === 1 ? 2 : 3)),
      medals: level > 10 ? [1, 2, 5, 7] : [],
      sound: false,
    }
  )
  await page.goto('https://capture.invalid/')
  await page.waitForSelector('#go:enabled')
  await page.evaluate(() => document.fonts.ready)
  if (mobile) await page.tap('#go')
  else if (movie) {
    // Курсор уже в центре, захват мыши не сдвигает камеру на первом кадре.
    await page.mouse.move(640, 360)
    await page.keyboard.press('Enter')
  } else await page.click('#go')
  await page.waitForSelector('#hud:not([hidden])')
  assert.ok((await page.textContent('#stage')).includes(String(level).padStart(2, '0')))
  return page
}
async function shots(level, mobile, plan) {
  const page = await open(level, mobile)
  try {
    let time = 0
    for (const [frame, name, key] of plan) {
      if (key) await page.keyboard.down(key)
      await page.evaluate((n) => window.advance(n, 1000 / 12), frame - time)
      time = frame
      await page.screenshot({ path: out + '/' + name + '.jpg', quality: 94 })
      console.log(name, level, frame, await page.textContent('#left'))
    }
    if (level === 500 && !social) {
      await page.keyboard.press('p')
      for (const act of ['map', 'atlas']) await page.click('[data-act="' + act + '"]')
      await page.waitForSelector('.atlas-card')
      await page.screenshot({ path: out + '/atlas.jpg', quality: 93, animations: 'disabled' })
    }
  } finally {
    await page.close()
  }
}

async function record() {
  const music = 'release/screens/score-samples/sunrift-arena-500.wav'
  if (!silent) await readFile(music)
  const page = await open(500, portrait, true)
  const encoder = spawn(
    process.env.FFMPEG || 'ffmpeg',
    [
      '-nostdin',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'image2pipe',
      '-framerate',
      '24',
      '-vcodec',
      'mjpeg',
      '-i',
      'pipe:0',
      ...(silent ? ['-an'] : ['-i', music]),
      '-t',
      '6',
      ...(silent
        ? []
        : ['-af', 'afade=t=in:d=0.12,afade=t=out:st=5.65:d=0.35', '-c:a', 'aac', '-b:a', '96k']),
      '-c:v',
      'libx264',
      '-threads',
      '2',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '19',
      '-movflags',
      '+faststart',
      out + (portrait ? '/portrait.mp4' : '/gameplay.mp4'),
    ],
    { stdio: ['pipe', 'ignore', 'inherit'] }
  )
  const done = once(encoder, 'close')
  try {
    const keys = {
      0: ['down', 'Space'],
      43: ['press', 'KeyQ'],
      48: ['down', 'KeyA'],
      67: ['up', 'KeyA'],
      68: ['down', 'KeyS'],
      69: ['down', 'ArrowRight'],
      75: ['up', 'ArrowRight'],
      105: ['up', 'KeyS'],
      110: ['down', 'KeyD'],
      115: ['down', 'ArrowLeft'],
      120: ['up', 'ArrowLeft'],
      131: ['press', 'ShiftLeft'],
      140: ['up', 'KeyD'],
    }
    for (let frame = 0; frame < 144; frame++) {
      if (keys[frame]) {
        const [action, key] = keys[frame]
        await page.keyboard[action](key)
      }
      await page.evaluate(() => window.advance())
      const jpg = await page.screenshot({ type: 'jpeg', quality: 94 })
      if (!encoder.stdin.write(jpg)) await once(encoder.stdin, 'drain')
      if (frame % 24 === 0) {
        const left = await page.textContent('#left')
        console.log('frame', frame, left)
        if (frame === 24) assert.notEqual(left, 'Врагов 12', 'Не подтверждена атака на 500-й арене')
      }
    }
  } finally {
    encoder.stdin.end()
    await page.close()
  }
  assert.equal((await done)[0], 0)
}
try {
  if (social) {
    for (const [index, level] of [7, 160, 241, 373, 500].entries()) {
      await shots(level, false, [
        [[10, 12, 16, 19, 23][index], 'battle-0' + (index + 1), index % 2 === 0 ? 'Space' : null],
      ])
    }
  } else if (process.argv.includes('--extra')) {
    await shots(342, false, [[19, 'gameplay-3', 'Space']])
    await shots(214, true, [[17, 'mobile-3']])
  } else if (video) await record()
  else {
    await shots(160, false, [[9, 'gameplay']])
    await shots(500, false, [[23, 'action', 'Space']])
    await shots(7, true, [[10, 'mobile']])
    await shots(300, true, [[24, 'mobile-2']])
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
