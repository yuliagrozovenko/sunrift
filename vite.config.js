import { readFileSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
export default defineConfig(({ mode }) => ({
  base: './',
  server: { allowedHosts: [loadEnv(mode, process.cwd(), 'GAME_').GAME_HOST].filter(Boolean) },
  plugins: [
    ...(mode === 'offline' ? [viteSingleFile()] : []),
    mode === 'site' && {
      name: 'site-preview',
      apply: 'build',
      buildStart() {
        for (const [fileName, source] of Object.entries({
          'favicon.png': 'promo/social/favicon.png',
          'icon.png': 'promo/icon.png',
          'snippet.png': 'promo/social/snippet.png',
        }))
          this.emitFile({ type: 'asset', fileName, source: readFileSync(source) })
      },
      transformIndexHtml(html) {
        const { short } = JSON.parse(readFileSync('promo/listing.ru.json', 'utf8'))
        const description = short.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;')
        return html.replace(
          '<link rel="icon" href="data:," />',
          () => `<link rel="icon" type="image/png" sizes="32x32" href="./favicon.png">
    <link rel="apple-touch-icon" href="./icon.png">
    <meta name="description" content="${description}">
    <meta property="og:type" content="website">
    <meta property="og:title" content="Солнечный разлом">
    <meta property="og:description" content="${description}">
    <meta property="og:image" content="./snippet.png">
    <meta property="og:image:width" content="1120">
    <meta property="og:image:height" content="630">`
        )
      },
    },
    {
      name: 'yandex-sdk',
      transformIndexHtml(html) {
        if (mode === 'production' || mode === 'site') {
          html = html.replace('<head>', '<head>\n    <meta name="format-detection" content="telephone=no" />')
        }
        if (mode === 'production') {
          const preview = `
    <meta property="og:title" content="Солнечный разлом" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="ru_RU" />
    <meta property="og:description" content="Сражайтесь со стражами солнечного храма. Укрывайтесь за колоннами и выдержите все волны на арене." />
    <meta name="description" content="Сражайтесь со стражами солнечного храма. Укрывайтесь за колоннами и выдержите все волны на арене." />`
          html = html.replace('</head>', preview + '\n  </head>')
        }
        return html.replace(
          '<!-- platform -->',
          mode.startsWith('yandex') ? '<script src="/sdk.js"></script>' : ''
        )
      },
    },
  ],
  build: { chunkSizeWarningLimit: 700, target: 'es2022' },
}))
