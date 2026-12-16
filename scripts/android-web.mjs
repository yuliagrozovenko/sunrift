import { build } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { resolve } from 'node:path'
import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const licenses = (
  await Promise.all(
    ['three', '@fontsource/nunito', '@fontsource/russo-one'].map(
      async (name) => name + '\n' + (await readFile('node_modules/' + name + '/LICENSE', 'utf8'))
    )
  )
).join('\n\n')
for (const mode of ['rustore', 'rustore-demo']) {
  const dir = 'dist/android/' + mode
  const demo = mode === 'rustore-demo'
  await build({
    configFile: false,
    mode,
    base: './',
    plugins: [viteSingleFile()],
    resolve: {
      alias: [
        { find: /^\.\/platform\.js$/, replacement: resolve('src/android/platform.js') },
        {
          find: /^\.\/boutique\.js$/,
          replacement: resolve(demo ? 'src/android/demo.js' : 'src/android/offline.js'),
        },
      ],
    },
    build: { outDir: dir, emptyOutDir: true, chunkSizeWarningLimit: 2500, target: 'es2022' },
  })
  const file = dir + '/index.html'
  const html = await readFile(file, 'utf8')
  assert.ok(
    html.includes('sunriftBack') &&
      !/VKWebApp|YaGames|\/api\/orders|vk-bridge|src="https?:|@import\s/.test(html),
    'Android must be self-contained'
  )
  assert.equal(html.includes('sunrift_500'), demo)
  const policy =
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'"
  const head = '<meta http-equiv="Content-Security-Policy" content="' + policy + '">'
  const fallback =
    '<script>setTimeout(function(){var b=document.getElementById("go");if(b&&b.disabled)document.getElementById("controls").textContent="Обновите Android System WebView. Нужна поддержка WebGL 2."},15000)</script>'
  await writeFile(
    file,
    html.replace('<head>', '<head>' + head + fallback) +
      '\n<!--\n' +
      licenses.replaceAll('--', '- -') +
      '\n-->'
  )
}
