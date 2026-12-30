// Drives the windows of the real app: the main window, the floating bar, the round window, the area picker, and what happens to
// them when a recording starts, ends or fails. The screens and windows that it lists and records are drawn here, never real ones.
// SCALE=1.5 tries another scale of the screen, DULO_AS=mac does what a Mac does, as far as Windows can.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Input, MP4, FilePathSource, EncodedPacketSink } from 'mediabunny'
import { readFile, writeFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { countdownOf, launch, keys, press, until, windowOf, near, note, folderFor, movingFace, videoIn } from './fake-camera.js'
import { fakeGoogle } from './fake-google.js'

const stubsExtra = `
const blank = ({ width, height }) => electron.nativeImage.createFromBitmap(Buffer.alloc(width * height * 4, 90), { width, height })
electron.desktopCapturer.getSources = async ({ types, thumbnailSize }) => {
  fake.taking = (fake.taking ?? 0) + 1
  fake.most = Math.max(fake.most ?? 0, fake.taking)
  await new Promise((done) => setTimeout(done, fake.slow ?? 0))
  fake.taking--
  const thumbnail = blank(thumbnailSize)
  return types[0] === 'screen'
    ? [{ id: 'screen:42:0', name: 'Synthetic screen', display_id: String(fake.displayId ?? electron.screen.getPrimaryDisplay().id), thumbnail }]
    : [{ id: 'window:42:0', name: 'Synthetic window', display_id: '', thumbnail }]
}
electron.systemPreferences.getMediaAccessStatus = () => 'granted'
require('node:module').registerHooks({
  resolve: (name, context, next) => name === 'koffi' ? { url: 'fake:koffi', shortCircuit: true } : next(name, context),
  load: (url, context, next) => url === 'fake:koffi'
    ? { format: 'module', shortCircuit: true, source: "export default {load(){return {func(){return () => 0}}}}" } : next(url, context)
})
const register = globalShortcut.register
globalShortcut.register = (key, run) => key === 'Alt+F8' ? false : register(key, run)
app.on('browser-window-created', (_, win) => {
  setIgnoreMouseEvents.call(win, true)
  if (fake.panel) return
  fake.panel = win
  fake.shows = 0
  win.on('show', () => fake.shows++)
  win.on('restore', () => fake.shows++)
})
`

async function open(t, settings = {}) {
  const args = [...(process.env.SCALE ? ['--force-device-scale-factor=' + process.env.SCALE] : []), ...(settings.args ?? [])]
  const run = await launch(t, { stubsExtra, face: false, mic: false, sound: false, countdown: 0, ...settings, args })
  const { panel, app } = run
  panel.setDefaultTimeout(6000)
  panel.on('pageerror', (error) => t.diagnostic(error.stack))
  app.process().stderr.on('data', (data) => t.diagnostic(String(data).slice(0, 380)))
  await panel.evaluate(() => {
    // Not the stream of a canvas on the page: that one stands still when all windows of Dulo are hidden, as on a Mac.
    const canvas = new OffscreenCanvas(1920, 1080)
    const pen = canvas.getContext('2d')
    window.captures = 0
    navigator.mediaDevices.getDisplayMedia = async () => {
      window.captures++
      const track = new MediaStreamTrackGenerator({ kind: 'video' })
      const film = track.writable.getWriter()
      const timer = setInterval(() => {
        if (track.readyState === 'ended') return clearInterval(timer)
        pen.fillStyle = 'blue'
        pen.fillRect(0, 0, canvas.width, canvas.height)
        pen.fillStyle = 'white'
        pen.fillText(String(performance.now()), 20, 20)
        const frame = new VideoFrame(canvas, { timestamp: performance.now() * 1000 })
        film.write(frame).catch(() => frame.close())
      }, 1000 / 30)
      return new MediaStream([track])
    }
  })
  return run
}

const state = (app) => app.evaluate(({ screen }) => {
  const w = fake.panel
  const { id, workArea, scaleFactor } = screen.getPrimaryDisplay()
  return {
    id: String(id), workArea, scaleFactor, bounds: w.getBounds(), normal: w.getNormalBounds(), minimum: w.getMinimumSize(), maximized: w.isMaximized(),
    minimized: w.isMinimized(), visible: w.isVisible(), opacity: w.getOpacity(), shows: fake.shows, full: w.isFullScreen()
  }
})
const doWindow = (app, name, ...args) => app.evaluate((_, [name, args]) => { fake.panel[name](...args) }, [name, args])
const is = async (app, check, what) => until(async () => check(await state(app)), what, 15)
const visible = (app) => is(app, (w) => w.visible && w.opacity === 1 && !w.minimized, 'studio shown')
const view = (panel) => panel.evaluate(() => document.body.dataset.view)
const waitView = (panel, value) => until(async () => await view(panel) === value, value, 20)
const nearBounds = (a, b) => {
  for (const key of ['x', 'y', 'width', 'height']) near(a[key], b[key], 2)
}
const file = (data) => path.join(data, 'settings.json')
const read = async (data) => JSON.parse(await readFile(file(data), 'utf8'))

test('placement', async (t) => {
  let { app, panel, data } = await open(t)
  await visible(app)
  const first = await state(app)
  t.diagnostic(JSON.stringify(first))
  const { x, y, width, height } = first.workArea
  const w = Math.min(1240, width)
  const h = Math.min(800, height)
  nearBounds(first.bounds, { x: x + (width - w) / 2, y: y + (height - h) / 2, width: w, height: h })
  assert.deepEqual(first.minimum, [Math.min(980, width), Math.min(640, height)])
  await doWindow(app, 'setSize', 550, 400)
  await wait(300)
  const small = await state(app)
  near(small.bounds.width, small.minimum[0], 2)
  near(small.bounds.height, small.minimum[1], 2)
  const room = width > 1010 && height > 662 ? 1 : 0 // at 200 % the smallest window fills this screen
  await doWindow(app, 'setBounds', { x: x + 9 * room, y: y + 8 * room, width: Math.min(1000, width), height: Math.min(652, height) })
  await wait(400)
  const before = await state(app)
  await panel.evaluate(() => document.body.requestFullscreen())
  await is(app, (s) => s.full, 'full screen')
  await panel.evaluate(() => document.exitFullscreen())
  await is(app, (s) => !s.full, 'left full screen')
  nearBounds((await state(app)).bounds, before.bounds)
  // Half outside is where the person wants it: it stays there. Out of reach is not.
  const half = { ...before.bounds, x: x - 400, y: y + 60 }
  for (const [at, then] of [[half, half], [{ ...half, y: y + height + 300 }, undefined]]) {
    await doWindow(app, 'setBounds', at)
    await doWindow(app, 'minimize')
    await is(app, (s) => s.minimized, 'minimized')
    assert.equal(await windowOf(app, 'Dulo bar'), undefined, 'minimizing is not floating')
    await doWindow(app, 'restore')
    await visible(app)
    await wait(200)
    const { bounds } = await state(app)
    if (then) nearBounds(bounds, then)
    else assert.ok(bounds.y + 48 < y + height, 'the title bar is out of reach')
  }
  await doWindow(app, 'setBounds', before.bounds)
  await wait(300)
  await doWindow(app, 'maximize')
  await is(app, (s) => s.maximized, 'maximize')
  await wait(400)
  const saved = (await read(data)).window
  t.diagnostic(JSON.stringify(saved))
  assert.equal(saved.maximized, true)
  nearBounds(saved, before.bounds)
  await doWindow(app, 'minimize')
  await is(app, (s) => s.minimized, 'minimize')
  await wait(350)
  assert.deepEqual((await read(data)).window, saved)
  await doWindow(app, 'restore')
  await visible(app)
  await app.close()
  for (let i = 0; i < 2; i++) {
    app = (await open(t, { data, reuse: true })).app
    await visible(app)
    await is(app, (s) => s.maximized, 'reopened maximized')
    nearBounds((await state(app)).normal, saved)
    await app.close()
    assert.deepEqual((await read(data)).window, saved)
  }
  const settings = await read(data)
  Object.assign(settings.window, { displayId: 'missing', x: -100000, y: 90000, maximized: false })
  await writeFile(file(data), JSON.stringify(settings))
  app = (await open(t, { data, reuse: true })).app
  await visible(app)
  const now = await state(app)
  nearBounds(now.bounds, { ...saved, x: x + (width - saved.width) / 2, y: y + (height - saved.height) / 2 })
  await app.close()
})

const bar = (app) => app.windows().find((w) => w.url() === 'about:blank' && !w.isClosed())
async function float(app, panel) {
  await panel.evaluate(() => dulo.float(true))
  await is(app, (w) => w.minimized, 'minimized for float')
  await until(async () => (await windowOf(app, 'Dulo bar'))?.visible, 'bar visible', 15)
}

test('floating and keys', async (t) => {
  const { app, panel } = await open(t)
  await visible(app)
  await float(app, panel)
  const child = bar(app)
  assert.ok(await child.locator('#record').isVisible())
  await panel.evaluate(() => dulo.barSize({ width: 440, height: 100 }))
  const a = await windowOf(app, 'Dulo bar')
  await panel.evaluate(() => dulo.barSize({ width: 600, height: 56 }))
  const b = await windowOf(app, 'Dulo bar')
  near(a.bottom, b.bottom)
  near(a.bounds.x + a.bounds.width / 2, b.bounds.x + b.bounds.width / 2)
  near(a.bounds.height, 100)
  near(b.bounds.width, 600)
  await doWindow(app, 'restore')
  await visible(app)
  await until(async () => !(await windowOf(app, 'Dulo bar')), 'bar closed', 4)
  await float(app, panel)
  await panel.evaluate(() => dulo.float(false))
  await visible(app)
  const result = await panel.evaluate(async () => {
    const results = []
    for (const [i, name] of ['keys', 'keyPause', 'keyZoom', 'keyBig', 'keyMute', 'keyHide', 'keyDraw'].entries()) {
      results.push(await dulo.setKeys(name, 'Alt+F' + (i + 1)))
    }
    results.push(await dulo.setKeys('keyZoom', 'Alt+F2'))
    results.push(await dulo.setKeys('keyZoom', 'Alt+F8'))
    return results
  })
  assert.deepEqual(result, [...Array(7).fill(''), 'Dulo already uses these keys.', 'Another app uses these keys.'])
  assert.deepEqual(await keys(app), ['Alt+F1'])
  await app.close()
})

const mac = process.env.DULO_AS === 'mac'
async function barPage(app) {
  let found
  await until(async () => {
    for (const page of app.windows()) {
      if (!page.isClosed() && page.url() === 'about:blank' && await page.locator('#time').count().catch(() => 0)) return (found = page)
    }
  }, 'the page of the bar', 20)
  return found
}
const counts = async (app) => {
  const page = await barPage(app)
  await until(async () => /^0:/.test(await page.locator('#time').textContent()), 'recording clock', 25)
  return page
}
async function running(app, panel, shows, menu = mac) {
  const page = await counts(app)
  const live = await state(app)
  assert.equal(live.visible, false)
  assert.equal(live.shows, shows, 'main did not flash')
  const child = await windowOf(app, 'Dulo bar')
  if (menu) assert.equal(child.visible, false)
  else await until(async () => (await windowOf(app, 'Dulo bar')).visible, 'the bar is there', 2)
  if (menu) assert.ok(await app.evaluate(() => fake.trays.at(-1).menu.includes('Stop')))
  return page
}

test('recordings', async (t) => {
  const { app, panel, folder } = await open(t, { closeTo: 'tray', chime: true })
  await visible(app)
  await panel.evaluate(async () => {
    await dulo.setKeys('keys', 'Control+Alt+R')
    await dulo.setKeys('keyPause', 'Control+Alt+P')
  })
  await doWindow(app, 'maximize')
  await is(app, (s) => s.maximized, 'maximize')
  await wait(300)
  for (const from of ['studio', 'minimized', 'float', 'tray', 'float button']) {
    if (from === 'minimized') {
      await doWindow(app, 'minimize')
      await is(app, (s) => s.minimized, 'minimize')
    }
    if (from.startsWith('float')) await float(app, panel)
    if (from === 'tray') {
      await doWindow(app, 'close')
      await is(app, (s) => !s.visible, 'tray')
      assert.deepEqual(await app.evaluate(() => fake.trays.at(-1).menu), ['Open Dulo', 'Record', 'Quit'])
    }
    const { shows } = await state(app)
    if (from === 'studio') await panel.locator('.record').click()
    else if (from === 'float button') await bar(app).locator('#record').evaluate((button) => button.click())
    else await press(app, 'Control+Alt+R')
    const child = await running(app, panel, shows)
    await press(app, 'Control+Alt+P')
    await until(() => child.locator('.paused').count(), 'paused', 3)
    await press(app, 'Control+Alt+P')
    await until(async () => !(await child.locator('.paused').count()), 'resumed', 3)
    if (from === 'studio') {
      const before = await windowOf(app, 'Dulo bar')
      await press(app, 'Alt+Shift+D')
      await until(async () => (await windowOf(app, 'Dulo bar')).bounds.height > before.bounds.height + 30, 'tools', 3)
      near((await windowOf(app, 'Dulo bar')).bottom, before.bottom)
      await press(app, 'Alt+Shift+D')
      await until(async () => (await windowOf(app, 'Dulo bar')).bounds.height === before.bounds.height, 'small', 3)
    }
    await wait(450)
    await press(app, 'Control+Alt+R')
    await waitView(panel, 'video')
    await visible(app)
    assert.ok((await state(app)).maximized)
    assert.deepEqual(await keys(app), ['Control+Alt+R'])
    assert.ok((await videoIn(folder)).endsWith('.mp4'))
    t.diagnostic(from + ' saved')
    await panel.getByRole('button', { name: 'Record', exact: true }).first().click()
    await waitView(panel, 'record')
  }
  await app.close()
})

test('area', async (t) => {
  const { app, panel, data } = await open(t, { kind: 'area' })
  await visible(app)
  const { id } = await state(app)
  async function pick() {
    const opened = app.waitForEvent('window')
    await panel.evaluate((id) => { window.choice = dulo.pickArea(id) }, id)
    const page = await opened
    await page.locator('#selection').waitFor({ timeout: 3500 })
    return page
  }
  const area = await pick()
  await area.mouse.move(55, 90)
  await area.mouse.down()
  await area.mouse.move(415, 320, { steps: 3 })
  await area.mouse.up()
  await area.keyboard.press('ArrowRight')
  await area.keyboard.press('Shift+ArrowDown')
  const box = await area.locator('#selection').boundingBox()
  t.diagnostic(JSON.stringify(box))
  nearBounds(box, { x: 56, y: 90, width: 360, height: 231 })
  await area.mouse.move(box.x + box.width, box.y + box.height)
  await area.mouse.down()
  await area.mouse.move(box.x + box.width + 70, box.y + box.height + 50)
  await area.mouse.up()
  const adjusted = await area.locator('#selection').boundingBox()
  near(adjusted.width, 430)
  near(adjusted.height, 281)
  await area.locator('button').click({ timeout: 3000 })
  const selection = await panel.evaluate(() => window.choice)
  assert.deepEqual((await read(data)).area, selection)
  assert.equal(selection.displayId, id)
  const again = await pick()
  nearBounds(await again.locator('#selection').boundingBox(), adjusted)
  await again.keyboard.press('Escape').catch((error) => { if (!again.isClosed()) throw error })
  assert.equal(await panel.evaluate(() => window.choice), undefined)
  await visible(app)
  const { shows } = await state(app)
  await press(app, 'Alt+Shift+V')
  await running(app, panel, shows)
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().includes('area.html')).length), 1)
  await press(app, 'Alt+Shift+V')
  await waitView(panel, 'video')
  await app.close()
})

