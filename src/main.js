import {
  app, BrowserWindow, clipboard, desktopCapturer, dialog, globalShortcut, ipcMain, Menu, nativeImage, nativeTheme, powerMonitor, powerSaveBlocker, screen, session, shell, systemPreferences, Tray
} from 'electron'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { lstat, mkdir, readFile, rm, stat, statfs } from 'node:fs/promises'
import { constants, release, setPriority } from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { aboutVideo, cutVideo, finalize, isVideo, keyTimes, listVideos, openPart, recover, renameVideo } from './finalize.js'
import { openLinks, saveS3 } from './links.js'
import { watchPointer, windowWidth } from './pointer.js'
import {
  barBounds, barFoot, counterBounds, displayOf, dragged, faceBounds, footOf, inside, minimum, notesBounds, overlay, page, place, reachable, realSize, sameBounds, spotOn, studio, validArea,
  validBounds
} from './windows.js'
import { firsts, fitting, KEYS, modern } from './settings.js'
import { shortcut } from './keys.js'
import { openPictures } from './pictures.js'

const here = import.meta.dirname
// With DULO_AS=mac, Dulo does on Windows what it does on a Mac, as far as Windows can. Only for trying it out.
const mac = process.platform === 'darwin' || (!app.isPackaged && process.env.DULO_AS === 'mac')
const build = process.platform === 'win32' ? Number(release().split('.')[2]) : 0
const canHide = !mac && build >= 19041 // whether windows can stay out of a recording; before, Windows shows them as black boxes

// With this feature, camera pictures go through the graphics driver. Some Intel drivers crash there, and the face is gone.
app.commandLine.appendSwitch('disable-features', 'MediaFoundationD3D11VideoCapture')

// Run from source, everything Dulo stores stays inside the project folder.
const dataFolder = app.commandLine.getSwitchValue('user-data-dir') || (app.isPackaged ? '' : path.join(app.getAppPath(), 'data'))
if (dataFolder) app.setPath('userData', path.resolve(dataFolder))
const ownFile = (name) => path.join(app.getPath('userData'), name)

// Settings

const settings = { ...firsts(), ...KEYS, folder: path.join(app.getPath('videos'), 'Dulo') }
let home // normal bounds and maximized state, never set by the page

function readSettings() {
  const file = ownFile('settings.json')
  try {
    const stored = modern(JSON.parse(readFileSync(file, 'utf8')))
    Object.assign(settings, fitting(stored))
    if (typeof stored.folder === 'string' && path.isAbsolute(stored.folder)) settings.folder = stored.folder
    for (const name in KEYS) if (shortcut(stored[name], mac)) settings[name] = stored[name]
    if (validArea(stored.area)) settings.area = stored.area
    if (validBounds(stored.notesAt)) settings.notesAt = stored.notesAt
    home = stored.window
    // What the graphics chip could not do, it may do with a newer Dulo.
    if (stored.version !== app.getVersion()) {
      delete settings.chipFailed
      if (settings.encoder === 'software') delete settings.encoder
    }
  } catch (error) {
    if (error.code === 'ENOENT') return // the first start
    console.warn('Dulo cannot read its settings. They are kept as settings.broken.json:', error.message)
    try {
      renameSync(file, ownFile('settings.broken.json'))
    } catch (failure) {
      console.warn('They could not be kept:', failure.message)
    }
  }
}

// Written beside and then renamed: a power cut leaves the old settings or the new ones, never half of them.
function store() {
  const [file, beside] = [ownFile('settings.json'), ownFile('settings.json.new')]
  const json = JSON.stringify({ ...settings, window: home, version: app.getVersion() }, null, 2)
  try {
    writeFileSync(beside, json, { flush: true })
    try {
      renameSync(beside, file)
    } catch {
      writeFileSync(file, json) // a virus scanner holds the old one
    }
  } catch (error) {
    console.error(error)
    throw new Error('Dulo could not save this choice. Is the disk full?')
  }
}

// State

let panel
let form = 'studio'
let bar
let size // the bar asks for its size
let foot // where its bottom middle stays
let readyBar = false
let writing
let returning = false
let drawn = false // the page of the panel has drawn its first view
let wish // what was asked of Dulo before that: 'front', 'start' or 'settings'
let patience // the timer for a page that never draws
let unseen // the timer that shows the window again, should its page not say that it is drawn
let crashed = -Infinity // when that page crashed last
let asking = 0 // questions and pickers of the system that are open
let settling // the timer that brings the windows back into view after the screens have changed
let picturing = 0 // how many pictures of a screen are being made
let stills = 0 // how often the page has asked for a large picture
let making = Promise.resolve() // the newest of them
let face
let faceScreen
let movingFace
let notes // what the person reads while recording, see notes.js
let movingNotes
let picker
let frame
let paper // what you draw on, there while a whole screen is recorded
let drawing = false
let fading // the timer that takes the paper away
let counter // the countdown before a recording
let job // the recording in progress, from the first line of begin() until its file is closed
let jobs = 0 // how many there were
let lastVideo
let recovering // videos an earlier crash left behind
let letGo // gives back the keys that start and stop, undefined when another app has them
const lists = {} // the newest list of each sort of source
let links // undefined when this copy of Dulo cannot make links
let quitAfterSaving = false
let leaving // the timer of leaveIfAsked()
let quitAfterUpload = false
let uploadFailed = false // since Dulo asked whether to wait for it
let tray
let waitingForLinks = false
let quitting = false
let goodbye = false // nothing holds Dulo back any more
let headless = false // started at login only to close old links: the panel opens when asked for
let account // what the page knows about it, see sayAccount()
const away = { hidden: false, locked: false } // why nobody sees Dulo

const tell = (name, value) => {
  if (panel && !goodbye && !panel.webContents.isCrashed()) panel.webContents.send(name, value)
}

// The camera is off while nobody sees Dulo.
function sayAway(news) {
  Object.assign(away, news)
  tell('away', away.hidden || away.locked)
}

/** Opens a dialog of the system. While it is there, the keys start no recording and X does not ask again. */
async function ask(dialogName, options) {
  asking++
  try {
    return await dialog[dialogName](panel, options)
  } finally {
    asking--
  }
}

async function agree(message, detail, yes, no = 'Cancel') {
  const { response } = await ask('showMessageBox', { type: 'warning', message, detail, buttons: [yes, no], cancelId: 1, noLink: true })
  return response === 0
}

/** Takes keys from all apps. Answers with what gives them back, or undefined when another app has them. */
function take(keys, run) {
  try {
    if (globalShortcut.register(keys, run)) return () => globalShortcut.unregister(keys)
  } catch {} // these are no keys
}

// Panel

const preload = path.join(here, 'preload.cjs')
const isLight = () => settings.glass === 'daylight' || !nativeTheme.shouldUseDarkColors
const ground = () => {
  if (settings.glass === 'daylight') return '#e3ebf6'
  if (!nativeTheme.shouldUseDarkColors) return { black: '#ecf0f7', aurora: '#e8eefb', spatial: '#e6eef8' }[settings.glass] ?? '#ecf0f7'
  return { black: '#0a0b0e', aurora: '#070912', spatial: '#0b101b' }[settings.glass] ?? '#0a0b0e'
}
const caption = () => ({ color: '#00000000', symbolColor: isLight() ? '#111622' : '#f4f5f8', height: 48 })

function theme() {
  panel?.setBackgroundColor(ground())
  if (build && !mac && panel) {
    try {
      panel.setTitleBarOverlay(caption())
    } catch {
      panel.setTitleBarOverlay({ ...caption(), color: ground() })
    }
  }
}

