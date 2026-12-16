import { zipSync, unzipSync } from 'fflate'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const dir = 'dist/rustore/'
const listing = JSON.parse(await readFile('promo/rustore/listing.ru.json', 'utf8'))
assert.ok(listing.title.length <= 30 && listing.short.length <= 80 && listing.full.length <= 4000)
assert.ok(listing.tagCandidates.length <= 5 && !listing.ads && !listing.purchases && !listing.login)
const files = {}
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const tree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim()
const dirty = execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim() !== ''
files['BUILD.txt'] = Buffer.from(
  'commit=' + commit + '\ntree=' + tree + '\nworking-tree-modified=' + dirty + '\n'
)
files['START.md'] = await readFile('docs/RUSTORE.md')
files['review.md'] = await readFile('promo/rustore/review.md')
files['privacy-draft.md'] = await readFile('promo/rustore/privacy-draft.md')
files['card/listing.ru.json'] = await readFile('promo/rustore/listing.ru.json')
const icon = await readFile('promo/icon.png')
assert.equal(icon.readUInt32BE(16), 512)
assert.equal(icon.readUInt32BE(20), 512)
assert.ok(icon.length < 3000000)
files['card/icon.png'] = icon
assert.ok(listing.screenshots.length >= 3)
const gallery = new Set()
for (const name of listing.screenshots) {
  const shot = await readFile('promo/rustore/' + name)
  assert.ok(shot.length < 3000000 && shot.readUInt16BE(0) === 0xffd8)
  const offset = shot.indexOf(Buffer.from([0xff, 0xc0]))
  assert.ok(offset > 0)
  const h = shot.readUInt16BE(offset + 5),
    w = shot.readUInt16BE(offset + 7)
  assert.ok(w * 9 === h * 16 && w >= 1280)
  files['card/' + name] = shot
  const tablet = await readFile('promo/rustore/tablet/' + name)
  assert.ok(tablet.length <= 5000000 && tablet.readUInt16BE(0) === 0xffd8)
  const mark = tablet.indexOf(Buffer.from([0xff, 0xc0]))
  assert.ok(mark > 0 && tablet.readUInt16BE(mark + 5) === 1280 && tablet.readUInt16BE(mark + 7) === 2048)
  files['card/tablet/' + name] = tablet
  gallery.add(sha(shot))
  gallery.add(sha(tablet))
}
assert.equal(gallery.size, listing.screenshots.length * 2)
const sums = await readFile(dir + 'SHA256SUMS.txt', 'utf8')
for (const id of ['demo', 'preview', 'unsigned']) {
  const file = 'sunrift-' + id + '.apk'
  const bytes = await readFile(dir + file)
  assert.ok(sums.includes(sha(bytes) + '  ' + file + '\n'))
  const contents = unzipSync(bytes)
  assert.deepEqual(
    Object.keys(contents).filter((path) => path.startsWith('assets/')),
    ['assets/index.html']
  )
  assert.ok(Object.keys(contents).every((path) => !/(keystore|\.jks|\.p12|\.env|\.sqlite|\.pem)/i.test(path)))
  const mode = id === 'demo' ? 'rustore-demo' : 'rustore'
  assert.ok(
    Buffer.from(contents['assets/index.html']).equals(await readFile('dist/android/' + mode + '/index.html'))
  )
  files[(id === 'unsigned' ? 'unsigned-candidate/' : 'local-tests/') + file] = bytes
}
files['SHA256SUMS.txt'] = Buffer.from(
  Object.keys(files)
    .sort()
    .map((name) => sha(files[name]) + '  ' + name + '\n')
    .join('')
)
const archive = zipSync(files, { level: 8, mtime: new Date(2026, 0, 1) })
const name = 'Sunrift-RuStore-alpha.zip'
await writeFile(dir + name, archive)
await writeFile(dir + name + '.sha256', sha(archive) + '  ' + name + '\n')
const unpacked = unzipSync(await readFile(dir + name))
for (const key of Object.keys(files)) assert.equal(sha(unpacked[key]), sha(files[key]))
console.log(name, sha(archive), 'APK + listing, screens, privacy, review and internal hashes OK')
