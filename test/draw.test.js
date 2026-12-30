import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { chromium } from 'playwright-core'

const root = path.resolve(import.meta.dirname, '..')
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript' }
const problems = []
let server, browser, page

before(async () => {
  server = createServer(async (request, response) => {
    const file = path.join(root, new URL(request.url, 'http://x').pathname)
    try {
      if (!file.startsWith(root)) throw new Error('outside')
      const body = await readFile(file)
      response.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(body)
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : 'chrome', headless: true })
  page = await browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1.25 })
  page.on('pageerror', (error) => problems.push(error.message))
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()))
  await page.addInitScript(() => {
    window.dulo = { on: (name, listener) => name === 'draw' && (window.command = listener) }
  })
})

after(async () => {
  await browser?.close()
  server?.close()
})

beforeEach(async () => {
  await page.setViewportSize({ width: 800, height: 600 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto(`http://127.0.0.1:${server.address().port}/src/draw.html`)
  await page.waitForFunction(() => window.command && document.getElementById('ink').width === 1000)
})

const send = (command) => page.evaluate((command) => window.command(command), command)
const frames = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))

async function drag(...points) {
  await page.mouse.move(...points[0])
  await page.mouse.down()
  for (const point of points.slice(1)) await page.mouse.move(...point, { steps: 8 })
  await page.mouse.up()
  await frames()
}

// What the two canvases show: one pixel, or the box around everything that is not empty. In CSS pixels.
const look = (spot) =>
  page.evaluate((spot) => {
    const [ink, live] = ['ink', 'live'].map((id) => document.getElementById(id))
    const copy = Object.assign(document.createElement('canvas'), { width: ink.width, height: ink.height })
    const to = copy.getContext('2d', { willReadFrequently: true })
    to.drawImage(ink, 0, 0)
    to.drawImage(live, 0, 0)
    const scale = devicePixelRatio
    if (spot) return [...to.getImageData(Math.round(spot[0] * scale), Math.round(spot[1] * scale), 1, 1).data]
    const { data } = to.getImageData(0, 0, copy.width, copy.height)
    let box
    for (let i = 3; i < data.length; i += 4) {
      if (!data[i]) continue
      const x = ((i - 3) / 4) % copy.width
      const y = Math.floor((i - 3) / 4 / copy.width)
      box ??= [x, y, x, y]
      box = [Math.min(box[0], x), box[1], Math.max(box[2], x), y]
    }
    return box?.map((n) => n / scale) ?? null
  }, spot)

async function inside(left, top, right, bottom) {
  const box = await look()
  assert.ok(box, 'nothing was drawn')
  assert.ok(box[0] >= left && box[1] >= top && box[2] <= right && box[3] <= bottom, `drawn at ${box}`)
}

const red = [255, 59, 48, 255]
const solid = async (x, y, colour = red) => assert.deepEqual(await look([x, y]), colour, `at ${x},${y}`)
const empty = async (x, y) => assert.equal((await look([x, y]))[3], 0, `at ${x},${y}`)

test('the pen draws a red line and nothing else', async () => {
  await drag([100, 100], [300, 100])
  await solid(200, 100)
  await empty(200, 115)
  await inside(94, 94, 306, 106)
})

test('a click makes a dot with the pen and nothing with arrow and box', async () => {
  for (const tool of ['arrow', 'box']) {
    await send({ tool })
    await drag([200, 200])
    assert.equal(await look(), null, tool)
  }
  await send({ tool: 'pen' })
  await drag([200, 200])
  await solid(200, 200)
  await inside(195, 195, 205, 205)
})

test('the marker is see-through, even where it crosses itself', async () => {
  await send({ tool: 'marker', colour: '#2060ff' })
  await drag([100, 200], [300, 200], [300, 300], [200, 300], [200, 100])
  const plain = await look([150, 200])
  assert.ok(Math.abs(plain[3] - 102) <= 2, `alpha ${plain[3]}`)
  assert.deepEqual(await look([200, 200]), plain) // the crossing
  await solid(150, 209, plain)
  await empty(150, 214)
  await inside(88, 88, 312, 312)
})

test('arrow and box, in any direction', async () => {
  await send({ tool: 'arrow', colour: '#00ff00' })
  await drag([100, 100], [250, 100])
  const green = [0, 255, 0, 255]
  await solid(160, 100, green)
  await solid(233, 105, green) // inside the head
  await empty(160, 108)
  await inside(96, 88, 252, 112)

  await send({ clear: true, tool: 'box' })
  for (const [from, to] of [[[100, 100], [300, 220]], [[300, 220], [100, 100]]]) {
    await drag(from, to)
    await solid(200, 100, green)
    await solid(100, 160, green)
    await empty(200, 160)
    await empty(99, 99) // the corner is rounded
    await inside(96, 96, 304, 224)
    await send({ undo: true })
  }
})