function openPanel() {
  home = studio(home)
  const { displayId, maximized, ...bounds } = home
  // On a Mac the overlay only tells the page how much room the three buttons take.
  const buttons = mac ? { trafficLightPosition: { x: 18, y: 17 }, titleBarOverlay: { height: 48 } } : { titleBarOverlay: caption() }
  const webPreferences = { preload, autoplayPolicy: 'no-user-gesture-required' }
  panel = new BrowserWindow(page({
    title: 'Dulo', frame: true, resizable: true, maximizable: true, fullscreenable: true, titleBarStyle: 'hidden', ...buttons,
    ...bounds, ...minimum(displayOf(displayId)), backgroundColor: ground(), webPreferences
  }))
  // At fractional DPI the constructor adds a few pixels. Correct the outer bounds before the first paint.
  if (!sameBounds(panel.getBounds(), bounds)) panel.setBounds(bounds)
  const { webContents } = panel
  webContents.setWindowOpenHandler(({ url, frameName }) => {
    if (url !== 'about:blank' || form === 'studio') return { action: 'deny' }
    if (frameName === 'face' && !face) return { action: 'allow', overrideBrowserWindowOptions: faceWindow() }
    if (frameName === 'bar' && !bar && size) return { action: 'allow', overrideBrowserWindowOptions: barWindow() }
    // Never where they would be in the picture.
    if (frameName === 'notes' && !notes && form === 'bar' && (canHide || !job?.whole)) return { action: 'allow', overrideBrowserWindowOptions: notesWindow() }
    return { action: 'deny' }
  })
  webContents.on('did-create-window', (window, { frameName }) => ({ bar: welcomeBar, face: welcomeFace, notes: welcomeNotes })[frameName](window))
  webContents.on('render-process-gone', startAgain)
  webContents.on('before-input-event', (event, { type, key }) => {
    if (mac || type !== 'keyDown' || key !== 'F11') return
    event.preventDefault()
    panel.setFullScreen(!panel.isFullScreen())
  })
  for (const event of ['move', 'resize', 'maximize', 'unmaximize', 'leave-full-screen']) panel.on(event, rememberSoon)
  panel.on('minimize', () => form === 'studio' && sayAway({ hidden: true }))
  panel.on('hide', () => {
    if (form === 'studio' && (!mac || tray || app.isHidden?.())) sayAway({ hidden: true })
  })
  function restored() {
    if (form === 'bar') return panel.hide()
    if (returning || panel.isMinimized()) return
    if (form === 'float') changeForm('studio')
    quitAfterUpload = false
    sayAway({ hidden: false })
    keepInView()
  }
  panel.on('restore', restored)
  panel.on('show', restored)
  panel.on('close', (event) => {
    remember()
    if (!mayLeave()) event.preventDefault()
  })
  panel.on('closed', () => {
    panel = undefined
    app.quit()
  })
  loadPanel()
}

function rememberSoon() {
  clearTimeout(writing)
  writing = setTimeout(remember, 250)
}

function remember() {
  clearTimeout(writing)
  if (!panel || !drawn || returning || form !== 'studio' || !panel.isVisible() || panel.isMinimized() || panel.isFullScreen()) return
  const normal = panel.getNormalBounds()
  const display = screen.getDisplayMatching(normal)
  const maximized = panel.isMaximized()
  const next = sameBounds(home, normal) ? { ...home, maximized } : { displayId: String(display.id), ...normal, maximized }
  if (isDeepStrictEqual(home, next)) return
  home = next
  try {
    store()
  } catch (error) {
    console.warn(error.message)
  }
}

function loadPanel() {
  drawn = false
  letGo ??= take(settings.keys, startOrStop) // the page before may have ended while it waited for new ones, see setKeys()
  patience = setTimeout(firstView, 8000) // a window without a page can be closed, one that never comes cannot
  panel.loadFile(path.join(here, 'panel.html')).catch(console.error)
}

/** The page has drawn its first view: now the window can be seen, and Dulo does what was asked for meanwhile. */
function firstView() {
  clearTimeout(patience)
  if (drawn || !panel) return
  drawn = true
  const asked = wish
  wish = undefined
  if (asked !== 'start' && !tray) showStudio()
  if (asked) fulfil(asked)
}

// What a crash of the page leaves on the disk becomes a video, and the page starts again.
async function startAgain() {
  drawn = false
  clearTimeout(unseen)
  panel.hide()
  picker?.destroy()
  bar?.destroy()
  face?.destroy()
  notes?.destroy()
  if (job) {
    const video = await end(job, job.written).catch(console.error)
    if (video) recovering = [video]
  }
  if (!panel || goodbye || leaveIfAsked()) return
  returning = false
  changeForm('studio')
  const twice = performance.now() - crashed < 10_000
  crashed = performance.now()
  if (twice && !(await agree('Dulo stopped working', 'This happened twice in a short time. Your videos are safe.', 'Try again', 'Quit'))) return leaveNow()
  loadPanel()
}

/** Somebody wants Dulo: 'front', 'start' or 'settings'. Before its page is there, Dulo remembers one wish. */
function want(what) {
  if (goodbye) return what === 'front' && openAgain() // somebody closed Dulo and starts it again before it has ended
  if (drawn) return fulfil(what)
  wish = what === 'front' ? (wish ?? what) : what
  if (!headless || panel) return
  closeTray()
  openPanel()
}

function fulfil(what) {
  if (what === 'start') return returning || tell('start')
  comeForward()
  if (what === 'settings') tell('open', 'settings')
}

function comeForward() {
  if (!panel || goodbye) return
  stay()
  closeTray()
  if (form === 'bar' || job) return job?.menu ? wantBar(job, true) : see()
  if (form === 'float') changeForm('studio')
  if (!returning) showStudio()
}

/** Dulo is in use again, so it does not end by itself. */
function stay() {
  clearTimeout(leaving)
  quitAfterUpload = quitAfterSaving = false
}

function startOrStop() {
  if (job) askToStop()
  else if (!asking && !picker && !returning) want('start')
}

// The main window stays the same size throughout. In particular, never restore it to start from the tray or the keyboard.
function showStudio() {
  if (!panel || goodbye || form !== 'studio') return
  if (panel.isMinimized()) panel.restore()
  if (home.maximized && !panel.isMaximized() && !panel.isFullScreen()) panel.maximize()
  panel.show()
  panel.setOpacity(1)
  sayAway({ hidden: false })
}

function changeForm(next) {
  if (next === form) return
  if (form === 'studio') {
    remember()
    foot = barFoot(job?.display ?? panelDisplay())
    faceScreen = undefined
  }
  form = next
  if (next !== 'studio') returning = false // a recording began while the main window was coming back
  clearTimeout(unseen)
  unseen = setTimeout(shown, 3000) // still reachable if the next view failed
  if (next === 'studio') {
    bar?.hide()
    face?.hide()
  } else {
    readyBar = false
    bar?.setOpacity(0) // no window changes its size while somebody sees it, and the page of a hidden one draws nothing
    if (next === 'bar') panel.hide()
    else panel.minimize() // also when it is minimized already: hidden by a recording, it needs its place in the task bar again
    if (job?.whole && screen.getDisplayNearestPoint({ x: foot.x, y: foot.bottom - 1 }).id !== job.display.id) foot = barFoot(job.display)
    seatBar()
  }
  dressWindows()
  tell('form', form)
  sayAway({ hidden: false })
  seatFace()
}

function shape(next) {
  if (job || goodbye || returning || form === 'studio') return
  if (next === 'float') return changeForm('float') // the main window stays out of sight
  returning = true
  panel.setOpacity(0)
  changeForm('studio')
  if (panel.isMinimized()) panel.restore()
  panel.showInactive()
  keepInView() // the screens may have changed meanwhile
}

async function float(on) {
  const may = () => panel && !job && !goodbye && !returning && !picker && form !== 'bar'
  if (!may()) return
  if (!on) return comeForward()
  await leaveFullScreen()
  if (!may()) return
  closeTray()
  changeForm('float')
}

function shown() {
  clearTimeout(unseen)
  if (!panel || goodbye) return
  if (form === 'studio') {
    if (!returning) return
    returning = false
    showStudio()
  } else {
    readyBar = true
    see()
  }
}

function dressWindows() {
  const recording = form === 'bar'
  // Only an app outside the Dock may show windows over another one in full screen. Each call hides and shows Dulo briefly.
  // Not while it floats: a click in the Dock brings the main window back.
  if (app.dock?.isVisible() === recording) recording ? app.dock.hide() : app.dock.show()
  for (const window of [bar, face, notes].filter(Boolean)) {
    window.setAlwaysOnTop(true, 'screen-saver')
    if (mac) followSpaces(window, true)
  }
}

const followSpaces = (window, on) => window.setVisibleOnAllWorkspaces(on, { visibleOnFullScreen: on, skipTransformProcessType: true })

// On a Mac the person can hide the bar with the menu, to keep it out of the video. It is there all the same while they draw, while
// it asks something, and while the video is saved.
function see() {
  if (!bar || !readyBar || form === 'studio') return
  if (job?.menu && !job.barWanted && !job.said?.asking && !job.said?.saving && !drawing) return bar.hide()
  if (!bar.isVisible()) bar.showInactive()
  bar.setOpacity(1)
}