async function measure(t, folder) {
  const input = new Input({ source: new FilePathSource(await videoIn(folder)), formats: [MP4] })
  try {
    const track = await input.getPrimaryVideoTrack()
    const duration = await track.computeDuration()
    let frames = 0
    for await (const packet of new EncodedPacketSink(track).packets()) frames++
    t.diagnostic(JSON.stringify({ duration, frames, fps: frames / duration, width: await track.getDisplayWidth(), height: await track.getDisplayHeight() }))
    assert.ok(frames > 0)
  } finally {
    input.dispose()
  }
}

test('crash', async (t) => {
  const { app, panel, folder } = await open(t)
  await visible(app)
  const { shows } = await state(app)
  await press(app, 'Alt+Shift+V')
  await running(app, panel, shows)
  await wait(4300)
  await app.evaluate(() => fake.panel.webContents.forcefullyCrashRenderer())
  await until(async () => (await readdir(folder)).some((name) => name.endsWith('.mp4') && !name.endsWith('.part.mp4')), 'rescue', 10)
  await visible(app)
  await measure(t, folder)
  assert.equal((await windowOf(app, 'Dulo bar')), undefined)
  await app.close()
})

test('camera only', async (t) => {
  const film = path.join(await folderFor('face'), 'face.y4m')
  await movingFace(film)
  const { app, panel, folder } = await open(t, { film, kind: 'camera', face: true, after: 'stay' })
  await visible(app)
  const { shows } = await state(app)
  await press(app, 'Alt+Shift+V')
  await running(app, panel, shows, false)
  assert.equal(await panel.evaluate(() => window.captures), 0)
  assert.deepEqual(await keys(app), ['Alt+Shift+P', 'Alt+Shift+V'])
  await wait(1200)
  await press(app, 'Alt+Shift+V')
  await waitView(panel, 'record')
  await visible(app)
  await measure(t, folder)
  await app.close()
})