test('undo and clear fade out; with reduced motion they are immediate', async () => {
  // Counted at once: a busy computer would look too late, when the ghost has faded away.
  const ghosts = (command) => page.evaluate((command) => (window.command(command), document.querySelectorAll('canvas').length - 2), command)
  await drag([100, 100], [300, 100])
  await drag([100, 200], [300, 200])
  assert.equal(await ghosts({ undo: true }), 1)
  await empty(200, 200)
  await solid(200, 100)
  await drag([100, 300], [300, 300])
  await send({ clear: true })
  assert.equal(await look(), null)
  await page.waitForFunction(() => document.querySelectorAll('canvas').length === 2, null, { timeout: 2000 })
  await send({ undo: true }) // nothing left
  await send({ clear: true })

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await drag([100, 100], [300, 100])
  assert.equal(await ghosts({ clear: true }), 0)
  assert.equal(await look(), null)
})

test('undo, clear, other buttons and junk during a stroke break nothing', async () => {
  await drag([100, 100], [300, 100])
  await page.mouse.move(100, 200)
  await page.mouse.down()
  await page.mouse.move(300, 200, { steps: 8 })
  await send({ undo: true }) // takes the line under the pointer
  await page.mouse.move(400, 200, { steps: 8 })
  await page.mouse.up()
  await frames()
  await solid(200, 100)
  await empty(200, 200)

  await page.mouse.down()
  await send({ clear: true })
  await page.mouse.up()
  await frames()
  assert.equal(await look(), null)

  await page.mouse.down({ button: 'right' })
  await page.mouse.move(100, 300, { steps: 8 })
  await page.mouse.up({ button: 'right' })

  await page.mouse.down()
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(200, 300, { steps: 8 })
  await page.mouse.up() // the right button is still held
  await page.mouse.move(200, 400, { steps: 8 })
  await page.mouse.up({ button: 'right' })
  await frames()
  await inside(94, 294, 206, 306)

  await page.evaluate(() => window.command(null))
  for (const junk of [{}, { tool: 'eraser', colour: 'red', undo: 'yes' }]) await send(junk)
  await drag([400, 400], [500, 400])
  await solid(450, 400)
})

test('a resize keeps the drawing, sharp at the screen scale', async () => {
  await drag([100, 100], [300, 100])
  await page.setViewportSize({ width: 640, height: 480 })
  await page.waitForFunction(() => document.getElementById('ink').width === 800)
  await solid(200, 100)
  await inside(94, 94, 306, 106)
})

test('the page is transparent and the ring follows the pointer', async () => {
  await page.mouse.move(400, 300)
  await frames()
  const ring = await page.locator('#ring').boundingBox()
  assert.deepEqual([ring.x + ring.width / 2, ring.y + ring.height / 2, ring.width], [400, 300, 10])
  await send({ tool: 'marker' })
  assert.equal((await page.locator('#ring').boundingBox()).width, 22)

  const shot = await page.screenshot({ omitBackground: true })
  const other = await browser.newPage()
  const corner = await other.evaluate(async (data) => {
    const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
    const to = new OffscreenCanvas(1, 1).getContext('2d')
    to.drawImage(picture, 0, 0)
    return to.getImageData(0, 0, 1, 1).data[3]
  }, shot.toString('base64'))
  await other.close()
  assert.equal(corner, 0)
})

test('a line of 5000 points stays smooth', async () => {
  const software = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl')
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : ''
    return /SwiftShader|Software|Paravirtual|LLVMpipe/i.test(renderer)
  })
  const limit = software || process.env.CI ? 85 : 50
  for (const tool of ['pen', 'marker']) {
    await send({ clear: true, tool })
    await page.mouse.move(50, 50)
    await page.mouse.down()
    const slowest = await page.evaluate(async () => {
      const move = (i) => dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, buttons: 1, clientX: 50 + (i % 700), clientY: 50 + i / 10 + 20 * Math.sin(i / 30) }))
      for (let i = 0; i < 5000; i++) move(i)
      const times = []
      for (let i = 0; i < 30; i++) {
        move(5000 + i)
        const started = await new Promise(requestAnimationFrame)
        await new Promise(requestAnimationFrame)
        times.push((await new Promise(requestAnimationFrame)) - started)
      }
      return times.sort((a, b) => a - b)[27] / 2
    })
    await page.mouse.up()
    console.log(`${tool}: ${slowest.toFixed(1)} ms a frame with 5000 points`)
    assert.ok(slowest < limit, `${tool} takes ${slowest} ms a frame (limit ${limit} ms)`)
  }
})

test('no errors and nothing against the security policy', () => assert.deepEqual(problems, []))