function barSize({ width, height }) {
  if (form === 'studio' || ![width, height].every((n) => Number.isFinite(n) && n > 0)) return
  size = { width: Math.ceil(width), height: Math.ceil(height) }
  seatBar()
}

function barWindow() {
  return overlay({ title: 'Dulo bar', ...barBounds(foot, size), minimizable: false })
}

function welcomeBar(window) {
  bar = window
  if (canHide) bar.setContentProtection(true)
  let resting
  const settle = () => {
    if (form === 'studio' || window.isDestroyed()) return
    const bounds = window.getContentBounds()
    if (!sameBounds(bounds, barBounds(foot, size))) foot = footOf(bounds)
    seatBar()
  }
  bar.on('moved', () => {
    clearTimeout(resting)
    // On a Mac this comes with every small step, while the hand still holds the bar.
    if (mac) resting = setTimeout(settle, 200)
    else settle()
  })
  bar.on('close', (event) => {
    if (goodbye || form === 'studio') return
    event.preventDefault()
    if (job) askToStop()
    else float(false)
  })
  bar.on('closed', () => {
    if (bar === window) bar = undefined
  })
  dressWindows()
  seatBar()
  see()
}

function seatBar() {
  if (bar && foot && size) place(bar, barBounds(foot, size))
}

// The screens

function screensChanged() {
  tell('screens')
  picker?.destroy()
  if (job?.display) {
    const now = displayOf(job.display.id)
    if (now) job.display = now
    else if (job.whole) askToStop('screen')
    else job.display = panelDisplay()
  }
  clearTimeout(settling)
  settling = setTimeout(keepInView, 300) // the system moves windows itself first and tells one change in several steps
}

function panelDisplay() {
  return panel.isMinimized() || !panel.isVisible() ? displayOf(home.displayId) ?? screen.getPrimaryDisplay() : screen.getDisplayMatching(panel.getBounds())
}

function keepInView() {
  if (!panel) return
  const display = panelDisplay()
  const { minWidth, minHeight } = minimum(display)
  panel.setMinimumSize(minWidth, minHeight)
  if (form === 'studio' && !panel.isMinimized() && !panel.isMaximized() && !panel.isFullScreen()) {
    const now = panel.getBounds()
    const { displayId, maximized, ...bounds } = studio({ ...now, displayId: display.id })
    if (!reachable(now, display)) panel.setBounds(bounds)
  }
  seatBar()
  seatFace()
  if (notes) place(notes, notesSpot())
  if (paper) place(paper, job.display.bounds)
  if (frame) place(frame, job.display.bounds)
  if (counter) place(counter, counterBounds(job.display))
}

// The child window and the main page share the same camera. Only their positions live here.
function faceDisplay() {
  if (job?.whole) return job.display
  if (settings.kind === 'area' && displayOf(settings.area?.displayId)) return displayOf(settings.area.displayId)
  return displayOf(faceScreen) ?? job?.display ?? panelDisplay()
}

function faceWindow() {
  return overlay({ title: 'Your face', ...faceBounds(faceDisplay(), settings), minimizable: false })
}

function welcomeFace(window) {
  face = window
  if (canHide) face.setContentProtection(true)
  face.on('move', () => {
    if (form === 'studio' || face !== window) return
    const bounds = window.getContentBounds()
    if (sameBounds(bounds, faceBounds(faceDisplay(), settings))) return
    faceScreen = screen.getDisplayMatching(bounds).id
    const news = dragged(faceDisplay(), settings, bounds)
    Object.assign(settings, news)
    tell('settings', news)
    tellFace()
    clearTimeout(movingFace)
    movingFace = setTimeout(saveFace, 200)
  })
  face.on('closed', () => {
    if (face === window) face = undefined
  })
  dressWindows()
  seatFace()
  face.showInactive()
}

function saveFace() {
  clearTimeout(movingFace)
  movingFace = undefined
  seatFace()
  try {
    store()
  } catch (error) {
    console.warn(error.message)
  }
}

function seatFace() {
  if (face && form !== 'studio') place(face, faceBounds(faceDisplay(), settings))
  tellFace()
}

function places() {
  return Object.fromEntries(screen.getAllDisplays().map((display) => [display.id, spotOn(display, faceBounds(display, settings))]))
}

function tellFace() {
  const all = places()
  tell('place', all)
  if (job?.whole && job.display) tell('spot', all[job.display.id])
}

// The notes. Only their window and its place live here, as for the face.
const notesSpot = () => notesBounds(job?.display ?? panelDisplay(), settings.notesAt)

function notesWindow() {
  // Not focusable: the app you explain keeps the keyboard.
  return page({ title: 'Notes', ...notesSpot(), focusable: false, skipTaskbar: true, minimizable: false, backgroundColor: '#0d0f14' })
}

function welcomeNotes(window) {
  notes = window
  if (canHide) notes.setContentProtection(true)
  notes.on('closed', () => {
    if (notes === window) notes = undefined
  })
  dressWindows()
  place(notes, notesSpot())
  notes.showInactive()
}

/** The page moves its window itself, and changes its size: that needs no window that can get the keyboard. */
function placeNotes(bounds) {
  if (!notes || !validBounds(bounds)) return
  settings.notesAt = notesBounds(undefined, bounds)
  place(notes, settings.notesAt)
  clearTimeout(movingNotes)
  movingNotes = setTimeout(() => {
    try {
      store()
    } catch (error) {
      console.warn(error.message)
    }
  }, 200)
}

// What finds a face, or a person in front of a background, in camera pictures. A page from a file may not read other files.
const models = { face: 'assets/models/face.tflite', person: 'assets/models/person.tflite' }
async function model(name) {
  const bytes = async (file) => {
    const { buffer, byteOffset, byteLength } = await readFile(path.join(here, '..', file))
    return buffer.slice(byteOffset, byteOffset + byteLength)
  }
  const [wasm, model] = await Promise.all([bytes('node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_module_internal.wasm'), bytes(models[name])])
  return { wasm, model }
}

// One transparent surface for choosing an area and, later, a click-through outline outside the crop.
function areaWindow(display, area, outline) {
  const window = new BrowserWindow(overlay({
    title: outline ? 'Recording area' : 'Choose an area', ...display.bounds, focusable: !outline, enableLargerThanScreen: true,
    webPreferences: { preload }
  }))
  if (outline) window.setIgnoreMouseEvents(true)
  if (canHide) window.setContentProtection(true)
  window.setAlwaysOnTop(true, 'screen-saver')
  if (mac) followSpaces(window, true)
  window.webContents.on('render-process-gone', () => window.destroy())
  window.once('ready-to-show', () => {
    place(window, display.bounds)
    if (outline) window.showInactive()
    else window.show()
  })
  const top = display.workArea.y - display.bounds.y // what the menu bar of a Mac, or its notch, covers
  const query = { area: JSON.stringify(area ?? null), outline: String(outline), top: String(top) }
  window.loadFile(path.join(here, 'area.html'), { query }).catch(() => {
    if (!window.isDestroyed()) window.destroy()
  })
  return window
}

async function pickArea(displayId) {
  if (picker || job || returning) return
  const display = displayOf(displayId)
  if (!display) throw new Error('That screen is not there any more. Choose another one.')
  const restore = panel.isVisible() && !panel.isMinimized()
  if (restore) await leaveFullScreen()
  if (picker || job || returning) return // that takes a moment on a Mac
  const id = String(display.id)
  const previous = settings.area?.displayId === id ? settings.area : undefined
  const mine = (picker = areaWindow(display, previous, false))
  mine.displayId = id
  if (restore) panel.hide()
  bar?.hide()
  face?.hide()
  await new Promise((done) => mine.once('closed', done))
  picker = undefined
  if (!drawn || goodbye) return
  if (restore) showStudio()
  else if (form === 'float') {
    see()
    face?.showInactive()
  }
  if (!mine.area) return
  settings.area = mine.area
  store()
  tell('settings', { area: mine.area })
  seatFace()
  return mine.area
}

function selected(rect) {
  if (rect) {
    const { x, y, width, height } = rect
    const area = { displayId: picker.displayId, x, y, width, height }
    if (validArea(area)) picker.area = area
  }
  picker.destroy()
}

// Countdown: over the middle of the screen that is recorded.