test('face and blur', async (t) => {
  const film = path.join(await folderFor('film'), 'face.y4m')
  await movingFace(film, { stripes: true })
  const { app, panel, folder, data } = await open(t, { film, face: true, blur: true, faceShape: 'wide', faceSize: 200 })
  await visible(app)
  assert.equal(await windowOf(app, 'Your face'), undefined)
  await float(app, panel)
  await until(async () => (await windowOf(app, 'Your face'))?.visible, 'face', 4)
  const child = await windowOf(app, 'Your face')
  near(child.bounds.width, 288, 2)
  near(child.bounds.height, 171, 2)
  const { id, workArea, shows } = await state(app)
  near(child.bounds.x + child.bounds.width, workArea.x + workArea.width - 10, 2)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.getTitle() === 'Your face').setPosition(84, 100))
  await wait(450)
  const settings = await read(data)
  assert.ok(settings.faceX < 0.25 && settings.faceY < 0.25)
  const { places } = await panel.evaluate(() => dulo.init())
  near(places[id].x * child.screen.width, 84 + 144, 3)
  await press(app, 'Alt+Shift+V')
  await running(app, panel, shows)
  await wait(5300)
  await press(app, 'Alt+Shift+V')
  await waitView(panel, 'video')
  await visible(app)
  await measure(t, folder)
  await app.close()
})

