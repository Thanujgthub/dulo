// Changes every setting of Dulo the way a person does, with the mouse and with the keyboard, and looks at what comes of it: in the
// preview, in the finished video, in its sound, or in what Dulo asks of the system. PLACES has a line for each key of settings.js.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { fitting, KEYS, LOOK, SETTINGS } from '../src/settings.js'
import {
  begin, button, child, countdownOf, finish, folderFor, keys as taken, launch, locked, look, movingFace, near, openTarget, press, saved, says, started, until, videoIn
} from './fake-camera.js'
import { fakeGoogle, FOLDER } from './fake-google.js'

// Where a person finds each setting: the section, the kind of control, and what there is to choose, or for a switch in the head of a group
// the name of that group. What has to be so before the row is there comes last.
const NAMES = { screen: ['Screen', 'Video look'], camera: ['Camera', 'Camera'], sound: ['Sound', 'Sound'], zoom: ['Zoom', 'Zoom and pointer'], recording: ['Recording', 'Recording'] }
const BRIGHT = ['#ffffff', '#ffd54a', '#ff5a5f', '#e93d9a', '#8e5cf0', '#3d63dd', '#2fa866']
const RING = ['#ffffff', '#000000', ...BRIGHT.slice(1, -1)]
const PLACES = {
  back: ['screen', 'picture'],
  padding: ['screen', 'slider'],
  corners: ['screen', 'slider'],
  shade: ['screen', 'slider'],
  ratio: ['screen', 'choice', { screen: 'Screen', '16:9': '16:9', '4:3': '4:3', '1:1': '1:1', '4:5': '4:5', '9:16': '9:16' }],

  face: ['camera', 'head', 'Camera'],
  faceId: ['camera', 'device'],
  faceHd: ['camera', 'switch'],
  faceBack: ['camera', 'picture'],
  faceBlur: ['camera', 'slider', { faceBack: 'blur' }],
  faceShape: ['camera', 'choice', { circle: 'Circle', square: 'Square', wide: 'Wide', tall: 'Tall' }],
  faceRound: ['camera', 'slider', { faceShape: 'square' }],
  faceSize: ['camera', 'slider'],
  faceX: ['camera', 'place'],
  faceY: ['camera', 'place'],
  faceShade: ['camera', 'slider'],
  faceRing: ['camera', 'slider'],
  faceRingColour: ['camera', 'colour', RING],
  faceCloser: ['camera', 'slider'],
  follow: ['camera', 'switch'],
  faceShrink: ['camera', 'switch'],
  mirror: ['camera', 'switch'],
  faceLight: ['camera', 'slider'],
  faceContrast: ['camera', 'slider'],
  faceWarmth: ['camera', 'slider'],
  faceVivid: ['camera', 'slider'],

  mic: ['sound', 'head', 'Microphone'],
  micId: ['sound', 'device'],
  micLevel: ['sound', 'slider'],
  micAuto: ['sound', 'switch'],
  noise: ['sound', 'switch'],
  voice: ['sound', 'switch'],
  sound: ['sound', 'head', 'Computer sound'],
  soundLevel: ['sound', 'slider'],

  zoom: ['zoom', 'head', 'Zoom'],
  zoomAt: ['zoom', 'menu', { smart: 'On double clicks and typing', click: 'On every click', keys: 'Only with the keys' }],
  zoomBy: ['zoom', 'slider'],
  zoomStay: ['zoom', 'slider'],
  zoomSpeed: ['zoom', 'choice', { slow: 'Slow', normal: 'Normal', fast: 'Fast' }],
  halo: ['zoom', 'switch'],
  haloColour: ['zoom', 'colour', BRIGHT, { halo: true }],
  clicks: ['zoom', 'switch'],
  clickColour: ['zoom', 'colour', BRIGHT, { clicks: true }],
  inkFades: ['zoom', 'switch'],
  showKeys: ['zoom', 'switch'],
  showKeysSize: ['zoom', 'choice', { small: 'Small', normal: 'Normal', large: 'Large' }, { showKeys: true }],
  showKeysPlace: ['zoom', 'choice', { bottom: 'Bottom', top: 'Top' }, { showKeys: true }],

  quality: ['recording', 'menu', { full: 'As the screen', 1440: '1440p', 1080: '1080p', 720: '720p' }],
  fps: ['recording', 'choice', { 30: '30 fps', 60: '60 fps' }],
  detail: ['recording', 'choice', { small: 'Low', normal: 'Normal', best: 'High' }],
  countdown: ['recording', 'choice', { 0: 'Off', 3: '3 s', 5: '5 s', 10: '10 s' }],
  stopAfter: ['recording', 'menu', { 0: 'Never', 5: 'After 5 minutes', 15: 'After 15 minutes', 30: 'After 30 minutes', 60: 'After 1 hour' }],
  chime: ['recording', 'switch'],
  after: ['recording', 'menu', { open: 'Show the video', stay: 'Stay ready for the next one' }],
  notes: ['recording', 'text'],
  showNotes: ['recording', 'switch'],
  notesSize: ['recording', 'slider'],
  notesSpeed: ['recording', 'slider'],

  look: ['General', 'choice', { dark: 'Dark', light: 'Light', system: 'As the system' }],
  glass: ['General', 'choice', { black: 'Black', aurora: 'Aurora', spatial: 'Spatial', daylight: 'Daylight' }],
  login: ['General', 'switch'],
  closeTo: ['General', 'choice', { quit: 'Quit Dulo', tray: 'Stay ready' }],
  hours: ['Google Drive and links', 'menu', { 1: '1 hour', 24: '24 hours', 168: '7 days', 0: 'Never' }],
  preupload: ['Google Drive and links', 'switch'],
  autoLink: ['Google Drive and links', 'switch']
}
// Those that have no row. `kind` is above the preview, `looks` are the small pictures of the videos. Nobody chooses the others:
// whether the first start is over (start.test.js) and what the graphics chip can do (recording.test.js).
const OTHERS = ['kind', 'looks', 'welcome', 'encoder', 'chipFailed']

// The real pages. Playwright's own clicks wait until nothing moves, which takes too long for the hundreds of them here. So the mouse
// and the keyboard are used directly, and at() looks whether a person could hit the thing.

const stored = new WeakMap() // page -> the file where its settings are
/** What is on the disk, and not only in the page. */
async function settingsOf(panel) {
  let now
  // While this reads, main.js cannot replace the file and writes into it: what is read then can be half of it.
  await until(async () => (now = await readFile(stored.get(panel), 'utf8').then(JSON.parse).catch(({ code }) => code === 'ENOENT' && {})), 'the settings can be read', 3)
  return { ...Object.fromEntries(Object.entries(SETTINGS).map(([key, { first }]) => [key, first])), ...now }
}
const becomes = (panel, key, value) => until(async () => (await settingsOf(panel))[key] === value, `${key} is ${value}`, 5)

async function open(t, settings) {
  const it = await launch(t, { countdown: 0, ...settings })
  stored.set(it.panel, path.join(it.data, 'settings.json'))
  it.panel.setDefaultTimeout(8000)
  it.panel.on('pageerror', (error) => t.diagnostic(error.stack))
  return it
}

/** Scrolls to an element and answers where its point (x, y), from 0 to 1, is in the window. */
const at = (element, x = 0.5, y = 0.5) =>
  element.evaluate(async (element, [x, y]) => {
    element.scrollIntoView({ block: 'center' })
    const { left, top, width, height } = element.getBoundingClientRect()
    const place = [left + x * width, top + y * height]
    const there = document.elementFromPoint(...place)
    if (!there || !(element.contains(there) || there.contains(element))) throw new Error(`${element.outerHTML.slice(0, 200)} is not to be seen, but ${there?.outerHTML.slice(0, 200)}`)
    if (element.closest(':disabled')) throw new Error(`${element.outerHTML.slice(0, 200)} is grey`)
    return place
  }, [x, y])
const click = async (panel, element, x, y) => panel.mouse.click(...(await at(element, x, y)))
const key = async (panel, element, name) => {
  await element.evaluate((element) => element.focus())
  await panel.keyboard.press(name)
}
async function type(panel, field, text) {
  await click(panel, field) // which chooses all of it
  await panel.keyboard.type(text)
  await panel.keyboard.press('Enter')
}
const view = (panel, name) => click(panel, panel.locator(`header [data-view-to="${name}"]`))

/** The row of a setting on the page Settings, or beside the preview with `beside`. Its section is opened first, as a person does. */
async function rowOf(panel, name, beside) {
  const [section, kind, group] = PLACES[name]
  const [tab, title] = NAMES[section] ?? [section, section]
  const page = panel.locator(beside ? '[data-in="record"] aside' : '[data-in="settings"]')
  if (!(await page.isVisible())) await view(panel, beside ? 'record' : 'settings')
  const opener = page.getByRole('tab', { name: beside ? tab : title, exact: true })
  if ((await opener.getAttribute('aria-selected')) !== 'true') await click(panel, opener)
  const part = page.locator('[role=tabpanel]:not([hidden])')
  return kind === 'head' ? part.locator(`.group[aria-label="${group}"] .head`) : part.locator(`.row[data-key="${name === 'faceY' ? 'faceX' : name}"]`)
}

const HUNDREDTHS = ['faceCloser', 'zoomBy']
const PLACE = ['Top', 'Middle', 'Bottom']
const SIDE = ['left', 'middle', 'right']
const labelled = (row, words) => row.locator('label', { hasText: new RegExp(`^${words}$`) })

/** Chooses a value with the mouse, or types it. beside: in the column of the page Record. */
async function choose(panel, name, value, beside = true) {
  const row = await rowOf(panel, name, beside)
  const [, kind, words] = PLACES[name]
  if (kind === 'head' || kind === 'switch') await click(panel, row.locator('.switch'))
  else if (kind === 'slider') await type(panel, row.locator('.value'), String(value / (HUNDREDTHS.includes(name) ? 100 : 1)))
  else if (kind === 'choice') await click(panel, labelled(row, words[value]))
  else if (kind === 'menu') await row.locator('select').selectOption({ label: words[value] })
  else if (kind === 'device') await row.locator('select').selectOption(value)
  else if (kind === 'colour') await click(panel, row.locator(`label[title="${value}"]`))
  else if (kind === 'text') await row.locator('textarea').fill(value)
  else if (kind === 'place') await click(panel, row.getByRole('button', { name: `${PLACE[value[1] * 2]}, ${SIDE[value[0] * 2]}` }))
  else {
    const [way, tile] = value
    await click(panel, labelled(row, way))
    if (tile) await click(panel, row.locator(tile.startsWith('#') ? `label[title="${tile}"]` : `label:has(img[alt="${tile}"])`))
  }
}

/** Several at once, beside the preview: { key: value }. For a picture: [way, name], for the place: faceX: [x, y]. */
async function set(panel, wanted) {
  for (const [name, value] of Object.entries(wanted)) {
    if ((await settingsOf(panel))[name] === value) continue
    await choose(panel, name, value)
    if (!Array.isArray(value)) await becomes(panel, name, value)
  }
}

const wordsOf = (name, value) => (['choice', 'menu'].includes(PLACES[name][1]) ? PLACES[name][2][value] : value)
/** What the control itself shows, which is what the page has. */
const shown = (row, [, kind]) =>
  row.evaluate((row, kind) => {
    if (kind === 'switch' || kind === 'head') return row.querySelector('[role=switch]').checked
    if (kind === 'slider') return Number(row.querySelector('[type=range]').value)
    if (kind === 'device') return row.querySelector('select').value
    if (kind === 'menu') return row.querySelector('select').selectedOptions[0].textContent
    if (kind === 'place') return row.querySelector('[aria-pressed=true]')?.title
    if (kind === 'text') return row.querySelector('textarea').value
    const chosen = [...row.querySelectorAll('input:checked')]
    const label = (kind === 'picture' ? chosen.filter((input) => !input.closest('[hidden]')) : chosen).at(-1).parentElement
    return label.title || label.querySelector('img[alt]:not([alt=""])')?.alt || label.textContent
  }, kind)

const LAST = ['sound', 'zoom', 'clicks'] // on at first. Without them, what belongs to them is grey or away
const TWO = "app.commandLine.appendSwitch('use-fake-device-for-media-stream', 'device-count=2')" // cameras

