import { launchBrowser } from './browser.mjs'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await launchBrowser()
try {
  const page = await browser.newPage()
  const parts = new Map(
    await Promise.all(
      ['sound', 'score', 'campaign', 'expedition'].map(async (name) => [
        '/' + name + '.js',
        await readFile('src/' + name + '.js'),
      ])
    )
  )
  await page.route('**/*', (r) => {
    const path = new URL(r.request().url()).pathname
    if (path === '/') return r.fulfill({ contentType: 'text/html', body: '<!DOCTYPE html>' })
    if (parts.has(path)) return r.fulfill({ contentType: 'application/javascript', body: parts.get(path) })
    return r.abort()
  })
  await page.goto('https://test.invalid/')
  // Полные восемь тактов боевого слоя в штатном миксе, до нормализации,
  // без звуков действий. Один контекст на арену, обработка порциями.
  const all = []
  for (let i = 1; i <= 500; i += 20) {
    const block = await page.evaluate(async (first) => {
      const { compileScore } = await import('/score.js')
      const { scoreTones, scheduleTone } = await import('/sound.js')
      const result = []
      for (let n = first; n < first + 20; n++) {
        const s = compileScore(n)
        const rate = 22050
        const samples = Math.ceil(s.slotSeconds * s.barSlots * 8 * rate)
        const ctx = new OfflineAudioContext(1, samples, rate)
        const bus = ctx.createGain()
        bus.gain.value = 0.72 * 0.74
        bus.connect(ctx.destination)
        for (let step = 0; step < 8 * s.barSlots; step++)
          for (const { tone, level } of scoreTones(s, step, 'battle')) {
            const next = tone.slice()
            next[3] *= level
            scheduleTone(ctx, bus, next, step * s.slotSeconds)
          }
        const pcm = (await ctx.startRendering()).getChannelData(0)
        // Общий RMS скроет пропажу отдельного такта, особенно тихой ответной части.
        const bars = Array.from({ length: 8 }, () => ({ energy: 0, count: 0 }))
        let peak = 0,
          sum = 0
        for (let i = 0; i < pcm.length; i++) {
          const v = pcm[i]
          const bar = bars[Math.min(7, Math.floor(i / (rate * s.slotSeconds * s.barSlots)))]
          bar.energy += v * v
          bar.count++
          peak = Math.max(peak, Math.abs(v))
          sum += v * v
        }
        const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pcm.buffer)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
        const minimumBarRms = Math.min(...bars.map((bar) => Math.sqrt(bar.energy / bar.count)))
        result.push({ n, peak, minimumBarRms, rms: Math.sqrt(sum / samples), samples, hash })
      }
      return result
    }, i)
    if (process.argv.includes('--detail')) console.log(JSON.stringify(block))
    all.push(...block)
  }
  assert.ok(
    all.every((x) => Number.isFinite(x.minimumBarRms) && x.minimumBarRms > 0.001),
    'silent bar'
  )
  assert.equal(all.length, 500)
  assert.equal(new Set(all.map(({ hash }) => hash)).size, 500)
  assert.ok(all.every((x) => Number.isFinite(x.peak) && x.peak > 0 && x.peak < 1 && x.rms > 0.001))
  console.log(
    JSON.stringify({
      n: all.length,
      distinctPCM: 500,
      measuredBars: all.length * 8,
      minimumBarRms: Math.min(...all.map((x) => x.minimumBarRms)),
      minRms: Math.min(...all.map((x) => x.rms)),
      maxRms: Math.max(...all.map((x) => x.rms)),
      maxPeak: Math.max(...all.map((x) => x.peak)),
    })
  )
} finally {
  await browser.close()
}