test('login and pictures', async (t) => {
  const { app, panel, data } = await open(t, { args: ['--sweep'], login: true })
  assert.equal((await state(app)).visible, false)
  assert.deepEqual(await keys(app), ['Alt+Shift+V'])
  await app.evaluate(() => fake.trays.at(-1).click())
  await visible(app)
  const file = path.join(data, 'wide.png')
  const bytes = await panel.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 3000
    canvas.height = 800
    return canvas.toDataURL().split(',')[1]
  })
  await writeFile(file, Buffer.from(bytes, 'base64'))
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ filePaths: [file] }) }, file)
  const id = await panel.evaluate(() => dulo.addPicture())
  assert.match(id, /^own:[a-f0-9]{16}\.jpg$/)
  const list = await panel.evaluate(() => dulo.pictures())
  assert.equal(list[0].id, id)
  assert.ok(list[0].url.startsWith('data:image/jpeg;base64,'))
  assert.equal(await panel.evaluate(async (id) => (await createImageBitmap(new Blob([await dulo.picture(id)]))).width, id), 2560)
  for (const bad of ['../icon', 'own:../../wide.png', 'CON', 'a/b', ['abcd'], 'own:1.jpg']) {
    await assert.rejects(panel.evaluate((id) => dulo.picture(id), bad), /Choose a picture/)
    await assert.rejects(panel.evaluate((id) => dulo.removePicture(id), bad), /Choose a picture/)
  }
  // What Electron cannot read itself: WebP, and a photo that a phone has taken upright.
  const others = await panel.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 300
    canvas.height = 100
    canvas.getContext('2d').fillRect(0, 0, 150, 100)
    return ['image/webp', 'image/jpeg'].map((type) => canvas.toDataURL(type).split(',')[1])
  })
  const [webp, jpeg] = others.map((text) => Buffer.from(text, 'base64'))
  const turned = Buffer.from('ffe100224578696600004d4d002a00000008000101120003000000010006000000000000', 'hex')
  for (const [bytes, size] of [[webp, '300x100'], [Buffer.concat([jpeg.subarray(0, 2), turned, jpeg.subarray(2)]), '100x300']]) {
    await writeFile(file, bytes)
    const id = await panel.evaluate(() => dulo.addPicture())
    assert.equal(await panel.evaluate(async (id) => {
      const { width, height } = await createImageBitmap(new Blob([await dulo.picture(id)]))
      return width + 'x' + height
    }, id), size)
    await panel.evaluate((id) => dulo.removePicture(id), id)
  }
  await writeFile(file, 'no picture')
  await assert.rejects(panel.evaluate(() => dulo.addPicture()), /could not open this picture/)
  // A picture that goes is not the background any more.
  await panel.evaluate((id) => {
    window.news = []
    dulo.on('settings', (news) => window.news.push(news))
    return dulo.save({ back: id, faceBack: 'blur' })
  }, id)
  await panel.evaluate((id) => dulo.removePicture(id), id)
  assert.equal((await read(data)).back, 'none')
  assert.deepEqual(await panel.evaluate(() => window.news), [{ back: 'none' }])
  assert.deepEqual(await panel.evaluate(() => dulo.pictures()), [])
  await app.close()
})