test('every setting has a line here, and nothing here is without a setting', () => {
  assert.deepEqual([...Object.keys(PLACES), ...OTHERS].sort(), Object.keys(SETTINGS).sort())
  for (const [key, { first, least, most, values, fits }] of Object.entries(SETTINGS)) {
    assert.ok(fits(first), `${key} does not allow its own first value`)
    if (least === undefined) continue
    assert.ok(fits(least) && fits(most) && !fits(least - 0.001) && !fits(most + 0.001) && !fits(NaN) && !fits(String(first)), `the limits of ${key}`)
    assert.equal(values, undefined)
  }
  assert.deepEqual(fitting({ padding: 26, corners: 48, back: 'url(x)', nothing: 1, toString: 1 }), { corners: 48 })
})

test('each can be changed with the mouse and the keyboard, keeps to its limits, and is there after a restart', { timeout: 95_000 }, async (t) => {
  const google = await fakeGoogle()
  t.after(() => google.close())
  const { app, panel, data } = await open(t, { google, face: false, mic: false, stubsExtra: TWO })
  await panel.evaluate(() => window.dulo.connect())
  for (const [name, place] of Object.entries(PLACES)) {
    if (name === 'faceY') continue // the same control as faceX
    const [, kind, words, needs] = place
    const { first, least, most, step } = SETTINGS[name]
    for (const [other, value] of Object.entries((kind === 'slider' ? words : needs) ?? {})) {
      if (PLACES[other][1] === 'picture') await choose(panel, other, ['Blur'], false)
      else if ((await shown(await rowOf(panel, other), PLACES[other])) !== wordsOf(other, value)) await choose(panel, other, value, false)
    }
    const row = await rowOf(panel, name)
    let now
    const is = (value) => until(async () => (now = await shown(row, place)) === value, `${name} shows ${value}`, 5).catch((error) => assert.fail(`${error.message}, not ${now}`))
    if (kind === 'switch' || kind === 'head') {
      const input = row.locator('.switch')
      await click(panel, input)
      await is(!first)
      await key(panel, input, 'Space')
      await is(first)
      if (!LAST.includes(name)) await click(panel, input) // stays the other way round, for the restart
    } else if (kind === 'slider') {
      const [range, field] = [row.locator('[type=range]'), row.locator('.value')]
      await click(panel, range, 0.995)
      await is(most)
      for (const [press, value] of [['Home', least], ['ArrowRight', least + step], ['Shift+ArrowRight', Math.min(most, least + 11 * step)], ['End', most], ['ArrowRight', most]]) {
        await key(panel, range, press)
        await is(value)
      }
      for (const [typed, value] of [['-9999', least], ['9999', most]]) {
        await type(panel, field, typed)
        await is(value)
      }
      await panel.mouse.dblclick(...(await at(range, 0.25)))
      await is(first)
      await key(panel, range, 'ArrowRight')
      await is(first + step)
    } else if (kind === 'choice' || kind === 'colour') {
      const order = kind === 'choice' ? await row.locator('label').allTextContents() : words
      assert.deepEqual([...order].sort(), Object.values(words).sort())
      for (const text of order) {
        await click(panel, kind === 'choice' ? labelled(row, text) : row.locator(`label[title="${text}"]`))
        await is(text)
      }
      await key(panel, row.locator('input:checked'), 'ArrowLeft')
      await is(order.at(-2))
      const other = kind === 'colour' ? words.find((value) => value !== first) : SETTINGS[name].values.find((value) => value !== first)
      if (order.at(-2) === wordsOf(name, first)) await choose(panel, name, other, false)
    } else if (kind === 'menu') {
      const select = row.locator('select')
      const order = await select.locator('option').allTextContents()
      assert.deepEqual([...order].sort(), Object.values(words).sort())
      for (const text of order) {
        await select.selectOption({ label: text })
        await is(text)
      }
      for (const press of ['Enter', 'ArrowUp', 'Enter']) await key(panel, press === 'Enter' && !(await select.evaluate((one) => one.matches(':open'))) ? select : panel.locator(':focus'), press)
      await is(order.at(-2))
      if (order.at(-2) === wordsOf(name, first)) await choose(panel, name, SETTINGS[name].values.find((value) => value !== first), false)
    } else if (kind === 'device') {
      const ids = await row.locator('option').evaluateAll((all) => all.map(({ value }) => value))
      assert.ok(ids.length > 1, `only ${ids}`)
      await row.locator('select').selectOption(ids.at(-1))
      await is(ids.at(-1))
    } else if (kind === 'place') {
      await click(panel, row.getByRole('button', { name: 'Top, middle' }))
      await is('Top, middle')
      await key(panel, row.getByRole('button', { name: 'Middle, left' }), 'Enter')
      await is('Middle, left')
    } else if (kind === 'text') {
      await click(panel, row.locator('textarea'))
      await panel.keyboard.type('Hello, and welcome.')
      await is('Hello, and welcome.')
    } else {
      for (const [way, tile] of [['Colour', '#b5533c'], ['Wallpaper', 'Graphite']]) {
        await choose(panel, name, [way, tile], false)
        await is(tile)
      }
      await key(panel, row.locator('.tiles input:checked'), 'ArrowRight')
      await is('First light')
      if (name === 'faceBack') await choose(panel, name, ['Colour', '#4f8a6b'], false)
    }
  }
  for (const name of LAST) await choose(panel, name, false, false)
  await becomes(panel, 'autoLink', true)
  await becomes(panel, LAST.at(-1), false)
  const now = await settingsOf(panel)
  const same = Object.keys(PLACES).filter((name) => now[name] === SETTINGS[name].first)
  assert.deepEqual(same, [], 'these are as they were at first')
  await app.close()

  const { panel: later } = await open(t, { data, reuse: true, google, stubsExtra: TWO })
  await later.waitForTimeout(500)
  assert.deepEqual(await settingsOf(later), now)
  for (const [name, place] of Object.entries(PLACES)) {
    if (name === 'faceY') continue
    const value = await shown(await rowOf(later, name), place)
    const wanted = { faceX: 'Middle, left', back: 'First light', faceBack: 'Blur' }[name] ?? wordsOf(name, now[name])
    assert.equal(value, wanted, `the control of ${name}`)
  }
})

// Pictures: of the finished video, and of the preview, as { width, height, at(x, y) } with places from 0 to 1 and colours as [r, g, b].

const asPicture = ({ width, height, bytes }) => {
  const data = Buffer.from(bytes, 'base64')
  const pixel = (x, y) => [...data.subarray(4 * (y * width + x), 4 * (y * width + x) + 3)]
  const inside = (value, length) => Math.min(length - 1, Math.max(0, Math.round(value)))
  return {
    width,
    height,
    pixel,
    data,
    at: (x, y) => pixel(inside(x * width, width), inside(y * height, height)),
    /** The mean colour of a rectangle, in pixels. */
    mean(x, y, w, h) {
      const sum = [0, 0, 0]
      let n = 0
      for (let py = inside(y, height); py < inside(y + h, height); py += 2) {
        for (let px = inside(x, width); px < inside(x + w, width); px += 2, n++) pixel(px, py).forEach((value, i) => (sum[i] += value))
      }
      return sum.map((value) => value / n)
    },
    /** What lies around all points with such a colour, in pixels, and where their middle is. */
    around(is) {
      const box = { n: 0, left: Infinity, right: -1, top: Infinity, bottom: -1, x: 0, y: 0 }
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = 4 * (y * width + x)
          if (!is(data[i], data[i + 1], data[i + 2])) continue
          box.n++
          box.x += x
          box.y += y
          box.left = Math.min(box.left, x)
          box.right = Math.max(box.right, x + 1)
          box.top = Math.min(box.top, y)
          box.bottom = y + 1
        }
      }
      return { ...box, x: box.x / box.n, y: box.y / box.n, width: box.right - box.left, height: box.bottom - box.top }
    }
  }
}
let dumps = 0
const dump = async (picture, name) => process.env.DUMP && writeFile(path.join(process.env.DUMP, `${String(++dumps).padStart(2, '0')}-${name}.${picture.width}x${picture.height}.raw`), picture.data)
const BLUE = (r, g, b) => b > 190 && r < 70 && g < 70
const RED = (r, g, b) => r > 170 && g < 70 && b < 70
const SKIN = (r, g, b) => r > 140 && r < 250 && r - g > 25 && g - b > 15
const hex = (colour) => [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16))
const light = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const apart = (one, other) => Math.max(...one.map((value, i) => Math.abs(value - other[i])))
const alike = (one, other, what, most = 14) => assert.ok(apart(one, other) <= most, `${what}: ${one.map(Math.round)} is not ${other.map(Math.round)}`)

/** Pictures of a video at these times, in seconds. Below 0 is before its end. Also how long it is and how many pictures it has. */
async function film(panel, file, times = [-0.3]) {
  const bytes = (await readFile(file)).toString('base64')
  const found = await panel.evaluate(async ([bytes, times]) => {
    const { Input, BufferSource, MP4, VideoSampleSink, EncodedPacketSink } = await import('../node_modules/mediabunny/dist/bundles/mediabunny.min.mjs')
    const input = new Input({ source: new BufferSource(Uint8Array.fromBase64(bytes)), formats: [MP4] })
    const track = await input.getPrimaryVideoTrack()
    const seconds = await track.computeDuration()
    const [width, height] = [await track.getDisplayWidth(), await track.getDisplayHeight()]
    const pen = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
    const pictures = []
    for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(times.map((time) => (time < 0 ? Math.max(0, seconds + time) : time)))) {
      sample.draw(pen, 0, 0, width, height)
      sample.close()
      pictures.push({ width, height, bytes: new Uint8Array(pen.getImageData(0, 0, width, height).data.buffer).toBase64() })
    }
    let count = 0
    for await (const _ of new EncodedPacketSink(track).packets()) count++
    const sound = Boolean(await input.getPrimaryAudioTrack())
    input.dispose()
    return { pictures, seconds, count, sound }
  }, [bytes, times])
  return { ...found, file, size: bytes.length * 0.75, pictures: found.pictures.map(asPicture) }
}

const canvas = (panel) => panel.locator('.stage canvas')
/** What the preview shows now. */
const preview = async (panel) =>
  asPicture(await canvas(panel).evaluate((canvas) => {
    const { width, height } = canvas
    return { width, height, bytes: new Uint8Array(canvas.getContext('2d').getImageData(0, 0, width, height).data.buffer).toBase64() }
  }))
/** Waits until the preview shows this, and answers with that picture. */
async function previewed(panel, check, what) {
  let picture
  await until(async () => check((picture = await preview(panel))), `the preview shows ${what}`, 45).finally(() => dump(picture, 'preview'))
  return picture
}

/** Records for so many milliseconds, or as long as `meanwhile` takes, and looks into the video. Then the page Record is there again. */
async function record(app, panel, { ms = 700, times, meanwhile } = {}, folder) {
  await panel.mouse.move(2, 2) // no light on what the mouse was at last
  const bar = await begin(app, panel)
  await wait(ms)
  await meanwhile?.(bar)
  await finish(panel)
  const video = await film(panel, await videoIn(folder), times)
  for (const picture of video.pictures) await dump(picture, 'video')
  await view(panel, 'record')
  return { ...video, picture: video.pictures[0] }
}

const PLAIN = { kind: 'window', face: false, mic: false, sound: false, clicks: false }

