// What the tests that drive the real app share: a camera film of a drawn face, a silent microphone, the stubs that keep
// the app off the real keys, mouse, clipboard and browser, and a look into the finished video.
import assert from 'node:assert/strict'
import { mkdtemp, open, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import electron from 'electron'
import { _electron } from 'playwright-core'
import { CLIENT } from './fake-google.js'

export const root = path.join(import.meta.dirname, '..')

// One folder for all that a test file writes, gone when the file is done. A second app of a test may use the data of the first.
let scratch
after(() => scratch && scratch.then((folder) => rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => {})))
export const folderFor = async (name) => mkdtemp(path.join(await (scratch ??= mkdtemp(path.join(tmpdir(), 'dulo-test-'))), `${name}-`))

/**
 * Writes a Y4M film for Chromium's --use-file-for-fake-video-capture. It starts again when it ends.
 * `at(seconds)` gives the head: [x, y, size] in pixels. `stripes` puts fine stripes behind the person.
 */
export async function movingFace(file, { width = 640, height = 360, fps = 30, seconds = 2, at = () => [320, 165, 62], stripes = false } = {}) {
  const out = await open(file, 'w')
  await out.write(`YUV4MPEG2 W${width} H${height} F${fps}:1 Ip A1:1 C420jpeg\n`)
  const y = Buffer.alloc(width * height)
  const u = Buffer.alloc((width * height) / 4)
  const v = Buffer.alloc((width * height) / 4)
  let before
  for (let i = 0; i < fps * seconds; i++) {
    const [cx, cy, s] = at(i / fps)
    const place = String([cx, cy, s])
    if (place !== before) paint(cx, cy, s) // a still head is drawn only once
    before = place
    await out.write('FRAME\n')
    await out.write(y)
    await out.write(u)
    await out.write(v)
  }
  await out.close()

  function paint(cx, cy, s) {
    // Back to front: [centre x, centre y, radius x, radius y, red, green, blue], in units of the head.
    const shapes = [
      [0, 2.2, 1.8, 1.1, 58, 74, 138], [0, 1.05, 0.36, 0.5, 178, 122, 84], [0, -0.25, 0.95, 1.15, 42, 26, 16], [0, 0, 0.8, 1.05, 222, 172, 134],
      ...[-1, 1].flatMap((k) => [[k * 0.32, -0.34, 0.2, 0.045, 42, 26, 16], [k * 0.32, -0.12, 0.15, 0.085, 250, 250, 250], [k * 0.32, -0.12, 0.075, 0.075, 32, 20, 12]]),
      [0, 0.18, 0.06, 0.2, 190, 138, 102], [0, 0.26, 0.13, 0.05, 160, 105, 75], [0, 0.52, 0.27, 0.09, 168, 60, 60]
    ].map(([x, y, rx, ry, ...rgb]) => [cx + x * s, cy + y * s, rx * s, ry * s, ...rgb])
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < width; px++) {
        const stripe = stripes && px % 12 < 6 ? -70 : 0
        let [r, g, b] = [112 + py / 12 + stripe, 128 + py / 14 + stripe, 146 + stripe]
        for (const [x, yy, rx, ry, R, G, B] of shapes) {
          const dx = (px - x) / rx
          const dy = (py - yy) / ry
          if (dx * dx + dy * dy >= 1) continue
          const light = 1 - 0.18 * Math.max(0, dx * 0.7 + dy * 0.5)
          ;[r, g, b] = [R * light, G * light, B * light]
        }
        const p = py * width + px
        y[p] = 0.299 * r + 0.587 * g + 0.114 * b
        if (py & 1 || px & 1) continue
        const q = (py >> 1) * (width >> 1) + (px >> 1)
        u[q] = 128 - 0.1687 * r - 0.3313 * g + 0.5 * b
        v[q] = 128 + 0.5 * r - 0.4187 * g - 0.0813 * b
      }
    }
  }
}