function countDown(seconds) {
  const giveBack = take('Escape', () => askToStop())
  const limit = setTimeout(counted, (seconds + 4) * 1000) // should the page not be able to count
  // Not focusable: the app you explain keeps the keyboard.
  const mine = (counter = new BrowserWindow(overlay({ title: 'Countdown', ...counterBounds(job.display), focusable: false, webPreferences: { preload } })))
  place(mine, counterBounds(job.display))
  mine.setContentProtection(canHide)
  mine.setAlwaysOnTop(true, 'screen-saver')
  if (mac) followSpaces(mine, true)
  const loaded = mine.loadFile(path.join(here, 'countdown.html'), { query: { seconds: String(seconds), escape: giveBack ? 'yes' : 'no' } }).catch(() => {}) // cut short
  mine.once('ready-to-show', async () => {
    await loaded // the first picture can come before the page's script
    if (mine.isDestroyed()) return
    mine.showInactive()
    mine.webContents.send('seen')
  })
  mine.on('closed', () => {
    clearTimeout(limit)
    giveBack?.()
    counter = undefined
  })
}

// Drawing: a clear window over the whole screen, which is recorded like everything else there.

function openPaper({ bounds }) {
  // Not focusable: the app you explain keeps the keyboard. Throttled, or it gets no clicks after it was hidden (Electron issue 56379).
  paper = new BrowserWindow(overlay({ title: 'Draw on your screen', ...bounds, focusable: false, enableLargerThanScreen: true, webPreferences: { preload, backgroundThrottling: true } }))
  place(paper, bounds)
  paper.setAlwaysOnTop(true, 'screen-saver')
  if (mac) followSpaces(paper, true)
  paper.webContents.on('render-process-gone', () => paper?.destroy())
  paper.on('closed', () => {
    paper = undefined
    if (drawing) switchDrawing(false)
  })
  paper.loadFile(path.join(here, 'draw.html')).catch(console.warn)
}

let drawingKeys = [] // what gives them back

/** Opens or closes the drawing tools. Answers whether they are open now. */
function draw(on) {
  if (on === drawing || (on && (!paper || counter || job.end))) return drawing
  drawing = on
  if (job?.menu) {
    writeMenu(job)
    see()
  }
  clearTimeout(fading)
  paper?.setIgnoreMouseEvents(!on)
  if (on) {
    paper.webContents.send('draw', { fades: settings.inkFades })
    paper.showInactive()
    face?.moveTop()
    notes?.moveTop()
    bar?.moveTop()
    drawingKeys = [take('Escape', () => switchDrawing(false)), take('CommandOrControl+Z', () => paper?.webContents.send('draw', { undo: true }))]
  } else {
    for (const giveBack of drawingKeys) giveBack?.()
    paper?.webContents.send('draw', { clear: true })
    fading = setTimeout(() => paper?.hide(), 200) // after the drawing has faded away
  }
  return drawing
}

function switchDrawing(on = !drawing) {
  draw(on)
  tell('drawing', drawing)
}

// Recording. Everything that starts, stops or ends one goes through `job`, and each step happens once.

/** Takes the keys for a recording, but only those that do something in this one. Answers which of them work. */
function takeKeys(mine) {
  const { whole, camera } = mine
  const { face, mic } = settings
  const run = {
    pause: () => tell('pause', 'or resume'),
    zoom: !camera && (whole || (build > 0 && !mac)) && (() => tell('zoom')), // only Windows tells where the pointer is in a window
    big: face && !camera && (() => tell('big')),
    mute: mic && (() => tell('mute')),
    hide: face && !camera && (() => tell('hide')),
    draw: whole && (() => switchDrawing())
  }
  return Object.keys(run).filter((name) => {
    const giveBack = run[name] && take(settings['key' + name[0].toUpperCase() + name.slice(1)], run[name])
    if (giveBack) mine.after.push(giveBack)
    return Boolean(giveBack)
  })
}

// The screen that is recorded. For a window: the one with the panel, where the bar and the countdown will be.
function displayFor({ whole }, displayId) {
  const displays = screen.getAllDisplays()
  const found = whole && displays.find(({ id }) => String(id) === displayId)
  // Not another screen instead: the bar, the drawing and the face would be in the wrong place.
  if (whole && !found && (displayId || displays.length > 1)) throw new Error('That screen is not there any more. Choose another one.')
  return found || panelDisplay()
}

// While recording, nothing may keep Dulo waiting, or the video jerks.
function goFirst(on) {
  // Low on memory, Chromium tidies up every ten seconds. In trials, all of Dulo stood still for 0.3 seconds each time.
  const chromium = panel.webContents.debugger
  try {
    if (!chromium.isAttached()) chromium.attach()
    chromium.sendCommand('Memory.setPressureNotificationsSuppressed', { suppressed: on }).catch(console.warn)
  } catch (error) {
    console.warn(error) // only less smooth
  }
  // On a busy computer all of Dulo goes first, as its part for the graphics chip always does. A Mac lets only administrators
  // ask for that.
  if (process.platform !== 'win32') return
  const { PRIORITY_ABOVE_NORMAL, PRIORITY_NORMAL } = constants.priority
  for (const { pid, type } of app.getAppMetrics()) {
    try {
      if (type !== 'GPU') setPriority(pid, on ? PRIORITY_ABOVE_NORMAL : PRIORITY_NORMAL)
    } catch {} // it has just ended
  }
}

const SOURCE = /^(screen|window):\d+:\d+$/

async function begin({ sourceId, displayId } = {}) {
  if (job) throw new Error(job.end ? 'Dulo is still saving your last video. Try again in a moment.' : 'Dulo is recording already.')
  if (picker) throw new Error('Choose the area first.')
  const camera = settings.kind === 'camera'
  const area = settings.kind === 'area' ? settings.area : undefined
  if (settings.kind === 'area' && !area) throw new Error('Choose the part of the screen to record first.')
  if (!camera && !area && !SOURCE.test(sourceId)) {
    throw new Error('Choose what you want to record first.')
  }
  const whole = !camera && Boolean(area || sourceId.startsWith('screen:'))
  const mine = (job = { id: ++jobs, sourceId: camera ? undefined : sourceId, whole, area, camera, after: [] })
  mine.begun = startJob(mine, displayId)
  try {
    return await mine.begun
  } catch (error) {
    await end(mine)
    throw error
  }
}

/** Before the main window goes out of sight. */
async function leaveFullScreen() {
  if (!panel.isFullScreen()) return
  // Out of a video that fills the screen. Not with setFullScreen(false): the page would go on as if it were still large.
  await panel.webContents.executeJavaScript('document.fullscreenElement && document.exitFullscreen()').catch(console.warn)
  if (!mac || !panel?.isFullScreen()) return
  // A Mac cannot minimize a window that has a space of its own, and hiding it leaves that space there, empty.
  const left = new Promise((done) => panel.once('leave-full-screen', done))
  panel.setFullScreen(false)
  await Promise.race([left, sleep(2000)])
}

/** Out of sight, when Dulo stays on without its window. */
async function hideWindow() {
  if (!panel) return
  await leaveFullScreen()
  panel?.hide()
}

async function startJob(mine, displayId) {
  await leaveFullScreen()
  mine.display = displayFor(mine, mine.area?.displayId ?? displayId)
  if (mine.area) {
    const screens = await api.sources('screen', false)
    const source = screens.find((item) => item.displayId === mine.area.displayId)
    if (!source) throw new Error('That screen is not there any more. Choose another one.')
    mine.sourceId = source.id
  }
  Object.assign(mine, await openPart(settings.folder).catch(noFile))
  if (mine.end) throw new Error('This recording was stopped before it began.')

  // From here on without a pause, so that whoever ends it finds everything or nothing.
  const { whole, display, after } = mine
  stay()
  closeTray()
  const blocker = powerSaveBlocker.start('prevent-display-sleep')
  after.push(() => powerSaveBlocker.stop(blocker))
  goFirst(true)
  after.push(() => goFirst(false))
  changeForm('bar')
  seatFace()
  if (whole) {
    openPaper(display)
    after.push(() => paper?.destroy())
    if (mine.area) {
      frame = areaWindow(display, mine.area, true)
      after.push(() => frame?.destroy())
      frame.once('closed', () => (frame = undefined))
    }
  }
  const keys = takeKeys(mine)
  if (settings.countdown) countDown(settings.countdown)
  else setImmediate(counted) // after the page has this answer
  after.push(() => counter?.destroy())
  const { width, height } = display.bounds
  const spot = whole ? places()[display.id] : undefined
  // Where Dulo's windows cannot be kept out of the picture, the round window is filmed with the screen. On a background or in another
  // shape it would be in the wrong place. Then there is none, and the recorder draws the face.
  const seen = whole && !canHide
  const framed = settings.back !== 'none' || settings.ratio !== 'screen'
  return { id: mine.id, spot, area: mine.area, filmed: seen && !framed, faceless: seen && framed, upright: whole && height > width, keys }
}