test('the background, the space around, the corners, the shadow and the shape are in the preview and in the video', { timeout: 95_000 }, async (t) => {
  const { app, panel, folder, data } = await open(t, PLAIN)
  await openTarget(app, panel)
  // Half red, half green, to see that an own picture is not turned round.
  const own = path.join(data, 'own.png')
  const bytes = await panel.evaluate(() => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 800, height: 800 })
    const pen = canvas.getContext('2d')
    pen.fillStyle = '#c02020'
    pen.fillRect(0, 0, 400, 800)
    pen.fillStyle = '#20a040'
    pen.fillRect(400, 0, 400, 800)
    return canvas.toDataURL().split(',')[1]
  })
  await writeFile(own, Buffer.from(bytes, 'base64'))
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ filePaths: [file] }) }, own)

  /** Compares the edges of the blue window with where the settings put it. */
  function check(picture, { ratio, padding, corners = 0 }, what) {
    const { width, height } = picture
    near(width / height, ratio, 0.01)
    const gap = (Math.min(width, height) * padding) / 100
    const scale = Math.min((width - 2 * gap) / 1.6, height - 2 * gap)
    const [w, h] = [1.6 * scale, scale]
    const box = picture.around(BLUE)
    for (const [side, value] of [['left', (width - w) / 2], ['right', (width + w) / 2], ['top', (height - h) / 2], ['bottom', (height + h) / 2]]) {
      assert.ok(Math.abs(box[side] - value) <= 3, `${what}, ${side}: ${box[side]} is not ${value}, of ${width} × ${height}`)
    }
    // Along the diagonal of a corner, the blue begins 0.293 of the radius away from it.
    let from = 0
    while (from < 200 && !BLUE(...picture.pixel(box.left + from, box.top + from))) from++
    near(from, ((corners * Math.min(width, height)) / 1080) * 0.293, 2.5)
    return box
  }
  const both = async (wanted, ready, what) => {
    const before = await previewed(panel, ready, what)
    return [[before, `the preview of ${what}`], [(await record(app, panel, {}, folder)).picture, `the video of ${what}`]]
  }

  // Nothing around it. The rows that only a background needs are away.
  for (const [picture, what] of await both({}, (now) => BLUE(...now.at(0.5, 0.5)), 'no background')) {
    near(picture.width / picture.height, 1.6, 0.01)
    assert.ok(picture.around(BLUE).n > 0.98 * picture.width * picture.height, `${what} has something around the window`)
  }
  for (const name of ['padding', 'corners', 'shade']) assert.equal(await (await rowOf(panel, name, true)).isVisible(), false)

  await set(panel, { back: ['Colour', '#e3a857'], padding: 25, corners: 48, shade: 0, ratio: '1:1' })
  for (const [picture, what] of await both({}, (now) => now.width === now.height && apart(now.at(0.02, 0.02), hex('#e3a857')) < 6, 'a colour')) {
    const box = check(picture, { ratio: 1, padding: 25, corners: 48 }, what)
    for (const [x, y] of [[0.02, 0.02], [0.98, 0.02], [0.02, 0.98], [0.5, 0.9]]) alike(picture.at(x, y), hex('#e3a857'), what)
    alike(picture.pixel(Math.round(box.x), box.bottom + 5), hex('#e3a857'), `${what}, no shadow`)
  }

  await set(panel, { padding: 0, corners: 0, shade: 100, ratio: '9:16' })
  for (const [picture, what] of await both({}, (now) => now.height > 1.5 * now.width, 'no space around')) {
    const box = check(picture, { ratio: 9 / 16, padding: 0 }, what)
    const under = light(picture.pixel(Math.round(box.x), box.bottom + 5))
    assert.ok(under < 0.6 * light(hex('#e3a857')), `${what} has no shadow: ${under}`)
    alike(picture.at(0.5, 0.02), hex('#e3a857'), what)
  }

  await set(panel, { back: ['Own picture'] })
  await click(panel, (await rowOf(panel, 'back', true)).getByRole('button', { name: 'Choose a picture' }))
  await set(panel, { padding: 10, corners: 14, shade: 50, ratio: '16:9' })
  for (const [picture, what] of await both({}, (now) => now.width > 1.7 * now.height && RED(...now.at(0.02, 0.5)), 'an own picture')) {
    check(picture, { ratio: 16 / 9, padding: 10, corners: 14 }, what)
    alike(picture.at(0.02, 0.05), hex('#c02020'), what)
    alike(picture.at(0.98, 0.05), hex('#20a040'), what)
  }

  await set(panel, { back: ['Wallpaper', 'Graphite'], ratio: '4:3' })
  const wall = await panel.evaluate(async () => {
    const picture = await createImageBitmap(new Blob([await window.dulo.picture('graphite')]))
    const pen = new OffscreenCanvas(400, 300).getContext('2d')
    const scale = Math.max(400 / picture.width, 300 / picture.height)
    pen.drawImage(picture, (400 - picture.width * scale) / 2, (300 - picture.height * scale) / 2, picture.width * scale, picture.height * scale)
    return { width: 400, height: 300, bytes: new Uint8Array(pen.getImageData(0, 0, 400, 300).data.buffer).toBase64() }
  }).then(asPicture)
  for (const [picture, what] of await both({}, (now) => Math.abs(now.width / now.height - 4 / 3) < 0.01 && !RED(...now.at(0.02, 0.5)), 'a wallpaper')) {
    check(picture, { ratio: 4 / 3, padding: 10, corners: 14 }, what)
    for (const [x, y] of [[0, 0], [0.9, 0], [0, 0.9], [0.9, 0.9], [0.45, 0.02]]) {
      alike(picture.mean(x * picture.width, y * picture.height, picture.width / 10, picture.height / 12), wall.mean(x * 400, y * 300, 40, 25), `${what} at ${x}, ${y}`, 12)
    }
  }

  await set(panel, { ratio: '4:5' })
  near((await record(app, panel, { ms: 300 }, folder)).picture.width / (await previewed(panel, (now) => now.width < now.height, '4:5')).width, 1, 2)
  await set(panel, { ratio: 'screen' })
  const { picture } = await record(app, panel, { ms: 300 }, folder)
  near(picture.width / picture.height, 1.6, 0.01)
})

// The camera: a drawn face, left of the middle of its picture, in front of a wall with stripes.
async function filmed(stripes = false) {
  const file = path.join(await folderFor('film'), 'face.y4m')
  await movingFace(file, { seconds: 1, stripes, at: () => [230, 165, 48] })
  return file
}

const SIDES = { wide: [1.34, 0.75375], tall: [0.86, 1.1467] }
/** Where the settings put the face in a video of a window, in pixels. */
function faceIn({ width, height }, { faceShape, faceSize, faceX, faceY }) {
  const short = Math.min(width, height)
  const [w, h] = (SIDES[faceShape] ?? [1, 1]).map((side) => (side * faceSize * short) / 1000)
  const margin = 0.024 * short
  return { left: margin + faceX * (width - 2 * margin - w), top: margin + faceY * (height - 2 * margin - h), width: w, height: h }
}
const NOT_BLUE = (r, g, b) => !BLUE(r, g, b)
/** What is on the blue window, without the last lines, where Windows has the edge of the window. */
const onBlue = (picture) => asPicture({ width: picture.width, height: picture.height - 6, bytes: picture.data.subarray(0, 4 * picture.width * (picture.height - 6)) }).around(NOT_BLUE)
const isThere = (box, wanted, most = 3) => ['left', 'top', 'width', 'height'].every((side) => Math.abs(box[side] - wanted[side]) <= most)

test('the camera is where, how large and in which shape the settings say, with its ring and shadow', { timeout: 95_000 }, async (t) => {
  const { app, panel, folder } = await open(t, { ...PLAIN, film: await filmed(), faceShade: 0 })
  await openTarget(app, panel)
  assert.equal(onBlue(await previewed(panel, (now) => BLUE(...now.at(0.5, 0.5)), 'the window')).n, 0, 'a face, but the camera is off')
  await set(panel, { face: true })
  let last = {}
  for (const [wanted, corner] of [
    [{ faceShape: 'circle', faceSize: 120, faceX: [0, 0], faceRing: 0 }, 'blue'],
    [{ faceShape: 'square', faceRound: 0, faceSize: 480, faceX: [0, 0.5], faceRing: 12, faceRingColour: '#ffd54a' }, 'ring'],
    [{ faceShape: 'wide', faceRound: 50, faceSize: 300, faceX: [1, 0], faceRing: 6, faceRingColour: '#000000' }, 'blue'],
    [{ faceShape: 'tall', faceRound: 10, faceSize: 232, faceX: [0.5, 1], faceRing: 4, faceRingColour: '#ff5a5f' }, 'blue']
  ]) {
    await set(panel, wanted)
    const now = await settingsOf(panel)
    const before = await previewed(panel, (picture) => {
      const [box, there] = [onBlue(picture), faceIn(picture, now)]
      if (!isThere(box, there)) return false
      const edge = picture.pixel(box.left + (corner === 'ring' ? 6 : 2), box.top + (corner === 'ring' ? 6 : 2))
      if (corner === 'blue' ? !BLUE(...edge) : apart(edge, hex(now.faceRingColour)) > 30) return false
      const ring = (Math.min(there.width, there.height) / 2) * (now.faceRing / 100)
      const y = Math.round(box.top + box.height / 2)
      return (ring <= 5 || apart(picture.pixel(Math.round(box.left + ring / 2), y), hex(now.faceRingColour)) <= 40) &&
        apart(picture.pixel(Math.round(box.left + ring + 5), y), hex(now.faceRingColour)) > 40
    }, `the face as ${JSON.stringify(wanted)}`)
    const { picture } = await record(app, panel, {}, folder)
    for (const [one, what] of [[before, 'preview'], [picture, 'video']]) {
      const [box, there] = [onBlue(one), faceIn(one, now)]
      assert.ok(isThere(box, there, 5), `${what} of ${JSON.stringify(wanted)}: ${JSON.stringify(box)} is not ${JSON.stringify(there)}`)
      const edge = one.pixel(box.left + (corner === 'ring' ? 6 : 2), box.top + (corner === 'ring' ? 6 : 2))
      if (corner === 'blue') assert.ok(BLUE(...edge), `${what}: the corner of ${now.faceShape} is ${edge}`)
      else alike(edge, hex(now.faceRingColour), `${what}: the corner`, 30)
      // The ring at the left, half way down: a share of half the short side.
      const ring = (Math.min(there.width, there.height) / 2) * (now.faceRing / 100)
      const [middle, y] = [Math.round(box.left + ring / 2), Math.round(box.top + box.height / 2)]
      if (ring > 5) alike(one.pixel(middle, y), hex(now.faceRingColour), `${what}: the ring of ${now.faceShape}`, 40)
      assert.ok(apart(one.pixel(Math.round(box.left + ring + 5), y), hex(now.faceRingColour)) > 40, `${what}: the ring is too wide`)
    }
    const box = onBlue(picture)
    last = { box, under: picture.pixel(Math.round(box.left + box.width / 2), box.bottom + 2) }
  }
  // The shadow: darker blue around the face, and with a background also further away.
  await set(panel, { faceShade: 100 })
  const { picture } = await record(app, panel, {}, folder)
  const under = picture.pixel(Math.round(last.box.left + last.box.width / 2), last.box.bottom + 2)
  t.diagnostic(`under the face, without and with its shadow: ${last.under}, ${under}`)
  assert.ok(under[2] < 235 && last.under[2] > 245, `no shadow: ${under}`)
  await set(panel, { face: false })
  assert.equal(onBlue((await record(app, panel, { ms: 300 }, folder)).picture).n, 0, 'the camera is off, but there is a face')
})

/** How much each point differs from the one beside it, in a rectangle in pixels. */
function rough(picture, x, y, w, h) {
  let [sum, n] = [0, 0]
  for (let py = Math.round(y); py < y + h; py++) {
    for (let px = Math.round(x) + 1; px < x + w; px++, n++) sum += Math.abs(light(picture.pixel(px, py)) - light(picture.pixel(px - 1, py)))
  }
  return sum / n
}
const LARGE = { face: true, faceShape: 'square', faceRound: 0, faceSize: 480, faceRing: 0, faceShade: 0 }