test('two screens', async (t) => {
  const left = { id: 1, bounds: { x: 0, y: 0, width: 1536, height: 960 }, workArea: { x: 0, y: 0, width: 1536, height: 912 }, scaleFactor: 1.25 }
  const right = { id: 2, bounds: { x: 1536, y: -200, width: 1280, height: 720 }, workArea: { x: 1536, y: -200, width: 1280, height: 680 }, scaleFactor: 2 }
  let screens = [left, right]
  const inside = ({ bounds: b }, { x, y }) => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height
  const screen = {
    getAllDisplays: () => screens, getPrimaryDisplay: () => screens[0],
    getDisplayNearestPoint: (point) => screens.find((one) => inside(one, point)) ?? screens[0]
  }
  t.mock.module('electron', { namedExports: { screen } })
  const { barBounds, barFoot, dragged, faceBounds, reachable, spotOn, studio } = await import('../src/windows.js')

  const foot = barFoot(right)
  assert.deepEqual(barBounds(foot, { width: 500, height: 56 }), { x: 1926, y: 414, width: 500, height: 56 })
  assert.deepEqual(barBounds(foot, { width: 500, height: 104 }), { x: 1926, y: 366, width: 500, height: 104 })
  assert.equal(barBounds(foot, { width: 3000, height: 56 }).width, 1280)
  const saved = { displayId: '2', x: 1600, y: -190, width: 1000, height: 660, maximized: true }
  assert.deepEqual(studio(saved), saved)

  const look = { kind: 'screen', faceShape: 'wide', faceSize: 200, faceX: 1, faceY: 0 }
  const face = faceBounds(right, look)
  assert.deepEqual(face, { x: 1536 + 1280 - 20 - 268 - 10, y: -200 + 20 - 10, width: 288, height: 171 })
  assert.deepEqual(dragged(right, look, face), { faceX: 1, faceY: 0 })
  const spot = spotOn(right, face)
  near(spot.x, (1280 - 20 - 134) / 1280, 0.001)
  near(spot.width, 268 / 1280, 0.001)

  const across = { x: 1200, y: 40, width: 1000, height: 660 } // on both
  assert.ok(reachable(across, left))
  assert.ok(reachable({ x: -7, y: 0, width: 782, height: 919 }, left), 'snapped to the left half')
  assert.ok(!reachable({ ...across, y: 940 }, left))
  screens = [left]
  assert.ok(!reachable({ ...across, x: 1600 }, left))
  assert.deepEqual(studio(saved), { displayId: '1', x: 268, y: 126, width: 1000, height: 660, maximized: true })
  assert.equal(barBounds(foot, { width: 500, height: 56 }).x, 1036)
})

const shownNote = (panel, words) => until(async () => (await note(panel)).includes(words), words, 8)
const videos = async (folder) => (await readdir(folder).catch(() => [])).filter((name) => name.endsWith('.mp4'))

