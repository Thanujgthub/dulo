// The page in the main window: which view is shown, the settings, and when the camera and the microphone are on.
// The parts fill the views: studio.js, share.js and pages.js. bar.js fills a window of its own.
import { openBar } from './bar.js'
import { openFace } from './camera.js'
import { blocks, OPEN_PRIVACY } from './devices.js'
import { openEar } from './hear.js'
import { listen, listening, loadDevices, openKit, redraw } from './kit.js'
import { openPages } from './pages.js'
import { openShare } from './share.js'
import { openStudio } from './studio.js'
import { openTour } from './tour.js'

const { dulo } = window
const $ = (id) => document.getElementById(id)
const DEVICES = { face: 'camera', mic: 'microphone' } // a Mac asks the person before these go on
const FACELESS = ['videos', 'video'] // the camera is off there
const KEPT = 4 // pictures for backgrounds

const waiting = new Set() // switches that wait for an answer of the system
const pictures = new Map() // id -> Promise of an ImageBitmap
let away = false // nobody sees the main window
let saved = 0 // how often settings were changed
let unsaved // what main.js does not know yet
let saving
let fading // a message that goes away by itself
let subject // what the present message is about
let camera
let ear
let studio
let bar
let tour
let share
let parts = []

const ui = {
  $,
  info: await dulo.init(),
  get settings() {
    return this.info.settings
  },
  /** record, videos, video, settings or hello */
  get view() {
    return document.body.dataset.view
  },
  /** studio: the main window. float: the small bar, ready. bar: the small bar, recording. */
  get form() {
    return this.info.form
  },
  get camera() {
    return camera
  },
  get ear() {
    return ear
  },
  get busy() {
    return Boolean(bar?.busy)
  },
  /** The page Record, see studio.js. */
  get studio() {
    return studio
  },
  /** The screen or window that is chosen. */
  get source() {
    return studio?.source
  },
  waits: (key) => waiting.has(key),
  /** Resolves when no switch waits for an answer of the system any more. */
  async answered() {
    while (waiting.size) await moment(20)
  },
  seen: (element) => element.getClientRects().length > 0,
  /** The words of an error from main.js, without what Electron puts before them. */
  plain: (error) => error.message.replace(/^Error invoking remote method '[^']*': (?:\w*Error: )?/, ''),
  start,
  picture,
  change,
  flip,
  save,
  refresh,
  show,
  turn,
  /** Makes the link of a new video if the person wants one for every video, see share.js. Resolves to '' or to why there is none. */
  linkFor: (video) => share.linkFor(video),
  settle,
  note,
  solved
}

// Settings

/** From now on it is so. main.js hears of it a moment later: a slider changes something many times a second. */
function change(news) {
  if (!Object.keys(news).length) return
  saved++
  Object.assign(ui.settings, news)
  unsaved = { ...unsaved, ...news }
  saving ??= setTimeout(save, 100)
  changed(news)
}

async function save() {
  clearTimeout(saving)
  saving = undefined
  const news = unsaved
  unsaved = undefined
  if (news) await dulo.save(news).catch((error) => note(ui.plain(error)))
}

async function refresh() {
  await save()
  const before = saved
  const info = await dulo.init()
  if (before !== saved) return refresh() // this answer is older than the newest change
  ui.info = { ...info, settings: Object.assign(ui.settings, info.settings) } // one object, because a recording holds it
  changed({})
}

const tell = (what, ...news) => parts.forEach((part) => part[what]?.(...news))

function changed(news) {
  camera?.change(news)
  renew()
  tell('changed', news)
}

/** Draws all of it, and once more when that opened or closed the camera, which the preview shows. */
function renew() {
  const had = camera
  redraw()
  settle()
  if (camera !== had) redraw()
}

/** Turns a switch. A Mac asks the person first for the camera and the microphone. */
async function flip(key, on) {
  const device = on && DEVICES[key]
  if (device) {
    waiting.add(key)
    const may = await dulo.askAccess(device)
    waiting.delete(key)
    if (!may) {
      redraw()
      return blocked(device)
    }
    solved(device)
  }
  change({ [key]: on })
}

function picture(id) {
  if (!pictures.has(id)) {
    const made = dulo.picture(id).then((bytes) => createImageBitmap(new Blob([bytes])))
    made.catch(() => pictures.delete(id))
    pictures.set(id, made)
    if (pictures.size > KEPT) pictures.delete(pictures.keys().next().value)
  }
  return pictures.get(id)
}

// Views

function show(view, detail) {
  const from = ui.view
  document.body.dataset.view = view
  for (const part of document.querySelectorAll('[data-in]')) part.hidden = part.dataset.in !== view
  for (const tab of document.querySelectorAll('[data-view-to]')) {
    const here = tab.dataset.viewTo === view || (tab.dataset.viewTo === 'videos' && view === 'video')
    here ? (tab.ariaCurrent = 'page') : tab.removeAttribute('aria-current')
  }
  $('home').disabled = view === 'hello' // the first start goes on by its own buttons
  // One with something to do stays until it is done or closed, but not longer than the video it is about.
  if ($('note-do').hidden || from === 'video') note()
  tell('show', view, detail)
  settle()
  redraw()
  // Who uses the keyboard goes on where something new is.
  const { activeElement } = document
  if (activeElement === document.body || !ui.seen(activeElement)) document.querySelector(`[data-in="${view}"] [data-first]`)?.focus()
}