test('what is behind you is the room, a blur, a room of Dulo, a wallpaper, a colour or your own picture', { timeout: 95_000 }, async (t) => {
  const { app, panel, folder, data } = await open(t, { ...PLAIN, ...LARGE, film: await filmed(true) })
  await openTarget(app, panel)
  const own = path.join(data, 'own.png')
  const paint = (id) =>
    panel.evaluate(async (id) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 400 })
      const pen = canvas.getContext('2d')
      if (id) {
        const picture = await createImageBitmap(new Blob([await window.dulo.picture(id)]))
        const side = Math.min(picture.width, picture.height)
        pen.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, 400, 400)
        return { width: 400, height: 400, bytes: new Uint8Array(pen.getImageData(0, 0, 400, 400).data.buffer).toBase64() }
      }
      for (const [colour, x] of [['#c02020', 0], ['#20a040', 200]]) {
        pen.fillStyle = colour
        pen.fillRect(x, 0, 200, 400)
      }
      return canvas.toDataURL().split(',')[1]
    }, id)
  await writeFile(own, Buffer.from(await paint(), 'base64'))
  await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ filePaths: [file] }) }, own)

  // Two places beside the head, as parts of the face. Whoever is in the middle is not in them.
  const now = { faceShape: 'square', faceSize: 480, faceX: 1, faceY: 1 }
  const LEFT = [0.03, 0.05, 0.14, 0.3]
  const RIGHT = [0.83, 0.05, 0.14, 0.3]
  const look = (picture) => {
    const { left, top, width } = faceIn(picture, now)
    const inside = ([x, y, w, h]) => [left + x * width, top + y * width, w * width, h * width]
    return { left: picture.mean(...inside(LEFT)), right: picture.mean(...inside(RIGHT)), rough: rough(picture, ...inside(LEFT)), head: picture.mean(...inside([0.44, 0.38, 0.12, 0.08])) }
  }
  const expected = async (id) => {
    const picture = asPicture(await paint(id))
    return [LEFT, RIGHT].map((part) => picture.mean(...part.map((value) => value * 400)))
  }
  const both = async (check, what) => {
    let seen
    const before = await previewed(panel, (picture) => {
      try {
        check((seen = look(picture)), `the preview of ${what}`)
        return true
      } catch {
        return false
      }
    }, what).catch((error) => assert.fail(`${error.message}: ${JSON.stringify(seen)}`))
    const { picture } = await record(app, panel, {}, folder)
    t.diagnostic(`${what}: ${JSON.stringify(look(picture), (_, value) => (typeof value === 'number' ? Math.round(value * 10) / 10 : value))}`)
    check(look(picture), `the video of ${what}`)
    assert.ok(SKIN(...look(picture).head), `${what}: you are gone, ${look(picture).head}`)
    return [look(before), look(picture)]
  }

  const [, normal] = await both((seen, what) => assert.ok(seen.rough > 4, `${what} has no stripes: ${seen.rough}`), 'the room as it is')
  await set(panel, { faceBack: ['Blur'], faceBlur: 100 })
  const [, soft] = await both((seen, what) => assert.ok(seen.rough < 1.5, `${what} still has stripes: ${seen.rough}`), 'a strong blur')
  alike(soft.left, normal.left, 'a blur keeps the colours', 40)
  await set(panel, { faceBlur: 10 })
  await both((seen, what) => assert.ok(seen.rough > 1.5 * soft.rough + 0.3 && seen.rough < 0.95 * normal.rough, `${what}: ${seen.rough}, normal ${normal.rough}, strong ${soft.rough}`), 'a light blur')
  for (const [way, name, id] of [['Room', 'White studio', 'white-studio'], ['Wallpaper', 'Blue silk', 'blue-silk']]) {
    const [left, right] = await expected(id)
    await set(panel, { faceBack: [way, name] })
    await both((seen, what) => {
      alike(seen.left, left, `${what}, left`, 34)
      alike(seen.right, right, `${what}, right`, 34)
    }, name)
  }
  await set(panel, { faceBack: ['Colour', '#1f4d3f'] })
  await both((seen, what) => [seen.left, seen.right].forEach((one) => alike(one, hex('#1f4d3f'), what)), 'a colour')
  await choose(panel, 'faceBack', ['Own picture'])
  await click(panel, (await rowOf(panel, 'faceBack', true)).getByRole('button', { name: 'Choose a picture' }))
  await both((seen, what) => {
    alike(seen.left, hex('#c02020'), `${what}, left`, 25)
    alike(seen.right, hex('#20a040'), `${what}, right`, 25)
  }, 'an own picture')
  // When only the person is in the video, too.
  await set(panel, { faceBack: ['Colour', '#1f4d3f'] })
  await click(panel, panel.locator('.above label', { hasText: 'Only me' }))
  await becomes(panel, 'kind', 'camera')
  const { picture } = await record(app, panel, {}, folder)
  assert.deepEqual([picture.width, picture.height], [640, 360])
  for (const [x, y] of [[0.02, 0.05], [0.98, 0.05], [0.9, 0.6]]) alike(picture.at(x, y), hex('#1f4d3f'), 'the video of only the person')
})

test('mirror, middle, closer, light, contrast, warmth and colour change the picture of the camera', { timeout: 95_000 }, async (t) => {
  const { app, panel, folder } = await open(t, { ...PLAIN, ...LARGE, film: await filmed(), follow: false })
  await openTarget(app, panel)
  const now = { faceShape: 'square', faceSize: 480, faceX: 1, faceY: 1 }
  /** Where the skin is in the face, from 0 to 1, and its colour and that of the shirt at fixed places, for whoever is not followed. */
  function look(picture) {
    const { left, top, width } = faceIn(picture, now)
    const skin = picture.around((r, g, b) => SKIN(r, g, b))
    const inside = (x, y, w, h) => picture.mean(left + x * width, top + y * width, w * width, h * width)
    return { x: (skin.x - left) / width, wide: skin.width / width, skin: inside(0.72, 0.36, 0.06, 0.03), shirt: inside(0.7, 0.72, 0.1, 0.06) }
  }
  const say = (what, seen) => t.diagnostic(`${what}: ${JSON.stringify(seen, (_, value) => (typeof value === 'number' ? Math.round(value * 100) / 100 : value))}`)
  const video = async (what) => {
    const seen = look((await record(app, panel, {}, folder)).picture)
    say(what, seen)
    return seen
  }
  const ready = (check, what) => previewed(panel, (picture) => check(look(picture)), what).then(look)

  // Of 640 by 360, the middle 360 are shown. The head is at 230, a quarter from the left.
  await ready(({ x }) => Math.abs(x - 0.75) < 0.05, 'you at the right, as in a mirror')
  const plain = await video('mirrored')
  near(plain.x, 0.75, 0.05)
  await set(panel, { mirror: false })
  await ready(({ x }) => Math.abs(x - 0.25) < 0.05, 'you at the left')
  near((await video('not mirrored')).x, 0.25, 0.05)
  await set(panel, { mirror: true })

  const warm = ([r, , b]) => r / b
  const pale = (colour) => Math.max(...colour) - Math.min(...colour)
  const LOOKS = [
    [{ faceLight: 100 }, (seen) => light(seen.skin) > light(plain.skin) + 20],
    [{ faceLight: -100 }, (seen) => light(seen.skin) < light(plain.skin) - 30],
    [{ faceWarmth: 100 }, (seen) => warm(seen.skin) > 1.25 * warm(plain.skin)],
    [{ faceWarmth: -100 }, (seen) => warm(seen.skin) < 0.8 * warm(plain.skin)],
    [{ faceContrast: 100 }, (seen) => light(seen.skin) - light(seen.shirt) > light(plain.skin) - light(plain.shirt) + 20],
    [{ faceContrast: -100 }, (seen) => light(seen.skin) - light(seen.shirt) < light(plain.skin) - light(plain.shirt) - 20],
    [{ faceVivid: 100 }, (seen) => pale(seen.skin) > pale(plain.skin) + 15],
    [{ faceVivid: -100 }, (seen) => pale(seen.skin) < 8 && pale(seen.shirt) < 8]
  ]
  for (const [change, check] of LOOKS) {
    await set(panel, change)
    await ready(check, JSON.stringify(change))
    await set(panel, { [Object.keys(change)[0]]: 0 })
  }
  // In the video two at a time that do not touch what is measured of the other.
  for (const [one, other] of [[0, 3], [1, 2], [4, 7], [5, 6]]) {
    const change = { ...LOOKS[one][0], ...LOOKS[other][0] }
    await set(panel, change)
    const seen = await video(JSON.stringify(change))
    for (const i of [one, other]) assert.ok(LOOKS[i][1](seen), `the video with ${JSON.stringify(LOOKS[i][0])} is not so`)
    await set(panel, Object.fromEntries(Object.keys(change).map((name) => [name, 0])))
  }

  await set(panel, { follow: true })
  await ready(({ x }) => Math.abs(x - 0.5) < 0.04, 'you in the middle')
  const middle = await video('in the middle')
  near(middle.x, 0.5, 0.05)
  await set(panel, { faceCloser: 150 })
  await ready(({ wide }) => Math.abs(wide / middle.wide - 1.5) < 0.12, 'you closer')
  near((await video('closer')).wide / middle.wide, 1.5, 0.12)
  await set(panel, { faceCloser: 250 })
  await ready(({ wide }) => wide > 1.9 * middle.wide || wide > 0.97, 'you as close as it goes')
})

// A red mark in the middle of a white window, and where the pointer is: beside it, on the white.
const MARK = '<body style="margin:0;background:white"><i style="position:fixed;left:300px;top:180px;width:40px;height:40px;background:#e00">'
const HERE = { x: 0.42, y: 0.5 }

test('the zoom, the light around the pointer and the rings do what their settings say', { timeout: 95_000 }, async (t) => {
  const { app, panel, folder } = await open(t, { ...PLAIN, ...LARGE, film: await filmed(), clicks: true, faceSize: 232, faceRing: 12, faceRingColour: '#3d63dd', faceBack: '#8c8c8c' })
  await openTarget(app, panel, { body: MARK })
  const point = (...news) => app.evaluate((_electron, news) => news.forEach((one) => fake.point(one)), news)
  const tap = () => point({ at: HERE }, { at: HERE, clicked: true })
  const closer = async (bar) => (await bar.locator('#zoom').getAttribute('aria-pressed')) === 'true'
  const isRing = (r, g, b) => apart([r, g, b], hex('#3d63dd')) < 45
  const isClick = (r, g, b) => r > 225 && g > 200 && b < 170 && g - b > 40 // a yellow ring on the white
  /** How large the mark is in the pictures of a video: [[seconds, times its own size]] */
  async function sizes(file) {
    const seen = await look(panel, file, { step: 0.05, colour: 'red' })
    return seen.map(({ time, wide }) => [time, wide / seen[0].wide])
  }
  /** How long the way closer took, from a tenth to nine tenths of it. */
  function pace(all, most) {
    const when = (part) => all.find(([, size]) => size > most ** part)[0]
    return when(0.9) - when(0.1)
  }

  await set(panel, { zoomAt: 'click', zoomBy: 300, zoomStay: 1, zoomSpeed: 'fast', halo: true, haloColour: '#2fa866', clickColour: '#ffd54a' })
  const tall = (picture) => picture.around((r, g, b) => r > 190 && g < 50 && b < 50).height / picture.height
  await previewed(panel, (now) => Math.abs(tall(now) - 0.1) < 0.008, 'all of it') // the first look takes seconds, and the sample is closer for 1.5 s only
  await click(panel, panel.getByRole('button', { name: 'Show me' }))
  await previewed(panel, (now) => tall(now) > 2.6 * 0.1, 'the zoom')
  await previewed(panel, (now) => Math.abs(tall(now) - 0.1) < 0.008, 'all of it again')
  const first = await record(app, panel, {
    ms: 500, times: [0.1, -0.3],
    async meanwhile(bar) {
      await point({ at: HERE })
      await wait(500)
      await tap()
      await until(() => closer(bar), 'one click moves closer', 3)
      const from = performance.now()
      await until(async () => !(await closer(bar)), 'it goes away again', 5)
      t.diagnostic(`stayed for ${Math.round(performance.now() - from)} ms`)
      near((performance.now() - from) / 1000, 1, 0.5)
      await wait(1400)
    }
  }, folder)
  const near1 = await sizes(first.file)
  const top = Math.max(...near1.map(([, size]) => size))
  near(top, 3, 0.15)
  near(near1.at(-1)[1], 1, 0.03)
  const begins = near1.find(([, size]) => size > 1.02)[0]
  const at3 = near1.find(([, size]) => size > 2.95)?.[0] ?? near1.find(([, size]) => size === top)[0]
  const { pictures: [lit, ringed, far] } = await film(panel, first.file, [begins - 0.25, begins + 0.05, at3])
  const under = lit.at(HERE.x, HERE.y)
  alike(under, hex('#2fa866').map((value) => 255 - 0.35 * (255 - value)), 'the light at the pointer', 16)
  assert.ok(ringed.around(isClick).n > 60, 'no ring in its colour')
  const [large, small] = [lit.around(isRing), far.around(isRing)]
  near(large.width, 0.232 * lit.height, 4)
  near(small.width / large.width, 0.6, 0.04) // not over what is shown

  await set(panel, { zoomAt: 'smart', zoomBy: 120, zoomStay: 8, zoomSpeed: 'slow', halo: false, clicks: false, faceShrink: false })
  const second = await record(app, panel, {
    ms: 400, times: [0.3, -0.2],
    async meanwhile(bar) {
      await tap()
      await wait(700)
      assert.equal(await closer(bar), false, 'one click is not enough')
      await tap()
      await until(() => closer(bar), 'the second click moves closer', 3)
      await wait(3600)
      assert.equal(await closer(bar), true, 'it did not stay')
    }
  }, folder)
  const near2 = await sizes(second.file)
  near(Math.max(...near2.map(([, size]) => size)), 1.2, 0.03)
  near(near2.at(-1)[1], 1.2, 0.03)
  const [one, other] = [pace(near1, 3), pace(near2, 1.2)]
  t.diagnostic(`closer in ${one.toFixed(2)} s when fast, in ${other.toFixed(2)} s when slow`)
  assert.ok(other > 1.7 * one, 'slow is not slower than fast')
  const [before, after] = second.pictures
  near(after.around(isRing).width, before.around(isRing).width, 3)
  for (const picture of second.pictures) assert.ok(Math.min(...picture.at(HERE.x, HERE.y)) > 245, 'a light, but it is off')
  const rings = await film(panel, second.file, [0.5, 0.6, 0.7, 0.8, 0.9, 1])
  for (const picture of rings.pictures) assert.equal(picture.around(isClick).n < 60, true, 'a ring, but they are off')

  for (const change of [{ zoomAt: 'keys' }, { zoomAt: 'click', zoom: false }]) {
    await set(panel, change)
    await record(app, panel, {
      ms: 100,
      async meanwhile(bar) {
        for (let i = 0; i < 3; i++) await tap()
        await wait(500)
        assert.equal(await closer(bar), false, `clicks move closer with ${JSON.stringify(change)}`)
        await press(app, 'Alt+Shift+Z')
        await until(() => closer(bar), 'the keys always work', 3)
      }
    }, folder)
  }
})