test('a screen goes away', async (t) => {
  const { app, panel, folder } = await open(t)
  await visible(app)
  await app.evaluate(({ screen }) => {
    const [one] = screen.getAllDisplays()
    const { x, y, width } = one.bounds
    const bounds = { x: x + width, y, width: 1280, height: 720 }
    const two = { ...one, id: 77, bounds, workArea: { ...bounds, height: 680 } }
    fake.displays = [one, two]
    fake.displayId = 77
    screen.getAllDisplays = () => fake.displays
    screen.getDisplayNearestPoint = (point) => fake.displays.find(({ bounds: b }) => point.x >= b.x && point.x < b.x + b.width) ?? one
    screen.emit('display-added', {}, two)
  })
  await wait(500)
  const { shows, workArea } = await state(app)
  await press(app, 'Alt+Shift+V')
  await running(app, panel, shows)
  const right = await windowOf(app, 'Dulo bar')
  near(right.bounds.x + right.bounds.width / 2, workArea.x + workArea.width + 640, 2)
  await wait(500)
  await app.evaluate(({ screen }) => {
    const [, gone] = fake.displays
    fake.displays = fake.displays.slice(0, 1)
    fake.displayId = undefined
    screen.emit('display-removed', {}, gone)
  })
  await waitView(panel, 'video')
  await visible(app)
  await shownNote(panel, 'The screen was unplugged')
  assert.equal((await videos(folder)).length, 1)
  await app.close()
})

test('countdown, cancel and errors', async (t) => {
  const { app, panel, folder } = await open(t, { countdown: 3 })
  await visible(app)
  const home = (await state(app)).bounds
  const idle = async (what) => {
    await waitView(panel, 'record')
    await visible(app)
    await until(async () => String(await keys(app)) === 'Alt+Shift+V' && !(await readdir(folder)).length && !(await windowOf(app, 'Dulo bar')), what, 8)
    assert.equal(countdownOf(app), undefined)
    nearBounds((await state(app)).bounds, home)
  }
  for (const [from, cancel] of [['studio', 'Escape'], ['minimized', 'Alt+Shift+V'], ['float', 'Escape']]) {
    if (from === 'minimized') await doWindow(app, 'minimize')
    if (from === 'float') await float(app, panel)
    await press(app, 'Alt+Shift+V')
    await until(async () => (await windowOf(app, 'Countdown'))?.visible, 'countdown', 20)
    const { bounds, workArea, focusable } = await windowOf(app, 'Countdown')
    assert.equal(focusable, false)
    near(bounds.x + bounds.width / 2, workArea.x + workArea.width / 2, 2)
    await until(async () => (await windowOf(app, 'Dulo bar'))?.visible, 'the bar', 15)
    await press(app, cancel)
    if (from === 'float') { // the bar is ready again, as it was
      await until(async () => (await (await barPage(app)).locator('#record').isVisible()) && (await windowOf(app, 'Dulo bar'))?.visible, 'the ready bar', 8)
      assert.ok((await state(app)).minimized)
      await panel.evaluate(() => dulo.float(false))
    }
    await idle(from + ' cancelled')
    assert.equal(await note(panel), '')
  }
  // The capture fails: the window comes back and says so, also when it was minimized.
  await panel.evaluate(() => {
    window.before = navigator.mediaDevices.getDisplayMedia
    navigator.mediaDevices.getDisplayMedia = async () => { throw new Error('no') }
  })
  await doWindow(app, 'minimize')
  await press(app, 'Alt+Shift+V')
  await shownNote(panel, 'Dulo could not record the screen')
  await idle('failed')
  // main.js itself fails, before any window has changed.
  await app.evaluate(({ screen }) => { fake.all = screen.getAllDisplays; screen.getAllDisplays = () => [{ ...fake.all.call(screen)[0], id: 5 }] })
  await doWindow(app, 'minimize')
  await press(app, 'Alt+Shift+V')
  await shownNote(panel, 'That screen is not there any more')
  await app.evaluate(({ screen }) => { screen.getAllDisplays = fake.all })
  await idle('failed at once')
  await app.close()
})

test('lock, sleep, start over, throw away', async (t) => {
  const { app, panel, folder } = await open(t)
  await visible(app)
  const monitor = (name) => app.evaluate(({ powerMonitor }, name) => void powerMonitor.emit(name), name)
  await press(app, 'Alt+Shift+V')
  let page = await counts(app)
  await wait(2300) // the first piece is on the disk
  await monitor('suspend')
  await until(() => page.locator('.paused').count(), 'paused by sleep', 3)
  await press(app, 'Alt+Shift+P')
  await until(async () => !(await page.locator('.paused').count()), 'goes on', 3)
  await monitor('lock-screen')
  await waitView(panel, 'video')
  await shownNote(panel, 'The computer was locked')
  await monitor('unlock-screen')
  await visible(app)
  assert.equal((await videos(folder)).length, 1)

  await press(app, 'Alt+Shift+V')
  page = await counts(app)
  await wait(400)
  await page.locator('#discard').evaluate((button) => button.click())
  await page.locator('#restart').evaluate((button) => button.click())
  await until(async () => (await page.locator('#time').textContent()) === 'Get ready…', 'again', 5)
  await counts(app)
  await page.locator('#discard').evaluate((button) => button.click())
  await page.locator('#throw').evaluate((button) => button.click())
  await waitView(panel, 'record')
  await visible(app)
  assert.equal((await videos(folder)).length, 1)
  await app.close()
})