/** Whether these keys do something in Dulo itself, so nobody needs to see them in the video. */
function isOurs(keys) {
  const code = shortcut(keys.join('+'), mac)
  return (drawing && code === 'Control+Z') || Object.keys(KEYS).some((name) => shortcut(settings[name], mac) === code)
}

/** The countdown is over, was cut short with a click, or there is none. */
async function counted() {
  const mine = job
  if (!mine || mine.end || mine.counted) return
  mine.counted = true
  counter?.destroy()
  goFirst(true) // again: some parts of Dulo have started meanwhile
  const busy = (point) => drawing || [bar, face, notes].some((window) => window?.isVisible() && inside(window.getBounds(), point))
  if (!mine.camera) {
    const shows = settings.showKeys && ((keys) => !isOurs(keys))
    const watching = watchPointer({ sourceId: mine.sourceId, display: () => mine.display, busy, shows, tell: (news) => tell('pointer', news) })
    mine.after.push(() => watching.then((stop) => stop()))
  }
  if (mac && mine.whole) moveToMenu(mine)
  if (!canHide) await sleep(150) // until the countdown is out of the picture
  if (!mine.end) tell('counted')
}

/** `id` is the one that begin() gave: a late piece of a recording that hung does not get into the next file. */
async function write(id, bytes) {
  const mine = job
  if (!mine?.file || mine.end || mine.id !== id) throw new Error('There is no recording.')
  await mine.file.appendFile(new Uint8Array(bytes))
  mine.written = true
}

/** Does what the Stop button does. The page answers with finish() or cancel(). If it hangs, main.js saves what is there. */
function askToStop(reason) {
  if (!job || job.end) return
  tell('stop', reason)
  job.limit ??= setTimeout(() => panel?.webContents.forcefullyCrashRenderer(), 30_000) // see startAgain()
}

/** Before the computer sleeps: a countdown is called off, a recording waits until the person goes on. */
function hold() {
  if (!job?.written) return askToStop()
  tell('pause')
  if (job.menu) wantBar(job, true) // it says so
}

/** Ends a recording, once, whoever asks. Answers with the finished video when it is kept. Throwing away never fails. */
function end(mine, keep) {
  mine.end ??= putAway(mine, keep).finally(() => (job = undefined))
  return mine.end
}

async function putAway(mine, keep) {
  clearTimeout(mine.limit)
  await mine.begun.catch(() => {}) // it may have been stopped while it was still beginning
  for (const undo of mine.after.reverse()) {
    try {
      undo()
    } catch (error) {
      console.error(error) // the others still have to happen
    }
  }
  const { file, part, written } = mine
  if (keep && written) {
    await file.close()
    return (lastVideo = await finalize(part))
  }
  try {
    await file?.truncate() // should it not go away, it is at least no video for recover()
    await file?.close()
    if (part) await rm(part, { force: true, maxRetries: 10, retryDelay: 100 })
  } catch (error) {
    console.warn('An unfinished file is still there:', error.message)
  }
  if (keep) throw new Error('Nothing was recorded.')
}

// A Mac cannot keep Dulo's windows out of a picture of the whole screen. So there is a menu next to the clock as well, which does the
// work of the bar and can hide it.

const trayPicture = path.join(here, '../assets', mac ? 'trayTemplate.png' : 'icon.ico')

function moveToMenu(mine) {
  try {
    mine.menu = new Tray(trayPicture)
  } catch (error) {
    return console.warn('There is no menu, so the bar stays:', error.message)
  }
  mine.barWanted = true // a full menu bar or a notch can hide the menu, and then nobody could stop
  mine.after.push(() => {
    mine.menu.destroy()
    mine.menu = undefined
    see()
  })
  writeMenu(mine)
  see()
}

function wantBar(mine, on) {
  mine.barWanted = on
  writeMenu(mine)
  see()
}

function writeMenu(mine) {
  const { paused, muted, hidden, closer, big } = mine.said ?? {}
  // The tick of an item changes by itself when it is chosen. Only the page knows whether it did what was asked.
  const send = (name, value) => () => {
    tell(name, value)
    writeMenu(mine)
  }
  const line = { type: 'separator' }
  const tick = (label, on, click, visible = true) => ({ label, type: 'checkbox', checked: Boolean(on), click, visible })
  mine.menu?.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Stop', click: () => askToStop() },
      { label: paused ? 'Resume' : 'Pause', click: send('pause', 'or resume') },
      line,
      tick('Mute my microphone', muted, send('mute'), settings.mic),
      tick('Hide my face', hidden, send('hide'), settings.face),
      tick('Zoom in', closer, send('zoom')),
      tick('Show my face big', big, send('big'), settings.face),
      tick('Draw on the screen', drawing, () => switchDrawing()),
      line,
      { label: 'Throw away…', click: send('throw') }, // the page asks first
      line,
      tick('Show the bar (it can be in the video)', mine.barWanted, () => wantBar(mine, !mine.barWanted))
    ])
  )
}

/** What the page says about the recording, for this menu. */
function state({ time, ...said }) {
  if (!job?.menu) return
  job.menu.setTitle?.(time, { fontType: 'monospacedDigit' })
  job.menu.setToolTip(`Dulo records, ${time}`)
  if (isDeepStrictEqual(said, job.said)) return // only the time is new, and the menu may be open
  job.said = said
  writeMenu(job)
  see()
  if (said.asking) bar?.show() // with the keyboard, for the answer
}

// Leaving. What is recorded gets saved first, an upload that somebody waits for has to finish, and only Dulo can close a
// link on time.

/** Whether Dulo may end now. If not, it does what is left to do, and then ends by itself. */
function mayLeave(quit = false) {
  if (goodbye || !panel) return (goodbye = true)
  if (job) {
    quitting = quit || (quitAfterSaving && quitting)
    quitAfterSaving ||= quit || settings.closeTo === 'quit' // otherwise Dulo stays on anyway, and shows the video
    askToStop()
    return false
  }
  if (waitingForLinks) return (goodbye = true)
  if (asking || picker) return false
  if (!quit && settings.closeTo === 'tray') {
    keepReady()
    return false
  }
  const busy = links?.sentUploading || unfinished()
  const dropped = busy ? undefined : links?.drop() // the early copy of a video nobody made a link for
  // At once when nothing is left to do: after "Quit & Reopen", a Mac opens only an app that quits when it is asked.
  if (!busy && !dropped) {
    if (links) syncLoginSweep()
    return (goodbye = true)
  }
  leaveLinks(dropped)
  return false
}

async function keepReady() {
  links?.drop() // the early copy of a video nobody made a link for
  if (form === 'float') changeForm('studio')
  await hideWindow()
  away.hidden = true
  sayAway()
  closeTray()
  tray = new Tray(trayPicture)
  tray.setToolTip('Dulo')
  if (!mac) tray.on('click', () => want('front')) // a Mac opens the menu, and the first line there does this
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Dulo', click: () => want('front') },
    { label: 'Record', click: startOrStop },
    { label: 'Quit', click: () => app.quit() }
  ]))
}

function leaveNow() {
  goodbye = true
  app.quit()
}

/** Starts Dulo again as soon as this one has ended. */
const openAgain = () => app.relaunch({ args: process.argv.slice(1).filter((arg) => arg !== '--sweep') })

// Google cannot end a link by itself, and without the sign-in Dulo cannot either.
const owesLinks = () => Boolean(links?.connected && links.needsSweep)
/** Google has ended the sign-in, and there are links that should close. Only the person can help then. */
const owed = () => Boolean(links?.owed && !links.connected)
const unfinished = () => owesLinks() || owed()

/** After a recording: ends Dulo if that was asked for meanwhile. Answers whether it does. */
function leaveIfAsked() {
  if (!quitAfterSaving) return false
  quitAfterSaving = false
  const free = !links?.sentUploading && !unfinished()
  const close = quitting ? () => app.quit() : () => panel?.close()
  if (free) close()
  else leaving = setTimeout(close, 1000) // the page shows the video first, because Dulo may stay after all
  return free
}