/** A microphone that hears nothing for `quiet` seconds and then a voice-like noise, for --use-file-for-fake-audio-capture. */
export async function quietThenLoud(file, { quiet = 14, loud = 8, rate = 48_000 } = {}) {
  const samples = (quiet + loud) * rate
  const wav = Buffer.alloc(44 + samples * 2)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  for (const [value, at, bytes] of [[16, 16, 4], [1, 20, 2], [1, 22, 2], [rate, 24, 4], [rate * 2, 28, 4], [2, 32, 2], [16, 34, 2]]) wav.writeUIntLE(value, at, bytes)
  wav.write('data', 36)
  wav.writeUInt32LE(samples * 2, 40)
  // A buzz that comes and goes several times a second: noise suppression takes a steady tone for noise.
  for (let i = quiet * rate; i < samples; i++) {
    const t = i / rate
    const buzz = [140, 280, 420, 700, 1100].reduce((sum, hertz) => sum + Math.sin(2 * Math.PI * hertz * t), 0) / 5
    wav.writeInt16LE(Math.round(26_000 * buzz * (Math.sin(2 * Math.PI * 3 * t) > 0 ? 1 : 0.05)), 44 + i * 2)
  }
  await writeFile(file, wav)
}

// Loaded before the app. The mouse and the keyboard of the person at this computer never reach it: what pointer.js
// tells is kept in fake.news, and a test sends its own with fake.point().
const STUBS = `
const electron = require('electron')
const { app, BrowserWindow, clipboard, dialog, globalShortcut, shell } = electron
globalThis.fake = { keys: {}, copied: [], opened: [], asked: 0, answer: 1, news: [], cursor: { x: -30000, y: -30000 }, trays: [] }
globalShortcut.register = (key, run) => ((fake.keys[key] = run), true)
globalShortcut.unregister = (key) => delete fake.keys[key]
clipboard.writeText = (text) => fake.copied.push(text)
shell.openExternal = async (url) => {
  fake.opened.push(url)
  if (url.startsWith('http://127.0.0.1:')) fetch(url).catch(() => {}) // a browser that says yes
}
shell.openPath = async () => ''
shell.showItemInFolder = () => {}
shell.trashItem = (file) => require('node:fs/promises').rm(file) // not into the bin of the person at this computer
dialog.showMessageBox = async (_window, question) => (fake.asked++, (fake.question = question), { response: await fake.answer })
dialog.showErrorBox = (_title, text) => (console.error(text), app.exit(1)) // an error in the app would wait here for a click
class FakeTray {
  constructor() { fake.trays.push(this) }
  on(name, run) { if (name === 'click') this.click = run }
  setToolTip(text) { this.tip = text }
  setTitle(text) { this.title = text }
  setContextMenu(menu) { this.menu = (this.items = menu.items).map((item) => item.label) }
  displayBalloon(balloon) { this.balloon = balloon.content }
  destroy() { this.destroyed = true }
}
// The names that electron gives cannot be changed, so main.js is handed them through a module of our own with our Tray.
globalThis.FakeTray = FakeTray
require('node:module').registerHooks({
  resolve: (name, context, next) => (name === 'electron' && context.parentURL?.endsWith('/src/main.js') ? { url: 'fake:electron', shortCircuit: true } : next(name, context)),
  load: (url, context, next) => (url === 'fake:electron' ? { format: 'module', shortCircuit: true, source: "export * from 'electron'; export const Tray = globalThis.FakeTray" } : next(url, context))
})
app.whenReady().then(() => (electron.screen.getCursorScreenPoint = () => fake.cursor))
// No window of a test takes the keyboard from the person at this computer.
BrowserWindow.prototype.show = function () { this.showInactive() }
// The real mouse pointer goes through the drawing window. It would end a stroke when another window appears under it.
const { setIgnoreMouseEvents } = BrowserWindow.prototype
BrowserWindow.prototype.setIgnoreMouseEvents = () => {}
app.on('browser-window-created', (_event, window) => {
  if (!window.isFocusable()) setIgnoreMouseEvents.call(window, true)
  const { webContents } = window
  const send = webContents.send.bind(webContents)
  webContents.send = (name, ...values) => (name === 'pointer' ? void fake.news.push(...values) : send(name, ...values))
  fake.point ??= (news) => send('pointer', news) // the first window is the panel
})
`