const moment = (ms) => new Promise((done) => setTimeout(done, ms))
const drawn = () => Promise.race([new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))), moment(300)])

/** Shows a view while main.js has the window out of sight, then lets it come back. */
async function turn(view, detail) {
  show(view, detail)
  await drawn()
  await dulo.shown()
}

// Camera and microphone

/** Turns the camera and the microphone on or off: they are on only while somebody sees or hears what they give. */
function settle() {
  const { face, kind, mic, micId, micAuto, noise } = ui.settings
  const floating = ui.form !== 'studio'
  const canvases = [...document.querySelectorAll('canvas[data-face]')].filter(ui.seen)
  const there = !away || ui.busy // while Dulo floats, only a locked computer is "away"
  const looks = floating ? there : !away && !FACELESS.includes(ui.view) && (ui.view !== 'hello' || canvases.length > 0)
  const watched = (face || kind === 'camera') && looks
  if (camera && !watched) {
    camera.close()
    camera = undefined
  }
  if (watched && !camera) {
    camera = openFace({ settings: ui.settings, load: dulo.model, picture })
    camera.ontrouble = () => trouble(camera, 'camera')
  }
  camera?.show({ window: floating && kind !== 'camera' && !bar.faceless, on: canvases })

  const heard = mic && listening() && (floating ? there : !away)
  if (ear && (!heard || ear.id !== micId || ear.noise !== noise || ear.auto !== micAuto)) {
    ear.close()
    ear = undefined
  }
  if (heard && !ear) {
    ear = openEar({ id: micId, noise, auto: micAuto })
    ear.ontrouble = () => trouble(ear, 'microphone')
  }
  listen()
}

function trouble(device, kind) {
  if (!device?.trouble) {
    solved(kind)
    loadDevices() // the names come with the first permission
  } else if (device.trouble.code === 'blocked' && !ui.busy) blocked(kind)
  redraw()
  tell('changed', {})
}

function blocked(kind) {
  note(blocks(kind), { label: OPEN_PRIVACY, run: () => dulo.openPrivacy(kind), about: kind })
}

// Messages

/**
 * Without words the message goes away. `run` is what its button does, `brief` ones need no answer and go by themselves.
 * `about` names what is wrong: when that is fine again, solved() takes the message away.
 */
function note(text = '', { label = '', run, brief, about } = {}) {
  clearTimeout(fading)
  subject = about
  $('note').firstElementChild.textContent = text
  $('note-do').textContent = label
  $('note-do').hidden = !run
  $('note-do').onclick = () => {
    note()
    run()
  }
  $('note-close').hidden = !text
  if (brief) fading = setTimeout(note, 5000)
}

function solved(what) {
  if (subject === what) note()
}

// Recording

/** Records what is chosen now. When something is missing, the main window comes to the front and says what. */
async function start() {
  if (ui.busy) return
  if (ui.view === 'hello') return dulo.front()
  tour.close()
  if ($('note-do').hidden) note()
  await studio.ready()
  if (ui.busy) return // pressed twice, and the other one was faster
  if (studio.missing) {
    show('record')
    note(studio.missing)
    return dulo.front()
  }
  await save()
  return bar.start(studio.source)
}

// Wiring

openKit(ui)
studio = openStudio(ui)
bar = openBar(ui)
tour = openTour(ui)
const pages = openPages(ui)
share = openShare(ui)
parts = [studio, bar, pages, share, tour]

for (const button of document.querySelectorAll('[data-view-to]')) button.onclick = () => show(button.dataset.viewTo)
$('home').onclick = () => show('record')
$('guide').onclick = () => {
  if (ui.view !== 'record') show('record')
  tour.open()
}
$('float').onclick = async () => {
  await save()
  dulo.float(true)
}
$('note-close').onclick = () => note()
addEventListener('blur', () => document.body.classList.add('inactive'))
addEventListener('focus', () => document.body.classList.remove('inactive'))
addEventListener('pagehide', save)
addEventListener('keydown', (event) => {
  const { key, ctrlKey, metaKey, altKey, shiftKey } = event
  if (event.defaultPrevented || document.querySelector('dialog[open]') || altKey || shiftKey || !(ui.info.platform === 'darwin' ? metaKey : ctrlKey) || ui.view === 'hello') return
  const view = { 1: 'record', 2: 'videos', 3: 'settings', ',': 'settings' }[key]
  if (!view) return
  event.preventDefault()
  show(view)
})

dulo.on('start', start)
dulo.on('form', (form) => {
  ui.info.form = form
  renew()
  tell('changed', {})
})
dulo.on('settings', (news) => {
  Object.assign(ui.settings, news)
  changed(news)
})
dulo.on('open', (view) => ui.busy || ui.view === 'hello' || show(view))
dulo.on('account', refresh)
dulo.on('away', (value) => {
  away = value
  renew()
})

document.body.dataset.system = { win32: 'windows', darwin: 'mac' }[ui.info.platform] ?? 'linux'
away = Boolean(ui.info.away)
if (ui.settings.welcome === 'done') show('record')
else if (ui.settings.welcome === 'tour') show('record', { tour: true })
else show('hello')
await drawn()
dulo.ready()

const [recovered] = await dulo.recovered()
if (recovered) note('Dulo stopped during your last recording. The video is saved.', { label: 'Show it', run: () => show('videos') })
