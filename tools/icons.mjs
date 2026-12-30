// Makes every icon file from the pictures that tools/icon.py renders:
//   assets/icon.png        the logo
//   assets/icon-small.png  the same with less detail, for 32 px and below
//   assets/hero.png        the logo from the side
// node tools/icons.mjs
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright-core'

const project = path.join(import.meta.dirname, '..')
const read = async (name) => `data:image/png;base64,${await readFile(path.join(project, name), 'base64')}`

const browser = await chromium.launch({ channel: 'msedge', headless: true })
  .catch(() => chromium.launch({ channel: 'chrome', headless: true }))
const page = await browser.newPage()
const [big, small, hero] = await Promise.all(['assets/icon.png', 'assets/icon-small.png', 'assets/hero.png'].map(read))

async function draw(source, canvas, tile = canvas) {
  const url = await page.evaluate(async ([source, canvas, tile]) => {
    const blob = await (await fetch(source)).blob()
    const icon = await createImageBitmap(blob, { resizeWidth: tile, resizeHeight: tile, resizeQuality: 'high' })
    const paper = Object.assign(document.createElement('canvas'), { width: canvas, height: canvas })
    paper.getContext('2d').drawImage(icon, (canvas - tile) / 2, (canvas - tile) / 2)
    return paper.toDataURL()
  }, [source, canvas, tile])
  return Buffer.from(url.slice(url.indexOf(',')), 'base64')
}

// What chat apps show under a link to a video.
async function preview() {
  await page.setViewportSize({ width: 1200, height: 630 })
  await page.setContent(`<style>
    body { margin: 0; background: radial-gradient(circle at 76% 46%, #1a3478, #0a1230 52%, #060a1c); color: #fff; font: 600 88px/1.05 "Segoe UI", system-ui, sans-serif; letter-spacing: -0.03em; }
    p { position: absolute; left: 84px; top: 196px; margin: 0; }
    small { display: block; margin-top: 28px; color: #b4c3ee; font-size: 36px; font-weight: 400; letter-spacing: 0; }
    img { position: absolute; right: 44px; top: 48px; width: 540px; }
  </style><p>A video<br>for you<small>Press play to watch.</small></p><img src="${hero}">`)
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

const pictures = []
for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) pictures.push({ size, png: await draw(size <= 32 ? small : big, size) })
const files = {
  'assets/icon.ico': ico(pictures), // Windows
  'build/icon.png': await draw(big, 1024, 824), // Mac, with the margin Apple asks for
  'site/logo.png': await draw(small, 128),
  'site/preview.jpg': await preview()
}
await browser.close()
for (const [name, data] of Object.entries(files)) {
  await writeFile(path.join(project, name), data)
  console.log(`${name}: ${Math.round(data.length / 1024)} KB`)
}