// At most three apps at a time, over all test files, so that four with the one of start.test.js. A port is free again
// by itself when its test file ends, however it ends.
async function slot() {
  for (;;) {
    for (const port of [47_611, 47_612, 47_613]) {
      const server = createServer()
      const got = await new Promise((resolve) => server.once('error', () => resolve(false)).listen(port, '127.0.0.1', () => resolve(true)))
      if (got) return () => server.close()
    }
    await wait(250)
  }
}

/**
 * Starts the app with these settings and stops it after the test. `film` and `voice` are files for the camera and microphone.
 * The first start is over and camera and microphone are on, unless the test wants something else. `as: 'mac'` is Dulo as on a Mac,
 * as far as Windows can.
 */
export async function launch(t, { data, stubsExtra = '', args = [], reuse = false, google, giveUp = 60_000, film, voice, as = process.env.DULO_AS ?? '', ...settings } = {}) {
  const release = await slot()
  t.after(release)
  data ??= await folderFor('data')
  const folder = path.join(data, 'videos')
  const stubs = path.join(data, 'stubs.cjs')
  await writeFile(stubs, STUBS + stubsExtra)
  if (!reuse) await writeFile(path.join(data, 'settings.json'), JSON.stringify({ folder, welcome: 'done', face: true, mic: true, ...settings }))
  if (google) {
    const servers = { ...google.addresses, partSize: 256 * 1024, pause: 20, longest: 100, giveUp }
    await writeFile(path.join(data, 'google.json'), JSON.stringify({ installed: { client_id: CLIENT.id, client_secret: CLIENT.secret }, servers }))
  }
  const app = await _electron.launch({
    executablePath: electron,
    cwd: root,
    env: { ...process.env, DULO_AS: as },
    args: [
      '-r', stubs, '.', ...args, `--user-data-dir=${data}`, '--use-fake-device-for-media-stream',
      ...(film ? [`--use-file-for-fake-video-capture=${film}`] : []),
      ...(voice ? [`--use-file-for-fake-audio-capture=${voice}`] : [])
    ]
  })
  const pid = await app.evaluate(() => process.pid)
  let closed = false
  app.on('close', () => ((closed = true), release()))
  t.after(async () => {
    if (!closed) {
      try { process.kill(pid) } catch {} // may have exited between check and kill
    }
    await app.close().catch(() => {})
    release()
  })
  const panel = await app.firstWindow()
  panel.on('console', (message) => t.diagnostic(message.text()))
  await panel.locator('body[data-view]').waitFor({ timeout: 60_000 }) // the page works
  return { app, panel, folder, data }
}

export const button = (panel, name) => panel.getByRole('button', { name, exact: true })
export const note = (panel) => panel.locator('#note p').textContent()
/** Waits until Dulo says this. What it says about a video comes a moment after the video. */
export const says = (panel, words) => panel.locator('#note').getByText(words, { exact: true }).waitFor()
/** The page of the video that was just recorded. */
export const saved = (panel) => panel.locator('[data-in="video"]:not([hidden])').getByText('Saved', { exact: true }).waitFor({ timeout: 60_000 })

/** The page of the floating bar ('bar') or of the round window ('face'). A new one comes with each recording. */
export async function child(panel, name = 'bar', seconds = 30) {
  let found
  await until(async () => (found = await childNow(panel, name)), `the window "${name}" is there`, seconds)
  return found
}
async function childNow(panel, name) {
  for (const page of panel.context().pages()) {
    if (!page.isClosed() && page !== panel && (await page.evaluate(() => window.name).catch(() => '')) === name) return page
  }
}

export async function until(check, what, seconds = 30) {
  for (const end = Date.now() + seconds * 1000; !(await check()); await wait(50)) assert.ok(Date.now() < end, `waited too long: ${what}`)
}

/** Turns 'Camera', 'Mic' or 'Sound' on or off, under the preview of the page Record. */
export const flip = (panel, name) => panel.locator('[data-in="record"]').getByRole('group', { name, exact: true }).getByRole('button').first().click()