// A drawing, a whole screen of it: the drawing window is only there when the whole screen is recorded.
const SCREEN = { ...PLAIN, kind: 'screen', zoom: false }
/** How many points of the drawing window have ink on them. */
const inked = (paper) =>
  paper.evaluate(() => {
    const { width, height } = document.getElementById('ink')
    const { data } = document.getElementById('ink').getContext('2d').getImageData(0, 0, width, height)
    let n = 0
    for (let i = 3; i < data.length; i += 4) if (data[i]) n++
    return n
  })

test('a drawing goes away by itself after a few seconds only when Drawings fade away is on', { timeout: 95_000 }, async (t) => {
  const { app, panel } = await open(t, SCREEN)
  if (await locked(t, app)) return
  for (const fades of [false, true]) {
    await set(panel, { inkFades: fades })
    const bar = await begin(app, panel)
    await press(app, 'Alt+Shift+D')
    await until(async () => (await bar.locator('#draw').getAttribute('aria-pressed')) === 'true', 'drawing is on', 5)
    const paper = app.windows().find((page) => page.url().endsWith('draw.html'))
    await paper.mouse.move(120, 120)
    await paper.mouse.down()
    await paper.mouse.move(420, 260, { steps: 8 })
    await paper.mouse.up()
    await until(async () => (await inked(paper)) > 300, 'the line is drawn', 3)
    const from = performance.now()
    if (fades) {
      await until(async () => (await inked(paper)) === 0, 'the line fades away', 9)
      t.diagnostic(`the line went away after ${Math.round(performance.now() - from)} ms`)
      near((performance.now() - from) / 1000, 4, 0.9)
    } else {
      await wait(6000)
      assert.ok((await inked(paper)) > 300, 'the line went away by itself')
    }
    await finish(panel)
    await view(panel, 'record')
  }
})

test('a sharper camera picture has 1080 lines instead of 720, and the camera that is chosen is the one used', { timeout: 95_000 }, async (t) => {
  const { app, panel, folder } = await open(t, { ...PLAIN, kind: 'camera', stubsExtra: TWO })
  await asking(panel)
  let { picture } = await record(app, panel, { ms: 400 }, folder)
  assert.deepEqual([picture.width, picture.height], [1280, 720])
  await set(panel, { faceHd: true })
  ;({ picture } = await record(app, panel, { ms: 400 }, folder))
  assert.deepEqual([picture.width, picture.height], [1920, 1080])
  const select = (await rowOf(panel, 'faceId', true)).locator('select')
  const ids = await select.locator('option').evaluateAll((all) => all.map(({ value }) => value))
  assert.equal(ids.length, 2, `cameras: ${ids}`)
  for (const id of ids.toReversed()) {
    await select.selectOption(id)
    await becomes(panel, 'faceId', id)
    await until(async () => (await askedFor(panel, 'video'))?.got.deviceId === id, `camera ${id} is used`, 8)
    near((await askedFor(panel, 'video')).got.height, 1080, 0)
  }
})

/** Keeps what the page asks of the cameras and microphones, and what it gets. */
const asking = (panel) =>
  panel.evaluate(() => {
    const { mediaDevices } = navigator
    const ask = mediaDevices.getUserMedia.bind(mediaDevices)
    window.asked = []
    mediaDevices.getUserMedia = async (wish) => {
      const stream = await ask(wish)
      const kind = wish.audio ? 'audio' : 'video'
      window.asked.push({ kind, wish: wish[kind], got: stream.getTracks().find((track) => track.kind === kind)?.getSettings() })
      return stream
    }
  })
const askedFor = (panel, kind) => panel.evaluate((kind) => window.asked.findLast((one) => one.kind === kind), kind)

test('the whole screen is recorded in the size that is chosen', { timeout: 95_000 }, async (t) => {
  const { app, panel, folder } = await open(t, PLAIN)
  if (await locked(t, app)) return
  await click(panel, panel.locator('.above label', { hasText: 'Whole screen' }))
  await becomes(panel, 'kind', 'screen')
  const screens = await app.evaluate(({ screen }) => screen.getAllDisplays().map(({ size, scaleFactor }) => [size.width, size.height].map((side) => Math.round(side * scaleFactor))))
  const { picture: full } = await record(app, panel, { ms: 300 }, folder)
  t.diagnostic(`screens ${JSON.stringify(screens)}, video ${full.width} × ${full.height}`)
  assert.ok(screens.some(([width, height]) => Math.abs(width - Math.min(full.width, 3840)) <= 2 && Math.abs(height - full.height) <= 2), 'not as large as a screen')
  for (const lines of [720, 1080, 1440]) {
    await set(panel, { quality: String(lines) })
    const { picture } = await record(app, panel, { ms: 300 }, folder)
    const high = Math.min(lines, full.height)
    near(picture.height, high, 2)
    near(picture.width, (full.width * high) / full.height, 2)
  }
})

// A window that changes all of it in every picture: then the file shows how much data each picture may have.
const NOISE =
  '<body style="margin:0;background:#000"><canvas width="48" height="30" style="width:640px;height:400px"></canvas><script>' +
  'const pen = document.querySelector("canvas").getContext("2d"); const picture = pen.createImageData(48, 30); const all = new Uint32Array(picture.data.buffer);' +
  'const draw = () => { for (let i = 0; i < all.length; i++) all[i] = (Math.random() * 0xffffff) | 0xff000000; pen.putImageData(picture, 0, 0); requestAnimationFrame(draw) }; draw()</script>'

test('the frame rate decides how many pictures a second there are, the quality how much data each may have', { timeout: 95_000 }, async (t) => {
  const { app, panel, folder } = await open(t, PLAIN)
  await openTarget(app, panel, { body: NOISE })
  const rate = {}
  for (const [fps, detail] of [[30, 'normal'], [60, 'normal'], [30, 'small'], [30, 'best']]) {
    await set(panel, { fps, detail })
    const video = await record(app, panel, { ms: 2500 }, folder)
    rate[`${fps} ${detail}`] = { pictures: video.count / video.seconds, bytes: video.size / video.seconds }
  }
  t.diagnostic(JSON.stringify(rate, (_, value) => (typeof value === 'number' ? Math.round(value) : value)))
  near(rate['30 normal'].pictures, 30, 4)
  assert.ok(rate['60 normal'].pictures > 40, `60 fps gives ${rate['60 normal'].pictures} pictures a second`)
  assert.ok(rate['30 small'].bytes < 0.85 * rate['30 normal'].bytes, 'Low is not smaller than Normal')
  assert.ok(rate['30 best'].bytes > 1.2 * rate['30 normal'].bytes, 'High is not larger than Normal')
})

/** Clicks Record and waits until the clock runs, without cutting the countdown short. */
async function counted(app, panel) {
  const from = performance.now()
  let [bar, seconds] = []
  await panel.locator('.record').click()
  await until(async () => {
    const page = countdownOf(app)
    if (page) seconds ??= Number(new URL(page.url()).searchParams.get('seconds'))
    bar = await child(panel, 'bar', 0.01).catch(() => undefined)
    return bar?.locator('#time', { hasText: /^0:0\d$/ }).isVisible().catch(() => false)
  }, 'the recording starts', 25)
  return { bar, seconds, took: (performance.now() - from) / 1000 }
}
const viewOf = (panel) => panel.evaluate(() => document.body.dataset.view)

test('the countdown, the sound at the start and the end, and what Dulo shows when a video is done', { timeout: 95_000 }, async (t) => {
  const { app, panel, folder } = await open(t, PLAIN)
  await openTarget(app, panel)
  await panel.evaluate(() => {
    window.tones = []
    const { start } = OscillatorNode.prototype
    OscillatorNode.prototype.start = function (...when) {
      window.tones.push(this.frequency.value)
      return start.apply(this, when)
    }
  })
  const tones = () => panel.evaluate(() => window.tones.splice(0))
  const quiet = await counted(app, panel)
  t.diagnostic(`without a countdown the clock ran after ${quiet.took.toFixed(1)} s`)
  assert.equal(quiet.seconds, undefined, 'a countdown, but it is off')
  assert.ok(quiet.took < 2.5)
  await finish(panel) // and the video is shown
  assert.deepEqual(await tones(), [])
  await view(panel, 'record')

  await set(panel, { countdown: 3, chime: true })
  const three = await counted(app, panel)
  t.diagnostic(`with 3 s the clock ran after ${three.took.toFixed(1)} s`)
  assert.equal(three.seconds, 3)
  assert.ok(three.took > 2.8, `the countdown took only ${three.took} s`)
  await finish(panel)
  assert.deepEqual(await tones(), [660, 440])
  await view(panel, 'record')

  await set(panel, { chime: false })
  for (const seconds of [5, 10]) {
    await set(panel, { countdown: seconds })
    await panel.locator('.record').click()
    await until(() => countdownOf(app), 'the countdown', 15)
    assert.equal(new URL(countdownOf(app).url()).searchParams.get('seconds'), String(seconds))
    await started(app, panel) // a click on it cuts it short
    await finish(panel)
    await view(panel, 'record')
  }
  assert.deepEqual(await tones(), [])

  await set(panel, { countdown: 0, after: 'stay' })
  const { bar } = await counted(app, panel)
  await bar.locator('#stop').click()
  await says(panel, 'Your video is saved.')
  assert.equal(await viewOf(panel), 'record')
  assert.equal((await videoIn(folder)).endsWith('.mp4'), true)
})

test('a recording stops by itself after the time that is chosen, and never when that is chosen', { timeout: 95_000 }, async (t) => {
  const { app, panel, folder } = await open(t, PLAIN)
  await openTarget(app, panel)
  // Minutes in a moment: the clock of the page jumps ahead.
  await panel.evaluate(() => {
    const real = performance.now.bind(performance)
    let ahead = 0
    performance.now = () => real() + ahead
    window.leap = (ms) => (ahead += ms)
  })
  const leap = (ms) => panel.evaluate((ms) => window.leap(ms), ms)
  await set(panel, { stopAfter: 5 })
  let bar = await begin(app, panel)
  await leap(297_000)
  await until(() => bar.locator('#time', { hasText: /^4:5\d$/ }).isVisible(), 'the clock says almost 5 minutes', 5)
  await wait(500)
  assert.equal(await viewOf(panel), 'record', 'stopped before its time')
  await leap(4000)
  await saved(panel)
  const { seconds } = await film(panel, await videoIn(folder))
  t.diagnostic(`the video is ${seconds.toFixed(1)} s long`)
  assert.ok(seconds > 299 && seconds < 305, `${seconds} s`)
  await view(panel, 'record')

  await set(panel, { stopAfter: 0 })
  bar = await begin(app, panel)
  await leap(3_601_000)
  await wait(1500)
  assert.ok(await bar.locator('#stop').isVisible(), 'stopped by itself, but Never was chosen')
  await finish(panel)
})

