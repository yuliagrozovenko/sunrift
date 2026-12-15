import { launchBrowser } from './browser.mjs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const out = process.argv[2] || 'release/screens/score-samples'
const routes = new Map(
  await Promise.all(
    ['sound', 'score', 'campaign', 'expedition'].map(async (s) => [
      '/' + s + '.js',
      await readFile('src/' + s + '.js'),
    ])
  )
)
const browser = await launchBrowser()
await mkdir(out, { recursive: true })
try {
  const page = await browser.newPage()
  await page.route('**/*', (r) => {
    const url = new URL(r.request().url())
    if (url.hostname !== 'test.invalid') return r.abort()
    const module = routes.get(url.pathname)
    if (module) return r.fulfill({ body: module, contentType: 'application/javascript' })
    if (url.pathname === '/')
      return r.fulfill({ body: '<!doctype html><title>Sunrift score</title>', contentType: 'text/html' })
    return r.abort()
  })
  await page.goto('https://test.invalid/')
  const manifest = []
  for (const level of [1, 241, 500]) {
    const result = await page.evaluate(async (level) => {
      const { compileScore } = await import('/score.js')
      const { scheduleTone, scoreTones } = await import('/sound.js')
      const { chapters } = await import('/campaign.js')
      const s = compileScore(level),
        seconds = Math.ceil(s.slotSeconds * s.barSlots * 8),
        rate = 22050
      const ctx = new OfflineAudioContext(1, rate * seconds, rate)
      const sum = ctx.createGain()
      sum.gain.setValueAtTime(0.72 * 0.74, 0)
      sum.gain.setValueAtTime(0.72 * 0.74, seconds - 0.18)
      sum.gain.linearRampToValueAtTime(0, seconds)
      sum.connect(ctx.destination)
      for (let step = 0; step * s.slotSeconds < seconds; ++step) {
        for (const { tone, level } of scoreTones(s, step, 'battle')) {
          const weighted = [...tone]
          weighted[3] *= level
          scheduleTone(ctx, sum, weighted, step * s.slotSeconds)
        }
      }
      const pcm = (await ctx.startRendering()).getChannelData(0)
      let peak = 0
      for (const a of pcm) peak = Math.max(peak, Math.abs(a))
      // Only preview loudness is normalized; the shipped game keeps its own mix.
      const boost = 0.55 / Math.max(peak, 0.001)
      const bytes = new Uint8Array(pcm.length * 2)
      const view = new DataView(bytes.buffer)
      for (let i = 0; i < pcm.length; i++) view.setInt16(i * 2, Math.round(pcm[i] * boost * 32767), true)
      let bin = ''
      for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192))
      return { pcm: btoa(bin), rate, seconds, chapter: chapters[s.chapter].name, bpm: s.bpm, gain: boost }
    }, level)
    const pcm = Buffer.from(result.pcm, 'base64')
    const wav = Buffer.alloc(44)
    wav.write('RIFF', 0)
    wav.writeUInt32LE(pcm.length + 36, 4)
    wav.write('WAVEfmt ', 8)
    wav.writeUInt32LE(16, 16)
    wav.writeUInt16LE(1, 20)
    wav.writeUInt16LE(1, 22)
    wav.writeUInt32LE(result.rate, 24)
    wav.writeUInt32LE(result.rate * 2, 28)
    wav.writeUInt16LE(2, 32)
    wav.writeUInt16LE(16, 34)
    wav.write('data', 36)
    wav.writeUInt32LE(pcm.length, 40)
    const file = 'sunrift-arena-' + level + '.wav'
    await writeFile(out + '/' + file, Buffer.concat([wav, pcm]))
    manifest.push({
      file,
      arena: level,
      chapter: result.chapter,
      bpm: result.bpm,
      seconds: result.seconds,
      gain: result.gain,
    })
  }
  await writeFile(out + '/manifest.json', JSON.stringify(manifest, null, 2) + '\n')
  console.log(JSON.stringify(manifest))
} finally {
  await browser.close()
}