export const near = (actual, expected, margin = 1) => assert.ok(Math.abs(actual - expected) <= margin, `${actual} is not within ${margin} of ${expected}`)

export const press = (app, key) => app.evaluate((_electron, key) => fake.keys[key]?.(), key)
export const keys = async (app) => (await app.evaluate(() => Object.keys(fake.keys))).sort()
export const titles = (app) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((window) => window.getTitle()).sort())

// Windows shows the lock screen instead of the windows then, so nothing can be seen in a video of the whole screen.
export async function locked(t, app) {
  const is = (await app.evaluate(({ powerMonitor }) => powerMonitor.getSystemIdleState(60))) === 'locked'
  if (is) t.skip('the screen of this computer is locked')
  return is
}

export const countdownOf = (app) => app.windows().find((page) => page.url().includes('/countdown.html')) // the seconds come after its name

/** Cuts the countdown short, if it is still there, and waits for the clock. Answers with the page of the bar. */
export async function started(app, panel) {
  const failed = panel.locator('#note p:not(:empty)') // back on the page Record, with the reason
  let bar
  const runs = () => bar?.locator('#time', { hasText: /^0:0\d$/ }).isVisible().catch(() => false)
  await until(async () => {
    await countdownOf(app)?.evaluate(() => document.getElementById('disc').click()).catch(() => {}) // it may just be closing
    bar = await childNow(panel, 'bar')
    return (await runs()) || (await failed.isVisible())
  }, 'the recording starts')
  assert.ok(await runs(), await note(panel))
  return bar
}

/** Records what is chosen on the page Record. Answers with the page of the bar. */
export async function begin(app, panel) {
  await panel.locator('.record').click()
  return started(app, panel)
}

export async function finish(panel) {
  await (await child(panel)).locator('#stop').click()
  await saved(panel)
}

/** Opens a window of our own and picks it. Shown without taking the keyboard; not `focusable: false`, or Windows does not list it. */
let windows = 0
export async function openTarget(app, panel, { width = 640, height = 400, body = '<body style="margin:0;background:blue">' } = {}) {
  const title = `Dulo test window ${process.pid} ${++windows}` // another run of the tests may have windows open too
  await app.evaluate(async ({ BrowserWindow }, { title, width, height, body }) => {
    const target = new BrowserWindow({ title, width, height, frame: false, show: false, webPreferences: { backgroundThrottling: false } }) // or it stands still behind another window
    await target.loadURL(`data:text/html,${encodeURIComponent(`<title>${title}</title>${body}`)}`)
    target.showInactive()
  }, { title, width, height, body })
  await panel.getByRole('radio', { name: 'One window' }).check()
  const tile = panel.locator('.sources label', { hasText: title })
  await until(async () => {
    await panel.evaluate(() => void dispatchEvent(new Event('focus'))) // the list of windows is made again
    // Not asked again at once: each new question throws away the answer to the one before.
    return tile.waitFor({ state: 'attached', timeout: 3000 }).then(() => true, () => false)
  }, 'the window is listed')
  if (!(await tile.isVisible())) await panel.locator('.chooser').click() // another one was picked before
  await tile.click()
  return title
}

export async function videoIn(folder) {
  const videos = (await readdir(folder)).filter((name) => name.endsWith('.mp4')).sort() // the names start with the time
  assert.ok(videos.length, `no video in ${folder}`)
  return path.join(folder, videos.at(-1))
}

// What the main process says about the window that shows this page or has this title, undefined when there is none.
export const windowOf = (app, name) =>
  app.evaluate(({ BrowserWindow, screen }, name) => {
    // One that is closing just now is still in the list, but does not answer any more.
    const there = BrowserWindow.getAllWindows().filter((window) => !window.isDestroyed() && window.webContents?.isDestroyed() === false)
    const window = there.find((window) => window.webContents.getURL().endsWith(name) || window.getTitle() === name)
    if (!window) return
    const bounds = window.getBounds()
    const display = screen.getDisplayMatching(bounds)
    return {
      visible: window.isVisible() && window.getOpacity() === 1, // it is clear while its shape changes
      minimized: window.isMinimized(),
      focusable: window.isFocusable(),
      bounds,
      bottom: bounds.y + bounds.height,
      screen: display.bounds,
      workArea: display.workArea,
      scale: display.scaleFactor
    }
  }, name)