test('leaving and coming back', async (t) => {
  const { app, panel, folder } = await open(t)
  await visible(app)
  const again = () => app.evaluate(({ app }) => void app.emit('second-instance', {}, []))
  await doWindow(app, 'minimize')
  await is(app, (s) => s.minimized, 'minimized')
  await again()
  await visible(app)
  await float(app, panel)
  await again()
  await visible(app)
  await until(async () => !(await windowOf(app, 'Dulo bar')), 'the bar goes', 4)
  await panel.evaluate(() => dulo.save({ closeTo: 'tray' }))
  await float(app, panel)
  await doWindow(app, 'close')
  await until(async () => !(await windowOf(app, 'Dulo bar')) && !(await state(app)).visible, 'only the tray is left', 4)
  await again()
  await visible(app)

  // The menu of a Mac can close the window during a recording. With the tray, Dulo stays and shows the video.
  await press(app, 'Alt+Shift+V')
  await counts(app)
  await wait(400)
  await again()
  assert.equal((await state(app)).visible, false, 'the main window stays away while Dulo records')
  await doWindow(app, 'close')
  await waitView(panel, 'video')
  await visible(app)
  // Quitting saves first.
  await press(app, 'Alt+Shift+V')
  await counts(app)
  await wait(400)
  const closed = app.waitForEvent('close')
  await app.evaluate(({ app }) => setTimeout(() => app.quit()))
  await closed
  const names = await readdir(folder)
  assert.equal(names.length, 2)
  assert.ok(names.every((name) => !name.includes('.part')))
})

test('from the floating bar and back', async (t) => {
  const { app, panel, folder } = await open(t, { after: 'stay', inkFades: true })
  await visible(app)
  assert.deepEqual(await panel.evaluate(async () => {
    const [{ width, height }] = await dulo.sources('screen', false)
    return { width, height }
  }), await app.evaluate(({ screen }) => {
    const { size, scaleFactor } = screen.getAllDisplays()[0]
    return { width: Math.round(size.width * scaleFactor), height: Math.round(size.height * scaleFactor) }
  }))
  await float(app, panel)
  const { shows } = await state(app)
  for (let i = 1; i < 3; i++) {
    await press(app, 'Alt+Shift+V')
    await counts(app)
    if (i === 1) {
      const paper = app.windows().find((page) => page.url().endsWith('draw.html'))
      await paper.evaluate(() => { window.told = []; dulo.on('draw', (news) => told.push(news)) })
      await press(app, 'Alt+Shift+D')
      await until(() => paper.evaluate(() => told.some(({ fades }) => fades === true)), 'the drawing fades', 3)
      await press(app, 'Alt+Shift+D')
    }
    await wait(400)
    await press(app, 'Alt+Shift+V')
    await until(async () => (await videos(folder)).length === i && (await windowOf(app, 'Dulo bar'))?.visible && await (await barPage(app)).locator('#record').isVisible(), 'ready again', 15)
    assert.equal(await view(panel), 'record')
    const now = await state(app)
    assert.ok(now.minimized)
    assert.equal(now.shows, shows, 'the main window was seen')
  }
  await doWindow(app, 'restore')
  await visible(app)
  await until(async () => !(await windowOf(app, 'Dulo bar')), 'the bar goes', 4)
  await app.close()
})

test('full screen', async (t) => {
  const { app, panel } = await open(t)
  await visible(app)
  const { bounds } = await state(app)
  await doWindow(app, 'setFullScreen', true)
  await is(app, (s) => s.full, 'full screen')
  await press(app, 'Alt+Shift+V')
  await counts(app)
  await wait(400)
  const stopped = performance.now()
  await press(app, 'Alt+Shift+V')
  await waitView(panel, 'video')
  await visible(app)
  t.diagnostic('from Stop to the video: ' + Math.round(performance.now() - stopped) + ' ms')
  assert.equal((await state(app)).full, !mac)
  await float(app, panel)
  await panel.evaluate(() => dulo.float(false))
  await visible(app)
  assert.equal((await state(app)).full, !mac)
  if (!mac) await doWindow(app, 'setFullScreen', false)
  await is(app, (s) => !s.full, 'window')
  await wait(300)
  nearBounds((await state(app)).bounds, bounds)
  await app.close()
})

