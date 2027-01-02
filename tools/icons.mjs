// Makes every icon and brand picture from:
//   assets/icon.png  1024x1024 Liquid Glass master icon (Frame & Presence)
//   assets/icon.svg  256x256 1-color vector mark for macOS tray template icons
// node tools/icons.mjs
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright-core'

const project = path.join(import.meta.dirname, '..')
const readUri = async (name, mime) => `data:${mime};base64,${await readFile(path.join(project, name), 'base64')}`

const browser = await chromium.launch({ channel: 'msedge', headless: true })
  .catch(() => chromium.launch({ channel: 'chrome', headless: true }))
const page = await browser.newPage()
const [big, markSvg] = await Promise.all([
  readUri('assets/icon.png', 'image/png'),
  readUri('assets/icon.svg', 'image/svg+xml')
])

async function draw(source, canvas, tile = canvas, pad = 0) {
  const url = await page.evaluate(async ([source, canvas, tile, pad]) => {
    const img = new Image()
    img.src = source
    await img.decode()
    const paper = Object.assign(document.createElement('canvas'), { width: canvas, height: canvas })
    const drawSize = tile - pad * 2
    const at = (canvas - drawSize) / 2
    const ctx = paper.getContext('2d')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, at, at, drawSize, drawSize)
    return paper.toDataURL('image/png')
  }, [source, canvas, tile, pad])
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
}

// Pure black silhouette on transparent background for macOS menu bar template icon.
async function tray(size, pad) {
  const url = await page.evaluate(async ([source, size, pad]) => {
    const img = new Image()
    img.src = source
    await img.decode()
    const paper = Object.assign(document.createElement('canvas'), { width: size, height: size })
    const ctx = paper.getContext('2d')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, pad, pad, size - pad * 2, size - pad * 2)
    ctx.globalCompositeOperation = 'source-in'
    ctx.fillStyle = '#000000'
    ctx.fillRect(0, 0, size, size)
    return paper.toDataURL('image/png')
  }, [markSvg, size, pad])
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
}

// Crisp 3D perspective showcase of Logo D on a transparent background (for welcome screen, home hero, and social cards).
async function renderHeroPng() {
  await page.setViewportSize({ width: 1000, height: 1000 })
  const depthLayers = Array.from({ length: 18 }, (_, i) => {
    const z = -(i + 1) * 2.2
    const shade = Math.max(8, 28 - i)
    return `<img class="depth" src="${big}" style="transform:translateZ(${z}px);filter:brightness(${(shade / 100).toFixed(2)}) saturate(0.8);">`
  }).join('')
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    html, body { margin: 0; width: 1000px; height: 1000px; background: transparent; display: grid; place-items: center; overflow: hidden; }
    .scene { width: 1000px; height: 1000px; display: grid; place-items: center; perspective: 1350px; }
    .slab {
      position: relative; width: 710px; height: 710px;
      transform-style: preserve-3d;
      transform: rotateY(-17deg) rotateX(8deg) rotateZ(-2deg);
    }
    .slab img { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
    .face { transform: translateZ(0px); filter: drop-shadow(0 38px 44px rgba(0, 0, 0, 0.42)); }
  </style></head><body><div class="scene"><div class="slab">${depthLayers}<img class="face" src="${big}"></div></div></body></html>`)
  await page.evaluate(async () => Promise.all([...document.images].map((img) => img.decode())))
  return page.screenshot({ type: 'png', omitBackground: true })
}

async function pngToWebp(pngBuffer, width, height) {
  const pngUri = `data:image/png;base64,${pngBuffer.toString('base64')}`
  const url = await page.evaluate(async ([src, width, height]) => {
    const img = new Image()
    img.src = src
    await img.decode()
    // Crop tightly to non-transparent bounds so 815x845 matches the welcome/hero slot nicely.
    const tmp = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height })
    const tctx = tmp.getContext('2d')
    tctx.drawImage(img, 0, 0)
    const { data } = tctx.getImageData(0, 0, img.width, img.height)
    let x0 = img.width, y0 = img.height, x1 = 0, y1 = 0
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        if (data[(y * img.width + x) * 4 + 3] > 8) {
          if (x < x0) x0 = x
          if (y < y0) y0 = y
          if (x > x1) x1 = x
          if (y > y1) y1 = y
        }
      }
    }
    const bw = Math.max(1, x1 - x0 + 1)
    const bh = Math.max(1, y1 - y0 + 1)
    const pad = 20
    const scale = Math.min((width - pad * 2) / bw, (height - pad * 2) / bh)
    const dw = bw * scale
    const dh = bh * scale
    const out = Object.assign(document.createElement('canvas'), { width, height })
    const octx = out.getContext('2d')
    octx.imageSmoothingEnabled = true
    octx.imageSmoothingQuality = 'high'
    octx.drawImage(tmp, x0, y0, bw, bh, (width - dw) / 2, (height - dh) / 2, dw, dh)
    return out.toDataURL('image/webp', 0.94)
  }, [pngUri, width, height])
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')
}

async function socialCard(heroDataUri, html) {
  await page.setViewportSize({ width: 1200, height: 630 })
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; margin: 0; }
    body {
      width: 1200px; height: 630px; overflow: hidden;
      background:
        radial-gradient(circle at 75% 48%, rgba(56, 189, 248, 0.24), transparent 36%),
        radial-gradient(circle at 76% 48%, #152b3b, #0a1219 52%, #06090e);
      color: #f4f7fb;
      font-family: "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif;
    }
    img { position: absolute; right: 32px; top: 34px; width: 560px; height: 560px; object-fit: contain; }
  </style></head><body>${html}<img src="${heroDataUri}"></body></html>`)
  await page.evaluate(() => document.images[0].decode())
  return page.screenshot({ type: 'jpeg', quality: 90 })
}