export const move = (app, title, x, y) =>
  app.evaluate(({ BrowserWindow }, [title, x, y]) => BrowserWindow.getAllWindows().find((window) => window.getTitle() === title).setPosition(x, y), [title, x, y])

/**
 * Looks at pictures of a video, one every `step` seconds or at the `times`, in the page of the panel, which can decode
 * it. For each: how many points have `colour` inside the circle (or anywhere), where their middle and edges are, and
 * how `rough` the picture is there from one point to the next.
 */
export async function look(panel, file, { step = 0.2, times, colour = 'red', circle } = {}) {
  const bytes = (await readFile(file)).toString('base64')
  return panel.evaluate(async ({ bytes, step, times, colour, circle }) => {
    const { Input, BufferSource, MP4, VideoSampleSink } = await import('../node_modules/mediabunny/dist/bundles/mediabunny.min.mjs')
    const is = {
      red: (r, g, b) => r > 190 && g < 60 && b < 60,
      blue: (r, g, b) => b > 200 && r < 60 && g < 60,
      skin: (r, g, b) => r > 140 && r < 250 && r - g > 25 && g - b > 15,
      // Only how the colours relate: Windows darkens the whole screen behind some of its questions.
      pink: (r, g, b) => r > 80 && Math.abs(g / r - 0x3d / 0xe9) < 0.12 && Math.abs(b / r - 0x9a / 0xe9) < 0.12,
      ring: (r, g, b) => b - r > 15, // on white, down to its faint end
      blades: (r, g, b) => r > 8 && r < 200 && Math.abs(g - r) < 10 && Math.abs(b - g) < 14 // the grey shutter of the camera
    }[colour]
    const input = new Input({ source: new BufferSource(Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))), formats: [MP4] })
    const track = await input.getPrimaryVideoTrack()
    const duration = await track.computeDuration()
    times ??= Array.from({ length: Math.floor(duration / step) }, (_, i) => i * step)
    const wanted = times.map((time) => (time < 0 ? Math.max(0, duration + time) : time)) // below 0: before the end
    const [width, height] = [await track.getDisplayWidth(), await track.getDisplayHeight()]
    const { x, y, r } = circle ?? {}
    const [fromX, fromY] = circle ? [Math.max(0, Math.floor(x - r)), Math.max(0, Math.floor(y - r))] : [0, 0]
    const [w, h] = circle ? [Math.min(width - fromX, Math.ceil(2 * r)), Math.min(height - fromY, Math.ceil(2 * r))] : [width, height]
    const pen = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })
    const found = []
    let time = 0
    for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(wanted)) {
      sample.draw(pen, -fromX, -fromY, width, height)
      sample.close()
      const { data } = pen.getImageData(0, 0, w, h)
      let [n, sumX, sumY, left, right, top, bottom, rough, seen, before] = [0, 0, 0, Infinity, -Infinity, Infinity, -Infinity, 0, 0, 0]
      for (let py = 0; py < h; py++) {
        for (let px = 0; px < w; px++) {
          const at = [fromX + px, fromY + py]
          if (circle && Math.hypot(at[0] - x, at[1] - y) > r) {
            before = undefined
            continue
          }
          const i = 4 * (py * w + px)
          const bright = (data[i] + data[i + 1] + data[i + 2]) / 3
          if (px && before !== undefined) (rough += Math.abs(bright - before)), seen++
          before = bright
          if (!is(data[i], data[i + 1], data[i + 2])) continue
          n++
          sumX += at[0]
          sumY += at[1]
          left = Math.min(left, at[0])
          right = Math.max(right, at[0])
          top = Math.min(top, at[1])
          bottom = Math.max(bottom, at[1])
        }
      }
      found.push({ time: wanted[time++], n, x: sumX / n, y: sumY / n, wide: n ? right - left + 1 : 0, high: n ? bottom - top + 1 : 0, rough: rough / seen })
    }
    input.dispose()
    return found
  }, { bytes, step, times, colour, circle })
}