async function leaveLinks(dropped) {
  syncLoginSweep()
  quitAfterUpload = uploadFailed = false
  if (form === 'float') changeForm('studio')
  let hurry = false
  if (links.sentUploading) {
    showStudio() // the question belongs to a window that can be seen
    const { response } = await ask('showMessageBox', {
      type: 'warning',
      message: 'Your video is still uploading',
      detail: 'The link you sent only works when the upload is done.',
      buttons: ['Close when it is done', 'Close now', 'Cancel'],
      cancelId: 2,
      noLink: true
    })
    hurry = response === 1
    if (response === 2 || (!hurry && uploadFailed && !links.sentUploading)) return // the page says what went wrong meanwhile
  }
  dropped ??= links.drop() // a video without a link does not stay on the Drive
  if (!hurry && links.sentUploading) {
    quitAfterUpload = true
    uploadFailed = false
    return panel.minimize()
  }
  if (!hurry && unfinished()) return waitInTray()
  goodbye = true
  panel.hide()
  await Promise.race([dropped, sleep(5000)])
  app.quit()
}

function onUpload(news) {
  tell('upload', news)
  sayAccount()
  uploadFailed ||= news.state === 'failed'
  if (!quitAfterUpload) return
  if (uploadFailed) comeForward() // to say so
  else if (!links.sentUploading) leaveLinks()
}

function closingTime(ms) {
  const date = new Date(ms)
  const clock = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000)
  if (days <= 0) return clock
  if (days === 1) return `tomorrow, ${clock}`
  return `${date.toLocaleDateString('en-GB', { weekday: 'long', month: 'short', day: 'numeric' })}, ${clock}`
}

// Dulo stays on, out of the way, until it has closed the last link.
async function waitInTray() {
  syncLoginSweep()
  closeTray()
  waitingForLinks = true
  const mine = (tray = new Tray(trayPicture)) // when Dulo is opened and closed again meanwhile, there is another one
  if (!mac) mine.on('click', () => want('front')) // as in keepReady()
  hideWindow()
  for (let told; tray === mine && unfinished(); await sleep(5000)) {
    const signedOut = owed()
    const when = signedOut ? '' : links.closing ? `a link at ${closingTime(links.closing)}` : 'old links when it is online'
    if (when === told) continue
    mine.setToolTip(signedOut ? 'Dulo cannot close your links' : `Dulo closes ${when}`)
    mine.setContextMenu(
      Menu.buildFromTemplate([
        { label: signedOut ? 'Sign in again to close your links' : `Closes ${when}, then quits`, enabled: false },
        { label: 'Open Dulo', click: () => want('front') },
        { label: 'Quit now', click: () => app.exit() }
      ])
    )
    if (build && signedOut) mine.displayBalloon({ title: 'Dulo cannot close your links', content: 'Google has ended the sign-in. Open Dulo and sign in again.' })
    else if (build && !told) mine.displayBalloon({ title: 'Dulo is still on', content: `It closes ${when} and then quits.` })
    told = when
  }
  if (tray !== mine) return
  syncLoginSweep()
  leaveNow()
}

function closeTray() {
  waitingForLinks = false
  tray?.destroy()
  tray = undefined
}

// Links

// So that a link is still closed after a restart of the computer. Windows starts Dulo with --sweep, without its panel. A Mac
// starts it without that, and says so when asked, see start().
function syncLoginSweep() {
  if (!app.isPackaged) return
  const options = mac ? {} : { args: ['--sweep'] }
  const openAtLogin = settings.login || Boolean(links?.needsSweep)
  const starts = () => app.getLoginItemSettings(options).openAtLogin
  try {
    // Only when it changes: setting it again would undo what the person has switched off in the Task Manager.
    if (starts() !== openAtLogin) app.setLoginItemSettings({ ...options, openAtLogin })
    if (openAtLogin && !starts()) console.warn('The system does not start Dulo at login, so it closes old links when it is opened.')
  } catch (error) {
    console.warn('Could not update login cleanup:', error.message)
  }
}

const sweep = () => Promise.resolve(links?.sweep()).catch(console.warn).then(syncLoginSweep).then(sayAccount)

const openOwnLinks = () => openLinks({
  folder: app.getPath('userData'), tell: onUpload, accountChanged: sayAccount, packaged: app.isPackaged
})

// After the way to store videos has changed.
async function reopenLinks() {
  links = await openOwnLinks()
  sweep()
}

// Before the change: a video that is still going up would be forgotten by it.
function freeForChange() {
  links?.drop()
  if (links?.uploading) throw new Error('A video is still uploading. Try again when it is done.')
}

const accountNow = () => ({
  drive: !links?.canSignIn ? 'off' : links.connected ? 'signed-in' : 'signed-out',
  provider: links?.canSignIn ? links.provider : 'none',
  canSignIn: Boolean(links?.canSignIn),
  canNever: links?.canNever ?? true,
  who: links?.who ?? '',
  name: links?.name ?? '',
  picture: links?.picture ?? '',
  room: links?.room,
  owed: owed()
})

// Google can end the sign-in at any time, and says the mail address later than the page asks.
function sayAccount() {
  if (account && JSON.stringify(accountNow()) !== JSON.stringify(account)) tell('account')
}

// Videos in their folder

const noFolder = () => new Error(`Dulo cannot use the folder ${settings.folder}. Is its disk connected? You can choose another one in Settings.`)

function noFile(error) {
  console.error(error)
  throw error.code === 'ENOSPC' ? new Error('Your disk is full. Make room, then try again.') : noFolder()
}

/** The path of a video that a page names. Only the name of the file counts, so a page gets nowhere but into the folder for videos. */
function videoPath(name) {
  const file = path.basename(String(name ?? lastVideo))
  if (!isVideo(file)) throw new Error('This is not one of your videos.')
  // The folder may be another one since the last recording.
  return lastVideo && path.basename(lastVideo) === file && path.dirname(lastVideo) === settings.folder ? lastVideo : path.join(settings.folder, file)
}

async function videoThere(name) {
  const file = videoPath(name)
  const info = await lstat(file).catch(() => {
    throw new Error('This video is not in its folder any more.')
  })
  if (!info.isFile()) throw new Error('This is not one of your videos.')
  return file
}

/** How many bytes there is room for where the videos go. */
async function roomLeft(folder) {
  try {
    const { bavail, bsize } = await statfs(folder)
    return bavail * bsize
  } catch {
    const parent = path.dirname(folder) // the folder is made with the first video
    return parent === folder ? undefined : roomLeft(parent)
  }
}

// The system

// Without a click on Record, this is the only way to make a Mac ask for the screen, and to put Dulo in its list.
const askForScreen = () => desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } }).catch(() => {})

const accessTo = (kind) => systemPreferences.getMediaAccessStatus?.(kind) ?? 'unknown'

const APPLE = 'x-apple.systempreferences:com.apple.preference.security?Privacy_'
const PRIVACY = {
  win32: { camera: 'ms-settings:privacy-webcam', microphone: 'ms-settings:privacy-microphone', screen: 'ms-settings:privacy' },
  darwin: { camera: `${APPLE}Camera`, microphone: `${APPLE}Microphone`, screen: `${APPLE}ScreenCapture` }
}

const NOT_NOW = 'Stop recording before changing shortcuts.'
const OURS = 'Dulo already uses these keys.'
const REFUSED = mac ? 'macOS or another app does not allow these keys. Choose others, with Command or Control.' : 'Another app uses these keys.'

function freeStartKeys() {
  letGo?.()
  letGo = undefined
}

/** Changes one shortcut. Without keys, somebody is choosing them: until the next call nothing starts a recording. */
function setKeys(name, keys) {
  if (!Object.hasOwn(KEYS, name)) return 'Choose a shortcut from the list.'
  if (keys === '') {
    if (job) return NOT_NOW
    freeStartKeys()
    return ''
  }
  try {
    return job ? NOT_NOW : putKeys(name, keys)
  } finally {
    letGo ??= take(settings.keys, startOrStop)
  }
}

