import { launchBrowser } from './browser.mjs'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const out = process.argv[2] || 'promo'
const browser = await launchBrowser()
const modules = {
  '/models.js': 'src/models.js',
  '/campaign.js': 'src/campaign.js',
  '/expedition.js': 'src/expedition.js',
  '/three.module.js': 'node_modules/three/build/three.module.js',
  '/three.core.js': 'node_modules/three/build/three.core.js',
  '/addons/utils/BufferGeometryUtils.js': 'node_modules/three/examples/jsm/utils/BufferGeometryUtils.js',
}
await mkdir(out, { recursive: true })
try {
  for (const [asset, width, height] of process.argv.includes('--publication')
    ? [
        ['developer', 512, 512],
        ['hero-mobile', 1400, 1400],
      ]
    : process.argv.includes('--social')
      ? [
          ['vk-universal', 576, 576],
          ['vk-catalog', 278, 278],
          ['vk-small', 150, 150],
          ['favicon', 32, 32],
          ['snippet', 1120, 630],
          ['hero', 1560, 520],
          ...['maskable', 'sunfire', 'void_crown', 'sunrift_100', 'sunrift_500'].map((name) => [
            name,
            512,
            512,
          ]),
        ]
      : [
          ['icon', 512, 512],
          ['cover', 800, 470],
        ]) {
    const page = await browser.newPage({ viewport: { width, height } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', async (r) => {
      const u = new URL(r.request().url())
      if (u.hostname !== 'paint.invalid') return r.abort()
      if (u.pathname === '/')
        return r.fulfill({
          contentType: 'text/html',
          body: '<!doctype html><style>body{margin:0}canvas{position:absolute;inset:0;width:100%;height:100%}</style><script type="importmap">{"imports":{"three":"/three.module.js","three/addons/":"/addons/"}}</script><canvas id="sky"></canvas><canvas id="cast"></canvas>',
        })
      if (!Object.hasOwn(modules, u.pathname)) return r.abort()
      return r.fulfill({ contentType: 'application/javascript', body: await readFile(modules[u.pathname]) })
    })
    await page.goto('https://paint.invalid/')
    await page.evaluate(
      async ({ icon, asset }) => {
        const T = await import('three')
        const { sentinel, prism } = await import('/models.js')
        const { random } = await import('/campaign.js')
        const roll = random(490)
        const w = innerWidth,
          h = innerHeight
        const sky = document.querySelector('#sky')
        sky.width = w * 2
        sky.height = h * 2
        const c = sky.getContext('2d')
        c.scale(2, 2)
        const x = w / 2,
          y = h * (icon ? 0.5 : 0.47),
          r = icon ? 512 * 0.414 : h * 0.385
        const gradient = c.createRadialGradient(x, y, 0, x, y, h * 0.95)
        const lights = icon
          ? ['#fff094', '#ffac24', '#ff5b19', '#942154', '#360c43']
          : ['#ffefb8', '#ffae33', '#e75055', '#472164', '#0b1038']
        lights.forEach((color, i) => gradient.addColorStop(i / (lights.length - 1), color))
        c.fillStyle = gradient
        c.fillRect(0, 0, w, h)
        c.translate(x, y)
        // Размер орнамента в малых иконках меняется вместе с полем.
        const unit = icon ? h / 512 : 1
        c.scale(unit, unit)
        const tau = 2 * Math.PI
        const diamond = (a, b, s, t, color) => {
          c.fillStyle = color
          c.beginPath()
          c.moveTo(a, b - t)
          c.lineTo(a + s, b)
          c.lineTo(a, b + t)
          c.lineTo(a - s, b)
          c.fill()
        }
        for (let i = 0; i < 48; i++) {
          c.rotate(tau / 48)
          c.fillStyle = i % 2 ? '#fff69f24' : '#fff5d213'
          c.beginPath()
          c.moveTo(-8, -r * 0.75)
          c.lineTo(8, -r * 0.75)
          c.lineTo(42, (-h * 1.3) / unit)
          c.lineTo(-30, (-h * 1.3) / unit)
          c.fill()
        }
        for (let i = 0; i < 160; i++) {
          const px = (roll() * w - x) / unit,
            py = (roll() * h - y) / unit,
            s = roll() ** 3 * 4 + 0.7
          diamond(px, py, s, s * 1.7, i % 4 === 0 ? '#a4ffff' : '#fff6ce')
        }
        for (let i = 0; i < 20; i++) {
          c.rotate(tau / 20)
          diamond(0, -r * 1.08, 7, i % 2 ? 13 : 21, '#fff7a2')
        }
        const ring = (rad, color, line = 0) => {
          c.beginPath()
          c.arc(0, 0, rad, 0, tau)
          if (!line) {
            c.fillStyle = color
            c.fill()
          } else {
            c.strokeStyle = color
            c.lineWidth = line
            c.stroke()
          }
        }
        ring(r * 1.04, '#ffe587', 3)
        ring(r, '#fffed4')
        ring(r * 0.97, '#33e1f8')
        const portal = c.createRadialGradient(15, -8, 8, 0, 0, r * 0.94)
        portal.addColorStop(0, '#041947')
        portal.addColorStop(0.7, '#04478e')
        portal.addColorStop(1, '#1dc2da')
        ring(r * 0.94, portal)
        ring(r * 0.89, '#45edff', 2)
        for (let i = 0; i < 24; i++) {
          c.rotate(tau / 24)
          diamond(0, -r * 0.96, 6, i % 3 === 0 ? 24 : 12, i % 3 === 0 ? '#fff7ac' : '#51fdff')
        }
        if (!icon) {
          for (const side of [-1, 1]) {
            c.save()
            c.scale(side, 1)
            for (let i = 0; i < 4; i++) {
              const a = w * 0.25 + i * 58,
                d = h * 0.42 - (i % 3) * 22
              c.fillStyle = '#361044'
              c.fillRect(a, d, 38, h)
              c.fillStyle = '#842751'
              c.fillRect(a, d, 8, h)
              c.fillStyle = '#ffc856'
              c.fillRect(a - 6, d - 7, 50, 8)
              c.fillStyle = '#5e254a'
              c.fillRect(a - 4, d - 14, 46, 7)
              diamond(a + 19, d - 42, 8, 20, '#fff3ac')
            }
            c.restore()
          }
        }
        const renderer = new T.WebGLRenderer({
          canvas: document.querySelector('#cast'),
          alpha: true,
          antialias: true,
          preserveDrawingBuffer: true,
        })
        renderer.setSize(w * 2, h * 2, false)
        const scene = new T.Scene()
        const hh = icon ? 1.85 : 2.37,
          hw = (hh * w) / h
        const cam = new T.OrthographicCamera(-hw, hw, hh, -hh, 0.1, 28)
        cam.position.z = 14
        const top = new T.DirectionalLight(0xffefce, 2.1)
        top.position.set(-4, 7, 5)
        const rim = new T.DirectionalLight(0x66f6ff, 3.3)
        rim.position.set(4, 3, -1)
        const side = new T.DirectionalLight(0xff8134, 1.6)
        side.position.set(-3, 1, -3)
        scene.add(cam, new T.HemisphereLight(0xfff5ee, 0xffb1b7, 1.65), top, rim, side)
        const add = (kind, x, y, z, scale, yaw, roll) => {
          const body = sentinel(kind)
          body.position.set(x, y, z)
          body.rotation.set(-0.07, yaw, roll)
          body.scale.setScalar(scale)
          scene.add(body)
        }
        if (asset === 'sunfire' || asset === 'void_crown') {
          const eclipse = asset === 'void_crown'
          const holder = prism(eclipse ? 0x18dcff : 0xffb900)
          holder.rotation.set(0.17, -0.23, -0.28)
          holder.position.set(0, 0.27, 0)
          holder.scale.setScalar(2.4)
          const gem = holder.getObjectByName('core')
          gem.position.y = 0.12
          gem.rotation.y = 0.22
          scene.add(holder)
          if (eclipse) {
            const moon = new T.Mesh(
              new T.CircleGeometry(1.33, 48),
              new T.MeshBasicMaterial({ color: 0x32134e })
            )
            moon.position.z = -1.1
            moon.add(
              new T.Mesh(new T.RingGeometry(1.28, 1.35, 48), new T.MeshBasicMaterial({ color: 0xe98eff }))
            )
            scene.add(moon)
            for (let i = 0; i < 5; i++) {
              const a = (tau * i) / 5
              const star = new T.Mesh(
                new T.OctahedronGeometry(0.15),
                new T.MeshStandardMaterial({ color: 0xf5a1ff, flatShading: true, emissive: 0x9146d9 })
              )
              star.position.set(
                0.66 * Math.cos(a) - 0.03,
                0.22 * Math.sin(a) + 0.32 + 0.11 * Math.cos(a),
                0.84 * Math.sin(a)
              )
              scene.add(star)
            }
          }
        } else if (asset === 'sunrift_100' || asset === 'sunrift_500') {
          const cluster = asset === 'sunrift_500'
          for (const j of cluster ? [-2, 2, -1, 1, 0] : [0]) {
            const shard = new T.Mesh(
              new T.OctahedronGeometry(cluster ? 0.46 : 0.73),
              new T.MeshStandardMaterial({
                color: j % 2 === 0 ? 0xffbe38 : 0xfd7a13,
                emissive: 0x9a2c01,
                flatShading: true,
              })
            )
            shard.position.set(j * 0.51, 0.16 - 0.24 * Math.abs(j), -Math.abs(j) * 0.34)
            shard.rotation.set(0.16, 0.27, j * -0.38 - 0.09)
            shard.scale.y = cluster ? 2 : 1.55
            scene.add(shard)
          }
        } else if (asset === 'developer') add('weaver', 0, 0.12, 0, 1.08, -0.16, 0.15)
        else if (asset === 'hero-mobile') {
          add('titan', 0, 0.22, 0, 0.78, -0.17, -0.08)
          add('wing', -1.11, -1.03, 1, 0.43, 0.27, 0.23)
          add('wing', 1.11, -0.93, 1, 0.39, -0.27, -0.2)
        } else if (icon) add('guard', 0, 0.06, 0, asset === 'maskable' ? 0.78 : 1.06, -0.14, -0.13)
        else {
          add('titan', 0.07, 0.14, 0, 1.04, -0.1, -0.085)
          add('wing', -2.57, 1.28, -1, 0.45, 0.26, 0.28)
          add('wing', 2.78, 1.1, -1, 0.38, -0.42, -0.28)
          add('guard', -2.31, -0.85, 1, 0.93, 0.32, 0.21)
          add('weaver', 2.56, -0.66, 1, 0.82, -0.29, -0.26)
        }
        renderer.render(scene, cam)
      },
      { icon: width === height, asset }
    )
    await page.screenshot({ path: out + '/' + asset + '.png' })
    assert.deepEqual(errors, [])
    await page.close()
  }
} finally {
  await browser.close()
}