// An .ico file is a 6 byte header, a 16 byte entry per picture, then the pictures, here as PNG.
function ico(pictures) {
  const header = Buffer.alloc(6 + 16 * pictures.length)
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(pictures.length, 4)
  let offset = header.length
  pictures.forEach(({ size, png }, index) => {
    const at = 6 + 16 * index
    header.writeUInt8(size % 256, at) // 0 means 256
    header.writeUInt8(size % 256, at + 1)
    header.writeUInt16LE(1, at + 4) // colour planes
    header.writeUInt16LE(32, at + 6) // bits per pixel
    header.writeUInt32LE(png.length, at + 8)
    header.writeUInt32LE(offset, at + 12)
    offset += png.length
  })
  return Buffer.concat([header, ...pictures.map(({ png }) => png)])
}

const smallPng = await draw(big, 256)
const heroPng = await renderHeroPng()
const heroWebp = await pngToWebp(heroPng, 815, 845)
const heroUri = `data:image/png;base64,${heroPng.toString('base64')}`

const pictures = []
for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) pictures.push({ size, png: await draw(big, size) })

const files = {
  'assets/icon-small.png': smallPng,
  'assets/icon.ico': ico(pictures), // Windows
  'build/icon.png': await draw(big, 1024, 824), // Mac, with the margin Apple asks for
  'assets/trayTemplate.png': await tray(16, 2),
  'assets/trayTemplate@2x.png': await tray(32, 4),
  'assets/hero.png': heroPng,
  'assets/welcome.webp': heroWebp,
  'site/pictures/hero.webp': heroWebp,
  'site/logo.png': await draw(big, 128),
  'site/preview.jpg': await socialCard(
    heroUri,
    '<p style="position:absolute;left:84px;top:186px;font-size:88px;line-height:1.05;font-weight:600;letter-spacing:-0.03em">A video<br>for you<small style="display:block;margin-top:26px;color:#a9bfd1;font-size:36px;font-weight:400;letter-spacing:0">Press play to watch.</small></p>'
  ),
  'site/home.jpg': await socialCard(
    heroUri,
    '<div style="position:absolute;left:84px;top:186px"><h1 style="font-size:112px;line-height:1;font-weight:700;letter-spacing:-0.04em;margin-bottom:24px">Dulo</h1><p style="font-size:40px;line-height:1.2;color:#b8c8d6;font-weight:400">Record your screen.<br>Send a link. Free.</p></div>'
  )
}
await browser.close()
for (const [name, data] of Object.entries(files)) {
  await writeFile(path.join(project, name), data)
  console.log(`${name}: ${Math.round(data.length / 1024)} KB`)
}