// The microphone: a quiet low hum and a quiet high whistle at once, for --use-file-for-fake-audio-capture, which plays it again and again.
const LOW = 60
const HIGH = 3400
async function hum() {
  const [rate, seconds] = [48_000, 4]
  const wav = Buffer.alloc(44 + rate * seconds * 2)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  for (const [value, at, bytes] of [[16, 16, 4], [1, 20, 2], [1, 22, 2], [rate, 24, 4], [rate * 2, 28, 4], [2, 32, 2], [16, 34, 2]]) wav.writeUIntLE(value, at, bytes)
  wav.write('data', 36)
  wav.writeUInt32LE(rate * seconds * 2, 40)
  for (let i = 0; i < rate * seconds; i++) {
    const t = i / rate
    wav.writeInt16LE(Math.round(32_767 * 0.06 * (Math.sin(2 * Math.PI * LOW * t) + Math.sin(2 * Math.PI * HIGH * t))), 44 + i * 2)
  }
  const file = path.join(await folderFor('sound'), 'hum.wav')
  await writeFile(file, wav)
  return file
}

/** The sound of a video after its first part: how loud, and how strong the low and the high pitch are. Undefined without sound. */
async function heard(panel, file, from = 0.5) {
  const bytes = (await readFile(file)).toString('base64')
  return panel.evaluate(async ([bytes, from, pitches]) => {
    const { Input, BufferSource, MP4, AudioSampleSink } = await import('../node_modules/mediabunny/dist/bundles/mediabunny.min.mjs')
    const input = new Input({ source: new BufferSource(Uint8Array.fromBase64(bytes)), formats: [MP4] })
    const track = await input.getPrimaryAudioTrack()
    if (!track) return input.dispose()
    const parts = []
    let rate = 48_000
    for await (const sample of new AudioSampleSink(track).samples(from)) {
      rate = sample.sampleRate
      const data = new Float32Array(sample.numberOfFrames)
      sample.copyTo(data, { planeIndex: 0, format: 'f32-planar' })
      sample.close()
      parts.push(data)
    }
    input.dispose()
    const all = new Float32Array(parts.reduce((sum, one) => sum + one.length, 0))
    parts.reduce((at, one) => (all.set(one, at), at + one.length), 0)
    const some = all.subarray(0, Math.max(0, all.length - rate * 0.15)) // without the very end
    // Goertzel: the strength of one pitch, as the height of its wave
    const strength = (hertz) => {
      const k = 2 * Math.cos((2 * Math.PI * hertz) / rate)
      let [a, b] = [0, 0]
      for (const value of some) [a, b] = [value + k * a - b, a]
      return (2 * Math.sqrt(Math.max(0, a * a + b * b - k * a * b))) / some.length
    }
    const rms = Math.sqrt(some.reduce((sum, value) => sum + value * value, 0) / some.length)
    return { rms, low: strength(pitches[0]), high: strength(pitches[1]), seconds: some.length / rate }
  }, [bytes, from, [LOW, HIGH]])
}
const round = (_, value) => (typeof value === 'number' ? Math.round(value * 1000) / 1000 : value)

test('the microphone is as loud as chosen, with less noise, an even and a clearer voice when asked, and the one that is chosen', { timeout: 95_000 }, async (t) => {
  const { app, panel, folder } = await open(t, { ...PLAIN, mic: true, micAuto: false, noise: false, voice: await hum() })
  await openTarget(app, panel)
  await asking(panel)
  const listen = async (what) => {
    const sound = await heard(panel, (await record(app, panel, { ms: 1600 }, folder)).file)
    t.diagnostic(`${what}: ${JSON.stringify(sound, round)}`)
    return sound
  }
  const plain = await listen('as it is')
  assert.ok(plain.rms > 0.03 && plain.low > 0.03 && plain.high > 0.03, 'the microphone is not heard')
  for (const [level, times, margin] of [[50, 0.5, 0.1], [200, 2, 0.35], [0, 0, 0.03]]) {
    await set(panel, { micLevel: level })
    near((await listen(`loudness ${level} %`)).rms / plain.rms, times, margin)
  }
  await set(panel, { micLevel: 100, voice: true })
  const clear = await listen('a clearer voice')
  const tilt = (sound) => sound.high / sound.low
  assert.ok(tilt(clear) > 2 * tilt(plain), `the high pitch is not stronger against the low one: ${tilt(clear)}, before ${tilt(plain)}`)
  await set(panel, { voice: false, noise: true })
  const calm = await listen('less noise')
  assert.equal((await askedFor(panel, 'audio')).got.noiseSuppression, true)
  assert.ok(calm.rms < 0.7 * plain.rms, 'a steady hum is noise, but it is not less')
  await set(panel, { noise: false, micAuto: true })
  await listen('an even voice')
  assert.deepEqual([(await askedFor(panel, 'audio')).got.autoGainControl, (await askedFor(panel, 'audio')).got.noiseSuppression], [true, false])

  const select = (await rowOf(panel, 'micId', true)).locator('select')
  const ids = await select.locator('option').evaluateAll((all) => all.map(({ value }) => value))
  assert.ok(ids.length > 1 && ids[0] === '', `microphones: ${ids}`)
  await select.selectOption(ids.at(-1))
  await becomes(panel, 'micId', ids.at(-1))
  await record(app, panel, { ms: 300 }, folder)
  assert.deepEqual((await askedFor(panel, 'audio')).wish.deviceId, { exact: ids.at(-1) })
  await set(panel, { mic: false })
  assert.equal((await record(app, panel, { ms: 300 }, folder)).sound, false, 'sound, but the microphone and the computer sound are off')
})

test('the computer sound is in the video as loud as chosen, and not at all when it is off', { timeout: 95_000 }, async (t) => {
  const { app, panel, folder } = await open(t, { ...PLAIN, sound: true })
  await openTarget(app, panel)
  // Not the real sound of this computer: a quiet whistle in its place.
  await panel.evaluate(() => {
    const { mediaDevices } = navigator
    const capture = mediaDevices.getDisplayMedia.bind(mediaDevices)
    mediaDevices.getDisplayMedia = async (wish) => {
      const stream = await capture({ ...wish, audio: false })
      if (!wish.audio) return stream
      const audio = new AudioContext()
      const whistle = new OscillatorNode(audio, { frequency: 3400 })
      const out = audio.createMediaStreamDestination()
      whistle.connect(new GainNode(audio, { gain: 0.1 })).connect(out)
      whistle.start()
      stream.addTrack(out.stream.getAudioTracks()[0])
      return stream
    }
  })
  const listen = async (what) => {
    const sound = await heard(panel, (await record(app, panel, { ms: 1400 }, folder)).file, 0.4)
    t.diagnostic(`${what}: ${JSON.stringify(sound, round)}`)
    return sound
  }
  const plain = await listen('as it is')
  near(plain.high, 0.1, 0.03)
  for (const [level, times, margin] of [[50, 0.5, 0.1], [150, 1.5, 0.2]]) {
    await set(panel, { soundLevel: level })
    near((await listen(`loudness ${level} %`)).high / plain.high, times, margin)
  }
  await set(panel, { sound: false })
  assert.equal((await record(app, panel, { ms: 300 }, folder)).sound, false, 'sound, but the computer sound is off')
})

// The looks that come with Dulo, as kit.js has them: what a person gets with one click.
const FACE = { faceShape: 'circle', faceRound: 22, faceSize: 232, faceX: 1, faceY: 1, faceRing: 4, faceRingColour: '#ffffff', faceShade: 50 }
const LOOKS = {
  Plain: { ...FACE, back: 'none', ratio: 'screen' },
  Silk: { ...FACE, back: 'blue-silk', padding: 7, corners: 16, shade: 60, ratio: '16:9' },
  Night: { ...FACE, back: 'graphite', padding: 5, corners: 20, shade: 80, ratio: '16:9', faceShape: 'square', faceRound: 26, faceRing: 0 },
  Lake: { ...FACE, back: 'lake-sunset', padding: 9, corners: 14, shade: 60, ratio: '16:9', faceShape: 'wide', faceRound: 14, faceRing: 0, faceX: 0 },
  Paper: { ...FACE, back: 'white-silk', padding: 8, corners: 12, shade: 35, ratio: '4:3', faceShape: 'tall', faceRound: 16, faceRing: 0 },
  Phone: { ...FACE, back: 'dusk', padding: 5, corners: 18, shade: 60, ratio: '9:16', faceSize: 420, faceX: 0.5 }
}
const RATIOS = { screen: 1.6, '16:9': 16 / 9, '4:3': 4 / 3, '9:16': 9 / 16 }
/** The tiles of the looks, beside the preview. */
async function looksOf(panel) {
  await rowOf(panel, 'ratio', true) // opens the tab Screen
  return panel.locator('[data-in="record"] aside [role=tabpanel]:not([hidden]) .group[aria-label="Looks"]')
}
const tileOf = (looks, name) => looks.locator('label', { has: looks.page().getByRole('radio', { name, exact: true }) })
const isSo = (panel, wanted, what) =>
  until(async () => {
    const now = await settingsOf(panel)
    return Object.entries(wanted).every(([key, value]) => JSON.stringify(now[key]) === JSON.stringify(value))
  }, what, 5)

test('six looks come with Dulo, and own ones are kept, named, used again and removed', { timeout: 95_000 }, async (t) => {
  const { app, panel } = await open(t, PLAIN)
  await openTarget(app, panel)
  const looks = await looksOf(panel)
  assert.deepEqual(await looks.getByRole('radio').evaluateAll((all) => all.map((one) => one.ariaLabel)), Object.keys(LOOKS))
  for (const [name, wanted] of Object.entries(LOOKS)) {
    await click(panel, tileOf(looks, name).locator(':scope > span'))
    await isSo(panel, wanted, `the look ${name}`)
    assert.ok(await looks.getByRole('radio', { name, exact: true }).isChecked(), `${name} is not marked`)
    const picture = await previewed(panel, (now) => Math.abs(now.width / now.height - RATIOS[wanted.ratio]) < 0.01, `the shape of ${name}`)
    if (wanted.back !== 'none') assert.ok(!BLUE(...picture.at(0.01, 0.01)), `${name} has no background`)
  }

  await click(panel, tileOf(looks, 'Night').locator(':scope > span'))
  await set(panel, { padding: 12 })
  assert.equal(await looks.locator('input[type=radio]:checked').count(), 0, 'a look is marked, but it was changed')
  await click(panel, looks.getByRole('button', { name: 'Keep this one' }))
  const mine = { ...LOOKS.Night, padding: 12 }
  await until(async () => (await settingsOf(panel)).looks.length === 1, 'the look is kept', 5)
  const [kept] = (await settingsOf(panel)).looks
  assert.equal(kept.name, 'My look 1')
  assert.deepEqual(Object.keys(kept.set).sort(), [...LOOK].sort())
  for (const [key, value] of Object.entries(mine)) assert.equal(kept.set[key], value, key)
  await panel.keyboard.type('Studio') // its name is chosen, ready to be written over
  await panel.keyboard.press('Enter')
  await until(async () => (await settingsOf(panel)).looks[0]?.name === 'Studio', 'the look has its name', 5)

  await click(panel, tileOf(looks, 'Plain').locator(':scope > span'))
  await isSo(panel, LOOKS.Plain, 'Plain again')
  await click(panel, tileOf(looks, 'Studio').locator(':scope > span'))
  await isSo(panel, mine, 'the own look again')
  await click(panel, looks.getByRole('button', { name: 'Remove this look' }))
  await until(async () => (await settingsOf(panel)).looks.length === 0, 'the look is gone', 5)
  assert.equal((await settingsOf(panel)).padding, 12, 'removing a look changed the video')

  // Two that are the same: the one that was kept or clicked at last is marked.
  const marked = () => looks.locator('input[type=radio]:checked').evaluateAll((all) => all.map((one) => one.ariaLabel))
  await click(panel, tileOf(looks, 'Plain').locator(':scope > span'))
  await isSo(panel, LOOKS.Plain, 'Plain once more')
  await click(panel, looks.getByRole('button', { name: 'Keep this one' }))
  assert.deepEqual(await marked(), ['My look 1'])
  await click(panel, tileOf(looks, 'Plain').locator(':scope > span'))
  assert.deepEqual(await marked(), ['Plain'])
})