/** Try the new shortcut before releasing the old one. Other recording keys are immediately returned. */
function putKeys(name, keys) {
  const code = shortcut(keys, mac)
  if (!code) return mac ? 'Include Command, Control or Option.' : 'Include Ctrl, Alt or the Windows key.'
  if (Object.keys(KEYS).some((other) => other !== name && shortcut(settings[other], mac) === code)) return OURS
  if (name === 'keys' && letGo && code === shortcut(settings.keys, mac)) return ''
  const next = take(keys, startOrStop)
  if (!next) return REFUSED
  if (name === 'keys') {
    letGo?.()
    letGo = next
  } else next()
  settings[name] = keys
  store()
  tell('settings', { [name]: keys })
  return ''
}

/** All shortcuts as they were at first. Together, because two that were swapped would wait for each other. Answers why some stay. */
function resetKeys() {
  const code = (keys) => shortcut(keys, mac)
  const back = Object.keys(KEYS).filter((name) => code(settings[name]) !== code(KEYS[name]))
  if (job) return Object.fromEntries(back.map((name) => [name, NOT_NOW]))
  freeStartKeys()
  const stays = {}
  for (const name of back) {
    const giveBack = take(KEYS[name], startOrStop)
    if (giveBack) giveBack()
    else stays[name] = REFUSED
  }
  // One that stays may have the first keys of another. Then that one stays as well.
  const blocked = (name) => !stays[name] && Object.keys(stays).some((other) => code(settings[other]) === code(KEYS[name]))
  for (let name; (name = back.find(blocked)); ) stays[name] = OURS
  const news = Object.fromEntries(back.filter((name) => !stays[name]).map((name) => [name, KEYS[name]]))
  Object.assign(settings, news)
  letGo = take(settings.keys, startOrStop)
  store()
  tell('settings', news)
  return stays
}

// Windows and screens

const url = (image) => (image && !image.isEmpty() ? image.toDataURL() : undefined)

async function listSources(kind, withPictures) {
  if (kind === 'camera') return []
  if (kind === 'area') kind = 'screen'
  if (kind !== 'window' && kind !== 'screen') throw new Error('Choose a screen or window.')
  const whole = kind === 'screen'
  const size = whole ? { width: 720, height: 450 } : { width: 440, height: 275 }
  const mine = whole ? [] : [panel, bar, face, notes, paper, frame, picker, counter].filter(Boolean)
  const own = mine.map((window) => window.getMediaSourceId().split(':')[1])
  if (whole && withPictures) await hideFromPicture(true)
  try {
    const found = await desktopCapturer.getSources({ types: [kind], thumbnailSize: withPictures ? size : { width: 0, height: 0 }, fetchWindowIcons: true })
    return found
      .filter(({ id }) => !own.includes(id.split(':')[1]))
      .map(({ id, display_id: displayId, name, appIcon, thumbnail }) => {
        const display = whole && displayOf(displayId)
        return { id, displayId, name, icon: url(appIcon), picture: url(thumbnail), ...(display && realSize(display)) }
      })
  } finally {
    if (whole && withPictures) await hideFromPicture(false)
  }
}

// Windows takes a hidden window out of the picture with the next frame of the screen, and Electron takes the picture only a few
// milliseconds after it is asked. So one frame has to pass, and the slowest screens show one every 42 ms.
const UNSEEN = 50

/** Keeps Dulo's own windows out of a picture of the screen, where Windows can do that. */
async function hideFromPicture(on) {
  if (!canHide) return
  picturing += on ? 1 : -1
  panel?.setContentProtection(picturing > 0)
  if (on && form !== 'bar') await sleep(UNSEEN)
}

/** One screen or window as a JPEG, for the large preview. One at a time: when there is a newer question, the older ones get nothing. */
function still(id) {
  if (!SOURCE.test(id)) throw new Error('Choose a screen or window.')
  const mine = ++stills
  return (making = making.catch(() => {}).then(() => mine === stills ? takeStill(id, () => mine === stills) : undefined))
}

async function takeStill(id, wanted) {
  const whole = id.startsWith('screen:')
  if (whole) await hideFromPicture(true)
  let source
  try {
    const found = await desktopCapturer.getSources({ types: [whole ? 'screen' : 'window'], thumbnailSize: { width: 1920, height: 1200 } })
    source = found.find((one) => one.id === id)
  } finally {
    if (whole) await hideFromPicture(false)
  }
  if (!wanted() || !source || source.thumbnail.isEmpty()) return
  // Electron makes small ones larger, until they fill the size it was asked for.
  const display = whole && displayOf(source.display_id)
  const width = whole ? display && realSize(display).width : await windowWidth(id)
  const image = width > 0 && width < source.thumbnail.getSize().width ? source.thumbnail.resize({ width, quality: 'best' }) : source.thumbnail
  const { buffer, byteOffset, byteLength } = image.toJPEG(92)
  return buffer.slice(byteOffset, byteOffset + byteLength)
}

// What the pages can ask for

async function init() {
  account = accountNow()
  return {
    settings, form, places: places(), area: settings.area, away: away.hidden || away.locked,
    platform: mac ? 'darwin' : process.platform,
    version: app.getVersion(),
    startsWithKeys: Boolean(letGo),
    canHide,
    seesKeys: build > 0 && !mac, // see pointer.js
    ...account,
    screenBlocked: mac && accessTo('screen') !== 'granted',
    free: await Promise.race([roomLeft(settings.folder), sleep(1000)]) // a disk in the network may not answer
  }
}

function save(changes) {
  const news = fitting(changes)
  Object.assign(settings, news)
  if ('look' in news) nativeTheme.themeSource = settings.look
  if ('look' in news || 'glass' in news) theme()
  if (['faceX', 'faceY', 'faceShape', 'faceSize', 'kind'].some((key) => key in news)) seatFace()
  store()
  if ('login' in news) syncLoginSweep()
}

const STILL_THERE = 'Dulo can then no longer close the links you sent. Close them first, or delete their videos in your Google Drive.'