test('still pictures', async (t) => {
  const { app, panel } = await open(t)
  await visible(app)
  const still = (id) => panel.evaluate(async (id) => {
    const bytes = await dulo.still(id)
    if (!bytes) return
    const { width, height } = await createImageBitmap(new Blob([bytes]))
    return { width, height, first: new Uint8Array(bytes)[0] }
  }, id)
  const { workArea, scaleFactor } = await state(app)
  const got = await still('screen:42:0')
  assert.equal(got.first, 0xff)
  near(got.width, Math.min(1920, Math.round(workArea.width * scaleFactor)), 1)
  assert.equal((await still('window:42:0')).width, 1920)
  assert.equal(await still('window:43:0'), undefined)
  await assert.rejects(still('file:1'), /Choose a screen or window/)
  // One at a time, and only the last question gets an answer. The small pictures go on meanwhile.
  await app.evaluate(() => { fake.slow = 150; fake.most = 0 })
  const answers = await panel.evaluate(async () => (await Promise.all(['screen:42:0', 'window:42:0', 'screen:42:0', 'window:42:0'].map((id) => dulo.still(id)))).map(Boolean))
  assert.deepEqual(answers, [false, false, false, true])
  assert.equal(await app.evaluate(() => fake.most), 1)
  const took = await app.evaluate(({ nativeImage }) => {
    const [width, height] = [1920, 1200]
    const picture = nativeImage.createFromBitmap(process.getBuiltinModule('node:crypto').randomBytes(width * height * 4), { width, height })
    const start = performance.now()
    const { length } = picture.toJPEG(92)
    return { ms: Math.round(performance.now() - start), length }
  }).catch((error) => error.message)
  t.diagnostic('the worst picture (noise) as a JPEG: ' + JSON.stringify(took))
  await app.close()
})

test('no page reaches another computer', async (t) => {
  const { panel } = await open(t)
  const failed = []
  panel.on('requestfailed', (request) => failed.push(`${new URL(request.url()).protocol} ${request.failure().errorText}`))
  const load = (src) =>
    panel.evaluate((src) => new Promise((done) => {
      const picture = new Image()
      picture.onload = picture.onerror = ({ type }) => done(type)
      picture.src = src
    }), src)
  assert.equal(await load('../assets/icon-small.png'), 'load')
  assert.equal(await load('file://127.0.0.1/share/x.png'), 'error')
  await until(() => failed.includes('file: net::ERR_BLOCKED_BY_CLIENT'), `it is stopped before it leaves: ${failed}`, 5)
})

test('the menu of a Mac', async (t) => {
  const { app, panel } = await open(t, { as: 'mac' })
  await visible(app)
  const choose = (label) => app.evaluate((_, label) => fake.trays.at(-1).items.find((item) => item.label === label).click(), label)
  const barIs = (on) => until(async () => (await windowOf(app, 'Dulo bar'))?.visible === on, 'the bar is ' + (on ? 'there' : 'away'), 5)
  await press(app, 'Alt+Shift+V')
  const page = await counts(app)
  await barIs(false)
  await choose('Pause')
  await until(() => page.locator('.paused').count(), 'paused', 3)
  await choose('Resume')
  await choose('Show the bar')
  await barIs(true)
  await choose('Show the bar')
  await barIs(false)
  await choose('Draw on the screen')
  await barIs(true)
  await press(app, 'Escape')
  await barIs(false)
  await choose('Throw away…')
  await barIs(true)
  await page.locator('#keep').evaluate((button) => button.click())
  await barIs(false)
  await wait(400)
  await choose('Stop')
  await waitView(panel, 'video')
  await visible(app)
  assert.ok(await app.evaluate(() => fake.trays.at(-1).destroyed))
  await app.close()
})

test('closing with links, from the floating bar', async (t) => {
  const google = await fakeGoogle()
  t.after(() => google.close())
  const { app, panel, folder } = await open(t, { google, preupload: false })
  await visible(app)
  assert.ok((await panel.evaluate(() => dulo.connect())).ok)
  await press(app, 'Alt+Shift+V')
  await counts(app)
  await wait(400)
  await press(app, 'Alt+Shift+V')
  await waitView(panel, 'video')
  await visible(app)
  const [name] = await videos(folder)
  const gone = () => until(async () => !(await windowOf(app, 'Dulo bar')) && !(await windowOf(app, 'Your face')), 'nothing floats any more', 5)

  // An upload that somebody waits for: the question belongs to a window that can be seen.
  google.trouble = (what) => (what === 'part' ? { status: 503 } : undefined)
  await panel.evaluate((name) => dulo.share({ name, hours: 1 }), name)
  await float(app, panel)
  await app.evaluate(() => { fake.answer = new Promise((done) => (fake.reply = done)) })
  await doWindow(app, 'close')
  await until(() => app.evaluate(() => fake.asked === 1), 'it asks', 5)
  await visible(app)
  await gone()
  await app.evaluate(() => fake.reply(0)) // close when it is done
  await is(app, (s) => s.minimized, 'it waits, minimized')
  google.trouble = () => {}
  await until(() => app.evaluate(() => fake.trays.at(-1)?.menu?.[0].startsWith('Closes a link at')), 'it stays for the link', 20)

  await app.evaluate(() => fake.trays.at(-1).click())
  await visible(app)
  await float(app, panel)
  await doWindow(app, 'close')
  await until(() => app.evaluate(() => fake.trays.filter((tray) => !tray.destroyed).length === 1), 'in the tray again', 8)
  await gone()
  assert.equal((await state(app)).visible, false)
  await app.close()
})