test('Reset settings brings back the first values but keeps the looks, the keys and the folder, and Undo brings back what was', { timeout: 95_000 }, async (t) => {
  const changed = {
    back: '#1c1c1c', padding: 20, faceShape: 'tall', zoomBy: 250, countdown: 10, look: 'light', hours: 1, micLevel: 150, closeTo: 'tray',
    looks: [{ name: 'Mine', set: { padding: 3 } }], keyPause: 'Control+Alt+P'
  }
  const { panel } = await open(t, { ...PLAIN, ...changed })
  const before = await settingsOf(panel)
  await rowOf(panel, 'login') // the section General
  const reset = panel.getByRole('button', { name: 'Reset settings…' })
  const dialog = panel.locator('dialog[open]')
  await click(panel, reset)
  await click(panel, dialog.getByRole('button', { name: 'Cancel', exact: true }))
  await wait(400)
  assert.deepEqual(await settingsOf(panel), before, 'Cancel changed something')

  await click(panel, reset)
  await click(panel, dialog.getByRole('button', { name: 'Reset settings', exact: true }))
  const KEEP = ['welcome', 'encoder', 'chipFailed', 'looks']
  const firsts = Object.fromEntries(Object.entries(SETTINGS).filter(([key]) => !KEEP.includes(key)).map(([key, { first }]) => [key, first]))
  await isSo(panel, firsts, 'all are as they were at first')
  const now = await settingsOf(panel)
  for (const key of ['looks', 'keyPause', 'folder', 'welcome']) assert.deepEqual(now[key], before[key], `${key} did not stay`)
  await says(panel, 'All settings are as they were at first.')
  await click(panel, button(panel, 'Undo'))
  await isSo(panel, before, 'all are as they were before')

  // One group alone, beside the preview.
  const background = panel.locator('[data-in="record"] aside .group[aria-label="Background"]')
  await rowOf(panel, 'padding', true)
  await click(panel, background.getByRole('button', { name: 'Back to the first values' }))
  await isSo(panel, { back: 'none', padding: 8, corners: 14, shade: 50, faceShape: 'tall', zoomBy: 250 }, 'only the background is as at first')
  assert.equal(await background.getByRole('button', { name: 'Back to the first values' }).isVisible(), false, 'the button stays, but nothing is to reset')
})

test('the search in Settings finds every setting and every shortcut by its name, and says when nothing has the words', { timeout: 95_000 }, async (t) => {
  const { panel } = await open(t, { ...PLAIN, back: '#1c1c1c', faceShape: 'square', faceBack: 'blur', halo: true, clicks: true, showKeys: true, showNotes: true })
  await view(panel, 'settings')
  const field = panel.getByRole('searchbox', { name: 'Search settings' })
  await panel.keyboard.press(process.platform === 'darwin' || process.env.DULO_AS === 'mac' ? 'Meta+F' : 'Control+F')
  assert.ok(await field.evaluate((one) => one === document.activeElement), 'Ctrl+F does not go to the search')
  await field.fill('e') // which makes all sections
  const page = panel.locator('[data-in="settings"]')
  const named = await page.locator('.row[data-key]').evaluateAll((rows) =>
    rows.map((row) => [row.dataset.key, row.querySelector('.name')?.firstChild?.textContent.trim()]).filter(([key, name]) => key && name))
  const wanted = [...Object.keys(PLACES).filter((key) => !['head', 'place'].includes(PLACES[key][1]) || key === 'faceX'), ...Object.keys(KEYS)]
  assert.deepEqual(wanted.filter((key) => !named.some(([one]) => one === key)), [], 'settings without a row on the page Settings')
  for (const [key, name] of named) {
    await field.fill(name.toUpperCase()) // in any case
    const row = page.locator(`.row[data-key="${key}"]`).first()
    assert.ok(await row.isVisible(), `${key} is not found as “${name}”`)
    const shown = await page.locator('.row:not(.miss)').evaluateAll((rows) => rows.filter((row) => row.checkVisibility()).length)
    assert.ok(shown < 12, `“${name}” shows ${shown} rows`)
  }
  for (const [words, group] of [['microphone', 'Microphone'], ['computer sound', 'Computer sound'], ['zoom', 'Zoom'], ['webcam', 'Camera']]) {
    await field.fill(words)
    assert.ok(await page.locator(`.group[aria-label="${group}"] .head`).first().isVisible(), `the switch of ${group} is not found`)
  }
  await field.fill('zzzz')
  await page.getByText('No setting has “zzzz” in it.', { exact: true }).waitFor()
  await panel.keyboard.press('Escape')
  assert.equal(await field.inputValue(), '')
  assert.ok(await page.getByRole('tab', { name: 'General', exact: true }).evaluate((tab) => tab.ariaSelected === 'true'))

  // Settings that are away just now are found as well, with what brings them back.
  for (const [key, value, words, name] of [['back', ['None'], 'padding', 'Space around'], ['halo', false, 'highlight colour', 'Colour of the light']]) {
    await field.fill('')
    await choose(panel, key, value, false)
    await field.fill(words)
    await page.locator('.later', { hasText: name }).waitFor()
    assert.ok(await page.locator(`.row[data-key="${key}"]`).isVisible(), `${words} does not lead to ${key}`)
  }
  await field.fill('padding')
  assert.equal(await page.locator('.later').textContent(), 'Space around Choose a background first.')
  await click(panel, labelled(page.locator('.row[data-key="back"]'), 'Colour'))
  await page.locator('.row[data-key="padding"]').waitFor()
  assert.deepEqual([await page.locator('.later').count(), await page.locator('.row[data-key="back"]').isVisible()], [0, true])
})

test('Appearance, starting with the computer, and closing the window do what they say', { timeout: 95_000 }, async (t) => {
  const { app, panel } = await open(t, PLAIN)
  await panel.emulateMedia({ colorScheme: null }) // Playwright forces prefers-color-scheme: light otherwise
  // Dulo as it is installed, but nothing reaches the start of this computer.
  await app.evaluate(({ app }) => {
    let starts = false
    fake.login = []
    app.getLoginItemSettings = () => ({ openAtLogin: starts })
    app.setLoginItemSettings = (wish) => {
      fake.login.push(wish)
      starts = wish.openAtLogin
    }
    Object.defineProperty(app, 'isPackaged', { get: () => true, configurable: true })
  })
  const theme = async () => ({
    ...(await app.evaluate(({ nativeTheme }) => ({ source: nativeTheme.themeSource, system: nativeTheme.shouldUseDarkColors }))),
    ...(await panel.evaluate(() => ({
      dark: matchMedia('(prefers-color-scheme: dark)').matches,
      ground: getComputedStyle(document.body).backgroundColor,
      glass: document.documentElement.dataset.glass
    })))
  })
  for (const look of ['light', 'dark', 'system']) {
    await choose(panel, 'look', look, false)
    await becomes(panel, 'look', look)
    let now
    await until(async () => {
      now = await theme()
      const dark = look === 'system' ? now.system : look === 'dark'
      return now.source === look && now.dark === dark && now.ground === (dark ? 'rgb(10, 11, 14)' : 'rgb(236, 240, 247)')
    }, `the window is ${look}`, 5).catch((error) => assert.fail(`${error.message}: ${JSON.stringify(now)}`))
  }

  await choose(panel, 'look', 'dark', false)
  await becomes(panel, 'look', 'dark')
  const GLASS_GROUNDS = {
    aurora: 'rgb(7, 9, 18)',
    spatial: 'rgb(11, 16, 27)',
    daylight: 'rgb(227, 235, 246)',
    black: 'rgb(10, 11, 14)'
  }
  for (const [glass, expected] of Object.entries(GLASS_GROUNDS)) {
    await choose(panel, 'glass', glass, false)
    await becomes(panel, 'glass', glass)
    let now
    await until(async () => {
      now = await theme()
      return now.glass === glass && now.ground === expected
    }, `the glass background is ${glass}`, 5).catch((error) => assert.fail(`${error.message}: ${JSON.stringify(now)}`))
    // Daylight is always light. It says so, offers no look that does nothing, and another glass gives back what was chosen.
    const row = await rowOf(panel, 'look')
    const always = glass === 'daylight'
    assert.equal(await panel.getByText('Daylight is always light. Choose another glass for a dark window.', { exact: true }).isVisible(), always)
    assert.equal(await row.locator('input:disabled').count(), always ? 3 : 0, `the looks with ${glass}`)
    assert.equal(await row.locator('input:checked').inputValue(), always ? 'light' : 'dark')
    assert.equal((await settingsOf(panel)).look, 'dark')
  }

  for (const on of [true, false]) {
    await choose(panel, 'login', on, false)
    await becomes(panel, 'login', on)
    await until(() => app.evaluate(() => fake.login.length), 'the system is told', 5)
    assert.deepEqual(await app.evaluate(() => fake.login.splice(0)), [process.platform === 'darwin' || process.env.DULO_AS === 'mac' ? { openAtLogin: on } : { args: ['--sweep'], openAtLogin: on }])
  }

  const close = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().endsWith('panel.html')).close())
  const shown = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().endsWith('panel.html')).isVisible())
  await choose(panel, 'closeTo', 'tray', false)
  await becomes(panel, 'closeTo', 'tray')
  await close()
  await until(async () => !(await shown()), 'the window goes away', 5)
  assert.deepEqual(await app.evaluate(() => fake.trays.filter((tray) => !tray.destroyed).map((tray) => tray.menu)), [['Open Dulo', 'Record', 'Quit']])
  await app.evaluate(() => fake.trays.at(-1).items.find(({ label }) => label === 'Open Dulo').click())
  await until(shown, 'the window is back', 5)
  await choose(panel, 'closeTo', 'quit', false)
  await becomes(panel, 'closeTo', 'quit')
  const gone = app.waitForEvent('close', { timeout: 15_000 })
  await close()
  await gone
})

test('a link closes after the time chosen and is made by itself when asked, and a video goes ahead only when asked', { timeout: 95_000 }, async (t) => {
  const google = await fakeGoogle()
  t.after(() => google.close())
  const { app, panel, folder } = await open(t, { ...PLAIN, google })
  await openTarget(app, panel)
  assert.ok((await panel.evaluate(() => window.dulo.connect())).ok)
  await panel.getByRole('button', { name: /^Your account/ }).waitFor()
  const videos = () => [...google.files.values()].filter((file) => file.mimeType !== FOLDER)
  const copied = () => app.evaluate(() => fake.copied)

  await record(app, panel, { ms: 300 }, folder)
  await wait(1500)
  assert.deepEqual([videos().length, await copied()], [0, []], 'a video left the computer, but nobody asked for it')

  await choose(panel, 'preupload', true, false)
  await becomes(panel, 'preupload', true)
  await view(panel, 'record')
  await begin(app, panel)
  await finish(panel)
  await until(() => videos().length === 1, 'the video goes ahead', 20)
  assert.deepEqual(videos()[0].permissions, [], 'the copy ahead is open to others')
  await view(panel, 'record')
  await until(() => videos().length === 0, 'the copy nobody made a link for is taken back', 10)

  await choose(panel, 'preupload', false, false)
  await choose(panel, 'autoLink', true, false)
  for (const [hours, words] of [[1, '1 hour'], [168, '7 days']]) {
    await choose(panel, 'hours', hours, false)
    await becomes(panel, 'hours', hours)
    assert.equal(wordsOf('hours', hours), words)
    await view(panel, 'record')
    const from = Date.now() / 1000
    await begin(app, panel)
    await finish(panel)
    await until(async () => (await copied()).length === (hours === 1 ? 1 : 2), 'the link is made and copied', 20)
    const [, end, made] = (await copied()).at(-1).match(/\.([0-9a-z]+)\.([0-9a-z]+)$/).map((part) => parseInt(part, 36))
    assert.ok(made >= Math.floor(from) - 1, 'the link is older than the video')
    near(end - made, hours * 3600, 2)
    await until(() => videos().filter((file) => file.permissions?.length).length === (hours === 1 ? 1 : 2), 'the video is open to whoever has the link', 10)
    await view(panel, 'record')
  }
})