const api = {
  init,
  save,
  ...openPictures({
    folder: ownFile('pictures'), ask,
    run: (code) => panel.webContents.executeJavaScript(code),
    gone(id) {
      const news = Object.fromEntries(['back', 'faceBack'].filter((key) => settings[key] === id).map((key) => [key, 'none']))
      if (!Object.keys(news).length) return
      save(news)
      tell('settings', news)
    }
  }),
  float,
  barSize,
  placeNotes,
  pickArea,
  selected,

  ready() {
    sayAway() // the page may have been loaded again
    firstView()
  },
  shown,
  shape(name) {
    if (['studio', 'float'].includes(name)) shape(name)
  },
  state,

  // Told once: the page may be loaded again.
  async recovered() {
    const found = await recovering
    recovering = []
    return found.map((file) => path.basename(file))
  },

  // One after the other: asked while the same sort of list is being made, Electron answers with that older list.
  sources(kind, withPictures) {
    const sort = `${kind} ${withPictures}`
    return (lists[sort] = Promise.resolve(lists[sort]).catch(() => {}).then(() => listSources(kind, withPictures)))
  },

  still,

  access: () => ({ screen: accessTo('screen'), camera: accessTo('camera'), microphone: accessTo('microphone') }),
  async askAccess(kind) {
    if (kind !== 'screen') return (await systemPreferences.askForMediaAccess?.(kind)) ?? true
    if (mac) await askForScreen()
    return !mac || accessTo('screen') === 'granted'
  },
  openPrivacy: (kind) => shell.openExternal(PRIVACY[process.platform][kind]),

  setKeys,
  resetKeys,
  async pickFolder() {
    const { filePaths } = await ask('showOpenDialog', { defaultPath: settings.folder, properties: ['openDirectory', 'createDirectory'] })
    if (filePaths[0]) {
      if (filePaths[0] !== settings.folder) lastVideo = undefined
      settings.folder = filePaths[0]
      store()
    }
    return settings.folder
  },

  model,
  begin,
  counted,
  write,
  draw,
  ink: (command) => paper?.webContents.send('draw', command),

  /** Answers nothing when Dulo is closing. */
  async finish() {
    const video = await end(job, true).catch((error) => {
      quitAfterSaving = false // stay open to say so
      throw error
    })
    if (leaveIfAsked()) return
    if (settings.preupload && (settings.after !== 'stay' || settings.autoLink)) links?.prepare(video)
    return { ...(await aboutVideo(video)), sending: Boolean(links?.uploadingFile(video)) }
  },
  async cancel({ again } = {}) {
    if (job) await end(job)
    if (!again) leaveIfAsked()
  },

  videos: () =>
    mkdir(settings.folder, { recursive: true })
      .then(() => listVideos(settings.folder))
      .catch(noFile),
  async rename({ name, to }) {
    const file = await videoThere(name)
    if (links?.uploadingFile(file)) throw new Error('This video is still uploading. Try again when it is done.')
    const renamed = await renameVideo(file, to)
    if (file === lastVideo) lastVideo = renamed
    links?.renamed?.(file, renamed)
    return path.basename(renamed)
  },
  keyTimes: async (name) => keyTimes(await videoThere(name)),
  async cut({ name, from, to }) {
    return aboutVideo(await cutVideo(await videoThere(name), from, to))
  },
  reveal: async (name) => shell.showItemInFolder(await videoThere(name)),
  async erase(name) {
    const file = await videoThere(name)
    if (file === lastVideo) links?.drop() // its private copy goes too
    if (links?.uploadingFile(file)) throw new Error('This video is still uploading. Try again when it is done.')
    await shell.trashItem(file).catch((error) => {
      console.error(error)
      throw new Error('Dulo could not delete this video. Is it open in another app?')
    })
    if (file === lastVideo) lastVideo = undefined
  },
  async drag(name) {
    const file = await videoThere(name)
    panel.webContents.startDrag({ file, icon: nativeImage.createFromPath(path.join(here, '../assets/icon-small.png')).resize({ width: 64 }) })
  },
  async openFolder() {
    await mkdir(settings.folder, { recursive: true }).catch(noFile)
    if (await shell.openPath(settings.folder)) throw noFolder()
  },

  async connect() {
    const answer = await links.connect()
    if (answer.ok && !job) comeForward() // from behind the browser
    syncLoginSweep()
    return answer
  },
  cancelConnect: () => links?.cancelConnect(),
  /** Answers false when Google could not be told. */
  async disconnect() {
    const drive = links.provider === 'drive'
    const told = await links.disconnect()
    if (drive) syncLoginSweep()
    else await reopenLinks() // Google Drive takes its place
    return told !== false
  },
  async connectS3(config) {
    freeForChange()
    if (links?.provider === 'drive' && links.needsSweep && !(await agree('Switch from Google Drive?', STILL_THERE, 'Switch'))) return { canceled: true }
    await saveS3({ folder: app.getPath('userData'), config, packaged: app.isPackaged })
    if (links?.provider === 'drive' && links.connected) await links.disconnect().catch(() => {})
    await reopenLinks()
    return init()
  },
  share: async ({ name, hours }) => links.share(await videoThere(name), hours).finally(syncLoginSweep),
  extend: ({ id, hours }) => links.extend(id, hours).finally(syncLoginSweep),
  unshare(id) {
    quitAfterUpload = false
    return links.unshare(id).finally(syncLoginSweep)
  },
  drop: () => links?.drop(),
  links: () => links.list(),
  copy: (text) => clipboard.writeText(text),
  restart() {
    if (job) throw new Error('Dulo is recording. Stop first, then start Dulo again.')
    freeForChange()
    openAgain()
    leaveNow()
  },
  front: comeForward
}

// Only Dulo's own pages may ask, each for what it needs: the countdown says that it is over, the drawing page asks for nothing.
function mayAsk(name, { sender, senderFrame }) {
  const asker = name === 'counted' ? counter : name === 'selected' ? picker : panel
  return sender === asker?.webContents && senderFrame?.parent === null && senderFrame.origin === 'file://'
}

for (const [name, run] of Object.entries(api)) {
  ipcMain.handle(name, async (event, ...args) => {
    if (!mayAsk(name, event)) throw new Error('Dulo does not answer this page.')
    try {
      return await run(...args)
    } catch (error) {
      if (error.constructor === Error && !error.code) throw error // the words of Dulo
      console.error(error)
      throw new Error('Dulo could not do that. Try again.')
    }
  })
}

// Start

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event) => event.preventDefault())
  contents.setWindowOpenHandler(() => ({ action: 'deny' })) // only the panel may open its two children, see openPanel()
})
app.on('second-instance', (_event, argv) => argv.includes('--sweep') || want('front'))
app.on('activate', () => want('front')) // a click in the Dock of a Mac
app.on('before-quit', (event) => mayLeave(true) || event.preventDefault())
app.on('child-process-gone', (_event, { type, name, reason }) => console.warn(`${name ?? type} process: ${reason}`))

// Without a menu, no shortcut such as Ctrl+R can end a recording. A Mac needs one to quit, to copy and to close.
function menu() {
  if (!mac) return null
  return Menu.buildFromTemplate([
    {
      label: 'Dulo',
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { label: 'Settings…', accelerator: 'CommandOrControl+,', click: () => want('settings') },
        { type: 'separator' },
        { label: 'Hide Dulo', accelerator: 'CommandOrControl+H', click: () => job || app.hide() }, // the bar has to stay
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    { role: 'editMenu' },
    {
      label: 'Window',
      submenu: [
        { label: 'Close', accelerator: 'CommandOrControl+W', click: () => (bar && BrowserWindow.getFocusedWindow() === bar ? bar : panel)?.close() },
        { label: 'Minimize', accelerator: 'CommandOrControl+M', click: () => job || panel?.minimize() }, // nobody could find the bar again
        { role: 'togglefullscreen' }
      ]
    }
  ])
}

// What the pages may do in the browser that Dulo is made of.
function guard({ defaultSession }) {
  // No page of Dulo needs the internet. Only links.js uses it, for what the person asked for.
  // A file can be on another computer too, but only where the person keeps the videos.
  defaultSession.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, ({ url }, answer) => {
    const { protocol, hostname } = new URL(url)
    const far = protocol === 'file:' && hostname && !url.startsWith(`${pathToFileURL(settings.folder).href}/`)
    answer({ cancel: Boolean(far) || /^(https?|wss?):$/.test(protocol) })
  })
  const allowed = ['media', 'display-capture', 'fullscreen']
  const may = (contents, permission) => contents === panel?.webContents && allowed.includes(permission)
  defaultSession.setPermissionCheckHandler(may)
  defaultSession.setPermissionRequestHandler(async (contents, permission, answer, { mediaTypes = [] }) => {
    if (!may(contents, permission)) return answer(false)
    if (permission === 'media') {
      for (const type of mediaTypes) if (!(await api.askAccess(type === 'video' ? 'camera' : 'microphone'))) return answer(false)
    }
    answer(true)
  })
  defaultSession.setDisplayMediaRequestHandler(({ audioRequested, frame }, answer) => {
    // Sound only comes with a picture. When none is wanted, it is the one of Dulo's own page, and the page drops it at once.
    answer(job ? { video: job.sourceId ? { id: job.sourceId, name: 'Dulo' } : frame, ...(audioRequested && { audio: 'loopback' }) } : null)
  })
}

async function start() {
  const sweepOnly = process.argv.includes('--sweep') || (mac && app.isPackaged && app.getLoginItemSettings().wasOpenedAtLogin)
  recovering = recover(settings.folder)
  app.setAppUserModelId('app.dulo')
  nativeTheme.themeSource = settings.look
  nativeTheme.on('updated', theme)
  Menu.setApplicationMenu(menu())
  guard(session)
  for (const name of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(name, screensChanged)
  powerMonitor.on('suspend', hold)
  powerMonitor.on('lock-screen', () => {
    askToStop('locked') // Chromium ends every capture then, for good
    sayAway({ locked: true })
  })
  powerMonitor.on('unlock-screen', () => sayAway({ locked: false }))
  powerMonitor.on('shutdown', () => {
    if (!job && !links?.uploading) goodbye = true
  })
  links = await openOwnLinks()
  const swept = sweep()
  powerMonitor.on('resume', sweep)
  letGo = take(settings.keys, startOrStop)
  if (sweepOnly && settings.login && !wish) keepReady()
  if (!sweepOnly || settings.login || wish) return openPanel()
  headless = true
  await swept
  await recovering // quitting now could cut a rescued video short
  if (panel) return // opened meanwhile
  if (unfinished()) waitInTray()
  else leaveNow()
}

if (app.requestSingleInstanceLock()) {
  readSettings()
  // The newer way to the video hardware, for computers where the usual one does not work, see findEncoder() in bar.js.
  if (settings.encoder === 'd3d12' && build >= 26100) app.commandLine.appendSwitch('enable-features', 'D3D12VideoEncodeAccelerator')
  app.whenReady().then(start) // not a top-level await: Electron gets ready only after this file has loaded
} else app.exit() // the Dulo that runs already comes forward
