import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile, stat } from 'node:fs/promises'
import { resolve, dirname, sep } from 'node:path'

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean)
const manifest = JSON.parse(await readFile('package.json', 'utf8'))
const lock = JSON.parse(await readFile('package-lock.json', 'utf8'))
assert.equal(lock.packages[''].version, manifest.version)
for (const field of ['dependencies', 'devDependencies', 'engines'])
  assert.deepEqual(lock.packages[''][field], manifest[field])
for (const name of Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })) {
  const local = JSON.parse(await readFile('node_modules/' + name + '/package.json', 'utf8'))
  assert.equal(local.version, lock.packages['node_modules/' + name].version, name)
}
const guides = files.filter((p) => p.endsWith('.md'))
let links = 0,
  commands = 0
for (const file of guides) {
  const body = await readFile(file, 'utf8')
  for (const [, target] of body.matchAll(/!?\[[^\]\n]+\]\(([^\s)]+)\)/g)) {
    const path = decodeURIComponent(target.split('#')[0])
    // Доступность внешних площадок не является локальной проверкой документации.
    if (!path || /^[a-z][a-z0-9+.-]*:|^\/\//i.test(path)) continue
    const location = resolve(dirname(file), path)
    assert.ok(
      !path.startsWith('/') &&
        files.some((p) => resolve(p) === location || resolve(p).startsWith(location + sep)),
      file + ' → ' + target
    )
    await stat(location)
    links++
  }
  for (const [, command] of body.matchAll(/\bnpm run ([\w:-]+)/g)) {
    assert.ok(Object.hasOwn(manifest.scripts, command), file + ': npm run ' + command)
    commands++
  }
}
assert.ok(guides.length && links && commands)
console.log(
  JSON.stringify({
    documents: guides.length,
    localLinks: links,
    commands,
    directPackages: Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).length,
  })
)