// Keys that no other app of this computer has: they never reach the system, see STUBS in fake-camera.js.
const NEW_KEYS = {
  keys: 'Control+Alt+R', keyPause: 'Control+Alt+P', keyZoom: 'Control+Alt+Z', keyBig: 'Control+Alt+B', keyMute: 'Control+Alt+M', keyHide: 'Control+Alt+H', keyDraw: 'Control+Alt+D'
}

test('the seven shortcuts are changed on the page Shortcuts, and while recording the new keys do their work', { timeout: 95_000 }, async (t) => {
  const { app, panel } = await open(t, { ...SCREEN, zoom: true, face: true, mic: true })
  if (await locked(t, app)) return
  await rowOf(panel, 'login')
  await click(panel, panel.locator('[data-in="settings"]').getByRole('tab', { name: 'Shortcuts', exact: true }))
  const rowFor = (name) => panel.locator(`[data-in="settings"] .row[data-key="${name}"]`)
  for (const [name, keys] of Object.entries(NEW_KEYS)) {
    const set = rowFor(name).locator('.set')
    await click(panel, set)
    await until(async () => (await set.getAttribute('aria-pressed')) === 'true', `${name} waits for keys`, 3)
    await panel.keyboard.press(keys)
    await becomes(panel, name, keys)
    const spoken = (process.env.DULO_AS === 'mac' ? keys.replace('Alt', 'Option') : keys.replace('Control', 'Ctrl')).replaceAll('+', ' ')
    assert.ok((await set.getAttribute('aria-label')).endsWith(`${spoken}. Change`), await set.getAttribute('aria-label'))
  }
  // Keys that Dulo uses already, and keys without Ctrl or Alt, are not taken. Escape leaves the old ones.
  const zoom = rowFor('keyZoom')
  await click(panel, zoom.locator('.set'))
  await panel.keyboard.press(NEW_KEYS.keyPause)
  await zoom.getByText('Dulo already uses these keys. Try others.', { exact: true }).waitFor()
  await panel.keyboard.press('Shift+K')
  await panel.keyboard.press('Escape')
  await until(async () => (await zoom.locator('.set').getAttribute('aria-pressed')) === 'false', 'it does not wait any more', 3)
  assert.equal((await settingsOf(panel)).keyZoom, NEW_KEYS.keyZoom)
  const starts = (keys, what) => until(async () => JSON.stringify(await taken(app)) === JSON.stringify(keys), what, 3)
  await starts([NEW_KEYS.keys], 'only the keys for Start and stop are taken while Dulo waits')

  // While somebody chooses, the keys for Start do not record, also after some were refused. However it ends, they work again.
  for (const [how, leave] of Object.entries({
    Escape: () => panel.keyboard.press('Escape'),
    'a click elsewhere': () => click(panel, panel.getByRole('searchbox', { name: 'Search settings' })),
    'another page': () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((one) => one.getTitle() === 'Dulo').webContents.send('open', 'videos')),
    'the window losing the keyboard': () => panel.evaluate(() => document.activeElement.blur())
  })) {
    if (!(await zoom.isVisible())) await view(panel, 'settings')
    await click(panel, zoom.locator('.set'))
    await starts([], 'the keys for Start are free')
    await panel.keyboard.press(NEW_KEYS.keys)
    await zoom.getByText('Dulo already uses these keys. Try others.', { exact: true }).waitFor()
    await starts([], 'they stay free after a refusal')
    await leave()
    await starts([NEW_KEYS.keys], `${how} gives them back`)
  }
  await view(panel, 'settings')

  await press(app, NEW_KEYS.keys)
  const bar = await started(app, panel)
  assert.deepEqual(await taken(app), Object.values(NEW_KEYS).sort(), 'not the new keys, or not all')
  await press(app, NEW_KEYS.keyPause)
  await until(() => bar.locator('.controls.paused').count(), 'paused', 3)
  await press(app, NEW_KEYS.keyPause)
  await until(async () => !(await bar.locator('.controls.paused').count()), 'going on', 3)
  for (const [name, id] of [['keyZoom', 'zoom'], ['keyBig', 'big'], ['keyMute', 'voice'], ['keyHide', 'hide'], ['keyDraw', 'draw']]) {
    await press(app, NEW_KEYS[name])
    await until(async () => (await bar.locator(`#${id}`).getAttribute('aria-pressed')) === 'true', `${name} does its work`, 3)
  }
  await press(app, NEW_KEYS.keyDraw)
  await press(app, NEW_KEYS.keys)
  await saved(panel)
  assert.deepEqual(await taken(app), [NEW_KEYS.keys])

  await view(panel, 'settings')
  await click(panel, panel.locator('[data-in="settings"]').getByRole('button', { name: 'Reset all' }))
  await isSo(panel, KEYS, 'the first keys are back')
  assert.deepEqual(await taken(app), [KEYS.keys])
})

test('Reset all brings the shortcuts back together, also when two have the keys of each other', { timeout: 95_000 }, async (t) => {
  const { app, panel } = await open(t, { ...PLAIN, keyPause: KEYS.keyZoom, keyZoom: KEYS.keyPause, keys: 'Control+Alt+R' })
  await rowOf(panel, 'login')
  await click(panel, panel.locator('[data-in="settings"]').getByRole('tab', { name: 'Shortcuts', exact: true }))
  const all = panel.getByRole('button', { name: 'Reset all' })
  await click(panel, all)
  await isSo(panel, KEYS, 'the first keys are back')
  await all.waitFor({ state: 'hidden' })
  assert.equal(await panel.locator('[data-part="shortcuts"] .error:not(:empty)').count(), 0)
  assert.deepEqual(await taken(app), [KEYS.keys])
})

test('on a Mac, refused keys and a permission that an update has broken are explained', { timeout: 95_000 }, async (t) => {
  const { panel } = await open(t, {
    ...PLAIN, as: 'mac', welcome: 'screen',
    stubsExtra: "globalShortcut.register = () => false\nelectron.systemPreferences.getMediaAccessStatus = () => 'denied'\n"
  })
  await panel.getByText('Remove it from the list with the minus button, then add it again.').waitFor()
  await click(panel, panel.locator('[data-step="screen"]').getByRole('button', { name: 'Not now' }))
  await view(panel, 'settings')
  await click(panel, panel.locator('[data-in="settings"]').getByRole('tab', { name: 'Shortcuts', exact: true }))
  const row = panel.locator('[data-in="settings"] .row[data-key="keys"]')
  const words = 'macOS or another app does not allow these keys. Choose others, with Command or Control.'
  await row.getByText(words, { exact: true }).waitFor()
  await click(panel, row.locator('.set'))
  await panel.keyboard.press('Alt+Shift+K')
  await row.getByText(words, { exact: true }).waitFor()
})

test('with the camera off its settings say so, and in the first start the level of the microphone is to be seen', { timeout: 95_000 }, async (t) => {
  const { panel } = await open(t, { ...PLAIN, kind: 'screen', mic: true, welcome: 'inputs' })
  const { width, height } = await panel.locator('[data-step="inputs"] .meter').evaluate((one) => one.getBoundingClientRect())
  assert.ok(width > 200 && height > 4, `the level bar is ${width} x ${height}`)
  await click(panel, panel.locator('[data-step="inputs"] footer').getByRole('button', { name: 'Start' }))
  await panel.keyboard.press('Escape') // the guide

  const off = panel.locator('[data-in="record"] aside').getByText('Your camera is off. Switch it on to change these.', { exact: true })
  await rowOf(panel, 'face', true)
  assert.deepEqual([await off.count(), await panel.locator('[data-in="record"] aside .row[data-key="faceSize"] input:disabled').count()], [2, 2])
  await choose(panel, 'face', true)
  await off.first().waitFor({ state: 'hidden' })
  assert.equal(await panel.locator('[data-in="record"] aside .row[data-key="faceSize"] input:disabled').count(), 0)
})

test('Dulo says truly what leaves the computer, and offers the early upload only where it does something', { timeout: 95_000 }, async (t) => {
  const { app, panel } = await open(t, {
    ...PLAIN,
    stubsExtra: `
      const { ipcMain } = electron
      const handle = ipcMain.handle.bind(ipcMain)
      ipcMain.handle = (name, run) => handle(name, name === 'init' ? async (...all) => ({ ...(await run(...all)), ...fake.account }) : run)
    `
  })
  const be = (account) => app.evaluate(({ BrowserWindow }, account) => {
    fake.account = account
    BrowserWindow.getAllWindows().find((one) => one.getTitle() === 'Dulo').webContents.send('account')
  }, account)
  const leaves = panel.locator('[data-part="about"] .row', { hasText: 'What leaves this computer' }).locator('small')
  const says = async (words) => {
    await rowOf(panel, 'login')
    await click(panel, panel.getByRole('tab', { name: 'About', exact: true }))
    await until(async () => (await leaves.textContent()) === `${words} Nothing goes to the people who make Dulo.`, words, 5)
  }
  await says('Only videos with a link. They go to your own Google Drive.')
  await be({ drive: 'signed-in', provider: 'drive', who: 'somebody@example.com' })
  await says('Only videos with a link. They go to your own Google Drive.')
  await choose(panel, 'preupload', true, false)
  await says('Every new video, because “Have the link ready sooner” is on, and every video with a link. They go to your own Google Drive.')
  await be({ drive: 'signed-in', provider: 's3', who: 'bucket' })
  await says('Only videos with a link. They go to your own storage.')
  const row = await rowOf(panel, 'preupload')
  assert.ok(await row.locator('.switch').isDisabled())
  await row.getByText('Only with Google Drive. Your own storage gets a video when you make its link.', { exact: true }).waitFor()
})

test('everything can be read in each glass, dark and light: 4.5 to 1 for words, 3 to 1 for signs', { timeout: 95_000 }, async (t) => {
  const { panel } = await open(t, PLAIN)
  const all = []
  for (const scheme of ['dark', 'light']) {
    await panel.emulateMedia({ colorScheme: scheme })
    for (const glass of ['black', 'aurora', 'spatial', 'daylight']) {
      const weak = await panel.evaluate((glass) => {
        document.documentElement.dataset.glass = glass
        const style = getComputedStyle(document.documentElement)
        const pen = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
        /** The colour that comes of these, each painted over the one before. */
        const painted = (...names) => {
          pen.clearRect(0, 0, 1, 1)
          for (const name of names) {
            pen.fillStyle = name.startsWith('#') ? name : style.getPropertyValue(`--${name}`)
            pen.fillRect(0, 0, 1, 1)
          }
          return pen.getImageData(0, 0, 1, 1).data
        }
        const light = (colour) => [0.2126, 0.7152, 0.0722].reduce((sum, part, i) => sum + part * ((colour[i] / 255 + 0.055) / 1.055) ** 2.4, 0)
        const ratio = (...both) => {
          const [dark, bright] = both.map(light).sort((a, b) => a - b)
          return (bright + 0.05) / (dark + 0.05)
        }
        const grounds = [
          ['ground'], ['ground', 'panel'], ['ground', 'panel', 'control'], ['ground', 'panel', 'chosen'],
          ['ground', 'float'], ['ground', 'float', 'above'], ['ground', 'panel', 'above', 'float'], ['#ffffff', 'float', 'control'], ['#101010', 'float', 'control']
        ]
        const words = [['text', 4.5], ['second', 4.5], ['third', 4.5], ['bad', 4.5], ['quiet', 3]]
        const found = []
        for (const under of grounds) {
          for (const [one, least] of words) {
            if (under.includes('chosen') && one !== 'text') continue // what is chosen has the strongest words
            if (under.includes('float') && under.includes('control') && !['text', 'bad'].includes(one)) continue // the buttons of the bar
            const got = ratio(painted(...under, one), painted(...under))
            if (got < least) found.push(`${one} on ${under.join(' + ')}: ${got.toFixed(2)}`)
          }
        }
        for (const name of ['rec', 'red', 'red-hover', 'red-press']) {
          for (const red of style.getPropertyValue(`--${name}`).match(/#[\da-f]{6}/g)) {
            const got = ratio(painted('#ffffff'), painted(red))
            if (got < 4.5) found.push(`white on ${name} ${red}: ${got.toFixed(2)}`)
          }
        }
        return found
      }, glass)
      all.push(...weak.map((one) => `${glass}, ${scheme}: ${one}`))
    }
  }
  assert.deepEqual(all, [])
})
