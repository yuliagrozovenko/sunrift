import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
const root = process.env.PROMO_DIR || 'promo'
const listing = JSON.parse(await readFile(root + '/listing.ru.json', 'utf8'))
for (const [key, min, max] of [
  ['title', 1, 50],
  ['short', 1, 70],
  ['seo', 50, 160],
  ['about', 100, 1000],
  ['howToPlay', 100, 1000],
  ['moderatorNote', 1, 2048],
]) {
  const value = listing[key]
  assert.ok(typeof value === 'string' && value.trim().length >= min && value.length <= max, key)
  console.log(key, value.length)
}
const files = [
  ['cover.png', 'png', 800, 470],
  ['icon.png', 'png', 512, 512],
  ['action.jpg', 'mjpeg', 1280, 720],
  ['gameplay.jpg', 'mjpeg', 1280, 720],
  ['mobile.jpg', 'mjpeg', 720, 1280],
  ['mobile-2.jpg', 'mjpeg', 720, 1280],
  ['atlas.jpg', 'mjpeg', 1280, 720],
]
if (process.argv.includes('--social'))
  files.push(
    ['social/vk-universal.png', 'png', 576, 576],
    ['social/vk-catalog.png', 'png', 278, 278],
    ['social/vk-small.png', 'png', 150, 150],
    ['social/favicon.png', 'png', 32, 32],
    ['social/snippet.png', 'png', 1120, 630],
    ['social/hero.png', 'png', 1560, 520],
    ['gameplay-3.jpg', 'mjpeg', 1280, 720],
    ['mobile-3.jpg', 'mjpeg', 720, 1280],
    ...['maskable', 'sunfire', 'void_crown', 'sunrift_100', 'sunrift_500'].map((name) => [
      'social/' + name + '.png',
      'png',
      512,
      512,
    ]),
    ...Array.from({ length: 5 }, (_, i) => ['social/battle-0' + (i + 1) + '.jpg', 'mjpeg', 1200, 600])
  )
if (process.argv.includes('--video'))
  files.push(['gameplay.mp4', 'h264', 1280, 720], ['portrait.mp4', 'h264', 720, 1280])
const seen = new Set()
for (const [file, codec, width, height] of files) {
  const name = root + '/' + file
  const { format, streams } = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', name])
  )
  const v = streams.find((s) => s.codec_type === 'video')
  assert.deepEqual([v.codec_name, v.width, v.height], [codec, width, height], name)
  if (codec === 'h264') {
    assert.ok(
      format.format_name.includes('mp4') &&
        +format.size <= 100000000 &&
        +format.duration > 0 &&
        +format.duration <= 28
    )
    assert.ok(streams.some((s) => s.codec_type === 'audio' && s.codec_name === 'aac'))
    // FFprobe называет полный диапазон 4:2:0 yuvj420p в ряде сборок.
    assert.ok(v.pix_fmt === 'yuv420p' || (v.pix_fmt === 'yuvj420p' && v.color_range === 'pc'))
    assert.equal(v.avg_frame_rate, '24/1')
    assert.equal(+v.nb_frames, 144)
    assert.equal(+format.duration, 6)
  }
  const digest = createHash('sha256')
    .update(await readFile(name))
    .digest('hex')
  assert.ok(!seen.has(digest), file + ' duplicate')
  seen.add(digest)
  console.log(file, format.size, digest)
}
